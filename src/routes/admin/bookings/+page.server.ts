import { fail } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { listRooms } from '$lib/server/repo';
import { sendInBackground, guestDecision, replyAddress } from '$lib/server/mail';
import { site } from '$lib/content/site';
import {
	getBooking,
	listBookings,
	setBookingStatus,
	bookingCounts,
	blockNights,
	createAdminBooking,
	editBooking,
	deleteBooking,
	today,
	DatesTakenError,
	type BookingStatus
} from '$lib/server/bookings';

const STATUSES = ['pending', 'confirmed', 'declined', 'cancelled', 'blocked'] as const;

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function str(data: FormData, key: string): string {
	const value = data.get(key);
	return typeof value === 'string' ? value.trim() : '';
}

/**
 * A real date, not merely a date-shaped string: the pattern alone would take
 * 2026-02-31.
 */
function realDate(value: string): boolean {
	if (!ISO.test(value)) return false;
	const date = new Date(value + 'T00:00:00Z');
	return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

/**
 * The owner's form is checked, but more loosely than a guest's: past dates are
 * allowed so the diary can be brought up to date, and an email address is
 * optional because a telephone booking frequently has none.
 */
function readOwnerBooking(data: FormData) {
	const issues: string[] = [];

	const roomSlug = str(data, 'room');
	const name = str(data, 'name');
	const email = str(data, 'email');
	const phone = str(data, 'phone');
	const message = str(data, 'message');
	const checkIn = str(data, 'check_in');
	const checkOut = str(data, 'check_out');
	const guestsRaw = str(data, 'guests');
	const rateRaw = str(data, 'rate');

	if (!roomSlug) issues.push('Choose a room.');
	if (name.length < 2) issues.push('Enter the guest\u2019s name.');
	if (name.length > 120) issues.push('That name is too long.');
	if (email && (!EMAIL.test(email) || email.length > 200)) {
		issues.push('That email address does not look right.');
	}
	if (phone.length > 40) issues.push('That telephone number is too long.');
	if (message.length > 4000) issues.push('That note is too long.');
	if (!realDate(checkIn) || !realDate(checkOut)) issues.push('Choose both dates.');
	else if (checkOut <= checkIn) issues.push('Departure must come after arrival.');

	const guests = Number(guestsRaw || '1');
	if (!Number.isInteger(guests) || guests < 1 || guests > 20) {
		issues.push('Guests must be a whole number from 1 to 20.');
	}

	// Blank means "use the room's own rate"; 0 is a real answer, a free stay.
	let rateUsd: number | null = null;
	if (rateRaw) {
		const parsed = Number(rateRaw);
		if (!Number.isInteger(parsed) || parsed < 0 || parsed > 100_000) {
			issues.push('The nightly rate must be a whole number of dollars.');
		} else {
			rateUsd = parsed;
		}
	}

	const status = str(data, 'status') === 'pending' ? ('pending' as const) : ('confirmed' as const);

	if (issues.length > 0) return { ok: false as const, error: issues[0] };

	return {
		ok: true as const,
		value: {
			roomSlug,
			checkIn,
			checkOut,
			guests,
			name,
			email: email || null,
			phone: phone || null,
			message: message || null,
			rateUsd,
			status,
			notify: str(data, 'notify') === 'on'
		}
	};
}

export const load: PageServerLoad = async ({ url }) => {
	const filter = url.searchParams.get('status');
	const status = STATUSES.find((s) => s === filter);

	return {
		bookings: await listBookings(status),
		counts: await bookingCounts(),
		rooms: await listRooms(),
		filter: status ?? null,
		today: today()
	};
};

export const actions: Actions = {
	/** Confirm, decline or cancel. */
	status: async ({ request }) => {
		const data = await request.formData();
		const id = Number(data.get('id'));
		const status = String(data.get('status')) as BookingStatus;

		if (!Number.isInteger(id) || !STATUSES.some((s) => s === status)) {
			return fail(400, { error: 'That update was not understood.' });
		}

		try {
			await setBookingStatus(id, status);

			// The guest was told we would write; this is where that happens.
			if (status === 'confirmed' || status === 'declined') {
				const booking = await getBooking(id);
				if (booking && booking.kind === 'booking' && booking.email) {
					sendInBackground(
						guestDecision(
							{
								reference: booking.reference,
								roomName: booking.room_name ?? booking.room_slug,
								checkIn: booking.check_in,
								checkOut: booking.check_out,
								nights: booking.nights,
								guests: booking.guests,
								total: booking.total_usd,
								name: booking.guest_name ?? 'there',
								email: booking.email
							},
							status === 'confirmed',
							replyAddress(site.email)
						)
					);
				}
			}
		} catch (cause) {
			// Reinstating a cancelled booking can collide with whatever took
			// the nights in the meantime.
			if (cause instanceof DatesTakenError) {
				return fail(409, {
					error: 'Those nights now belong to another booking, so this cannot go back.'
				});
			}
			throw cause;
		}
		return { updated: true };
	},

	/**
	 * A booking the owner took themselves — telephone, WhatsApp, at the door.
	 *
	 * It lands in the same table as a web booking, so the overlap constraint
	 * holds it against guests too: this cannot be written over the top of a
	 * live booking, and a guest on the website cannot book over this.
	 */
	create: async ({ request, locals }) => {
		const data = await request.formData();
		const read = readOwnerBooking(data);
		if (!read.ok) return fail(400, { error: read.error });

		const input = read.value;
		let created: { reference: string; total: number; nights: number };
		try {
			created = await createAdminBooking({
				roomSlug: input.roomSlug,
				checkIn: input.checkIn,
				checkOut: input.checkOut,
				guests: input.guests,
				name: input.name,
				email: input.email,
				phone: input.phone,
				message: input.message,
				rateUsd: input.rateUsd,
				status: input.status,
				takenBy: locals.admin?.username ?? ''
			});
		} catch (cause) {
			if (cause instanceof DatesTakenError) {
				return fail(409, {
					error: 'Those nights already hold a booking or a block. Check the diary first.'
				});
			}
			throw cause;
		}

		/*
		 * Only when the owner asked for it. Writing to a guest is an outward
		 * act, and the owner who just took the booking on the telephone has
		 * usually already told them it is confirmed.
		 */
		if (input.notify && input.email && input.status === 'confirmed') {
			const room = (await listRooms()).find((r) => r.slug === input.roomSlug);
			sendInBackground(
				guestDecision(
					{
						reference: created.reference,
						roomName: room?.name ?? input.roomSlug,
						checkIn: input.checkIn,
						checkOut: input.checkOut,
						nights: created.nights,
						guests: input.guests,
						total: created.total,
						name: input.name,
						email: input.email
					},
					true,
					replyAddress(site.email)
				)
			);
		}

		return { created: created.reference, emailed: Boolean(input.notify && input.email) };
	},

	/**
	 * Moves an entry to different nights. Used for both bookings and blocks —
	 * a guest ringing to shift their stay is the commonest change there is.
	 */
	move: async ({ request }) => {
		const data = await request.formData();
		const id = Number(data.get('id'));
		const checkIn = str(data, 'check_in');
		const checkOut = str(data, 'check_out');

		if (!Number.isInteger(id)) return fail(400, { error: 'That entry is no longer there.' });
		if (!realDate(checkIn) || !realDate(checkOut)) {
			return fail(400, { error: 'Choose both dates.' });
		}
		if (checkOut <= checkIn) return fail(400, { error: 'Departure must come after arrival.' });

		try {
			await editBooking(id, { checkIn, checkOut });
		} catch (cause) {
			if (cause instanceof DatesTakenError) {
				return fail(409, { error: 'Another booking already holds those nights.' });
			}
			throw cause;
		}
		return { moved: true };
	},

	/** Takes nights off sale — maintenance, the owner's own use, anything. */
	block: async ({ request }) => {
		const data = await request.formData();
		const roomSlug = String(data.get('room') ?? '');
		const from = String(data.get('from') ?? '');
		const to = String(data.get('to') ?? '');
		const reason = String(data.get('reason') ?? '').trim();

		const ISO = /^\d{4}-\d{2}-\d{2}$/;
		if (!roomSlug) return fail(400, { error: 'Choose a room.' });
		if (!ISO.test(from) || !ISO.test(to)) return fail(400, { error: 'Choose both dates.' });
		if (to <= from) return fail(400, { error: 'The last night must come after the first.' });

		try {
			await blockNights({ roomSlug, from, to, reason });
		} catch (cause) {
			if (cause instanceof DatesTakenError) {
				return fail(409, { error: 'Those nights already hold a booking or another block.' });
			}
			throw cause;
		}
		return { blocked: true };
	},

	/** Removes a block outright. Guest bookings are declined or cancelled, never deleted. */
	unblock: async ({ request }) => {
		const data = await request.formData();
		const id = Number(data.get('id'));
		if (!Number.isInteger(id)) return fail(400, { error: 'That block is no longer there.' });
		await deleteBooking(id);
		return { unblocked: true };
	}
};
