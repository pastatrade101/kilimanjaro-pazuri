import { randomInt } from 'node:crypto';
import { dbReady } from './db';

export type BookingStatus = 'pending' | 'confirmed' | 'declined' | 'cancelled' | 'blocked';

export type Booking = {
	id: number;
	reference: string;
	kind: 'booking' | 'block';
	room_slug: string;
	room_name?: string;
	check_in: string;
	check_out: string;
	nights: number;
	guests: number;
	guest_name: string | null;
	email: string | null;
	phone: string | null;
	message: string;
	rate_usd: number;
	total_usd: number;
	status: BookingStatus;
	note: string;
	source: 'web' | 'admin';
	taken_by: string;
	created_at: string;
};

/** The statuses that actually hold a room, and so block another booking. */
export const HOLDING: BookingStatus[] = ['pending', 'confirmed', 'blocked'];

/** Raised when the dates were taken between the guest looking and submitting. */
export class DatesTakenError extends Error {
	constructor() {
		super('Those nights have just been taken. Please choose different dates.');
	}
}

/**
 * No I, O, 0 or 1: a guest reads this over the telephone or copies it off a
 * screen, and those four are the ones that get heard wrong.
 */
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function newReference(): string {
	let out = '';
	for (let i = 0; i < 6; i++) out += ALPHABET[randomInt(ALPHABET.length)];
	return `KP-${out}`;
}

/** Whole nights between two ISO dates. Half-open, so arrival to next morning is one. */
export function nights(checkIn: string, checkOut: string): number {
	const a = Date.parse(`${checkIn}T00:00:00Z`);
	const b = Date.parse(`${checkOut}T00:00:00Z`);
	if (!Number.isFinite(a) || !Number.isFinite(b)) return 0;
	return Math.round((b - a) / 86_400_000);
}

/** Today in Africa/Dar_es_Salaam, as the guest's calendar sees it. */
export function today(): string {
	return new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Dar_es_Salaam' }).format(new Date());
}

/**
 * Whether a room is free for the whole span. The booking insert does not rely
 * on this — the database refuses an overlap on its own — but the form uses it
 * to answer before the guest fills anything in.
 */
export async function isFree(roomSlug: string, checkIn: string, checkOut: string): Promise<boolean> {
	const sql = await dbReady();
	const [row] = await sql<{ taken: boolean }[]>`
		SELECT EXISTS (
			SELECT 1 FROM bookings
			 WHERE room_slug = ${roomSlug}
			   AND status = ANY(${HOLDING})
			   AND daterange(check_in, check_out, '[)') && daterange(${checkIn}::date, ${checkOut}::date, '[)')
		) AS taken
	`;
	return !row.taken;
}

/** The spans a room is already spoken for, to grey out in a calendar. */
export async function takenSpans(
	roomSlug: string,
	from: string,
	to: string
): Promise<{ check_in: string; check_out: string }[]> {
	const sql = await dbReady();
	return sql<{ check_in: string; check_out: string }[]>`
		SELECT to_char(check_in, 'YYYY-MM-DD') AS check_in,
		       to_char(check_out, 'YYYY-MM-DD') AS check_out
		  FROM bookings
		 WHERE room_slug = ${roomSlug}
		   AND status = ANY(${HOLDING})
		   AND daterange(check_in, check_out, '[)') && daterange(${from}::date, ${to}::date, '[)')
		 ORDER BY check_in
	`;
}

/**
 * Holds the nights and returns the reference. The room's current rate is
 * captured here so a later price change cannot rewrite what was quoted.
 */
export async function createBooking(input: {
	roomSlug: string;
	checkIn: string;
	checkOut: string;
	guests: number;
	name: string;
	email: string;
	phone?: string | null;
	message?: string | null;
}): Promise<{ reference: string; total: number; nights: number }> {
	const sql = await dbReady();

	const [room] = await sql<{ rate_usd: number }[]>`
		SELECT rate_usd FROM rooms WHERE slug = ${input.roomSlug}
	`;
	if (!room) throw new Error('Unknown room.');

	const stay = nights(input.checkIn, input.checkOut);
	const total = room.rate_usd * stay;

	// A reference collision is vanishingly unlikely but not impossible, and it
	// is a unique column; retrying costs nothing.
	for (let attempt = 0; attempt < 5; attempt++) {
		const reference = newReference();
		try {
			await sql`
				INSERT INTO bookings
					(reference, kind, room_slug, check_in, check_out, guests,
					 guest_name, email, phone, message, rate_usd, total_usd, status, source)
				VALUES
					(${reference}, 'booking', ${input.roomSlug}, ${input.checkIn}, ${input.checkOut},
					 ${input.guests}, ${input.name}, ${input.email}, ${input.phone ?? null},
					 ${input.message ?? ''}, ${room.rate_usd}, ${total}, 'pending', 'web')
			`;
			return { reference, total, nights: stay };
		} catch (error) {
			const code = (error as { code?: string }).code;
			// 23P01: the exclusion constraint refused an overlap.
			if (code === '23P01') throw new DatesTakenError();
			// 23505: the reference was already used — try another.
			if (code === '23505' && attempt < 4) continue;
			throw error;
		}
	}
	throw new Error('Could not allocate a booking reference.');
}

/** Takes nights off sale. Uses the same table, so it cannot clash with a booking. */
export async function blockNights(input: {
	roomSlug: string;
	from: string;
	to: string;
	reason?: string;
}): Promise<string> {
	const sql = await dbReady();
	const reference = newReference();
	try {
		await sql`
			INSERT INTO bookings
				(reference, kind, room_slug, check_in, check_out, guests, message, status, source)
			VALUES
				(${reference}, 'block', ${input.roomSlug}, ${input.from}, ${input.to}, 1,
				 ${input.reason ?? ''}, 'blocked', 'admin')
		`;
		return reference;
	} catch (error) {
		if ((error as { code?: string }).code === '23P01') throw new DatesTakenError();
		throw error;
	}
}

export async function listBookings(status?: BookingStatus): Promise<Booking[]> {
	const sql = await dbReady();
	const rows = await sql<Booking[]>`
		SELECT b.id, b.reference, b.kind, b.room_slug, r.name AS room_name,
		       to_char(b.check_in, 'YYYY-MM-DD') AS check_in,
		       to_char(b.check_out, 'YYYY-MM-DD') AS check_out,
		       (b.check_out - b.check_in) AS nights,
		       b.guests, b.guest_name, b.email, b.phone, b.message,
		       b.rate_usd, b.total_usd, b.status, b.note, b.source, b.taken_by,
		       to_char(b.created_at, 'YYYY-MM-DD HH24:MI') AS created_at
		  FROM bookings b
		  LEFT JOIN rooms r ON r.slug = b.room_slug
		 ${status ? sql`WHERE b.status = ${status}` : sql``}
		 ORDER BY b.check_in DESC, b.id DESC
		 LIMIT 500
	`;
	return rows.map((r) => ({ ...r, nights: Number(r.nights), id: Number(r.id) }));
}

export async function setBookingStatus(id: number, status: BookingStatus, note?: string) {
	const sql = await dbReady();
	// Moving back into a holding status can collide with whatever took the
	// nights in the meantime; the constraint decides, not us.
	try {
		await sql`
			UPDATE bookings
			   SET status = ${status},
			       note = COALESCE(${note ?? null}, note),
			       updated_at = now()
			 WHERE id = ${id}
		`;
	} catch (error) {
		if ((error as { code?: string }).code === '23P01') throw new DatesTakenError();
		throw error;
	}
}

export async function deleteBooking(id: number) {
	const sql = await dbReady();
	await sql`DELETE FROM bookings WHERE id = ${id}`;
}

export async function bookingCounts(): Promise<Record<string, number>> {
	const sql = await dbReady();
	const rows = await sql<{ status: string; n: string }[]>`
		SELECT status, count(*)::int AS n FROM bookings GROUP BY status
	`;
	return Object.fromEntries(rows.map((r) => [r.status, Number(r.n)]));
}

/** One booking, for the message that follows a decision. */
export async function getBooking(id: number): Promise<Booking | undefined> {
	const sql = await dbReady();
	const [row] = await sql<Booking[]>`
		SELECT b.id, b.reference, b.kind, b.room_slug, r.name AS room_name,
		       to_char(b.check_in, 'YYYY-MM-DD') AS check_in,
		       to_char(b.check_out, 'YYYY-MM-DD') AS check_out,
		       (b.check_out - b.check_in) AS nights,
		       b.guests, b.guest_name, b.email, b.phone, b.message,
		       b.rate_usd, b.total_usd, b.status, b.note, b.source, b.taken_by,
		       to_char(b.created_at, 'YYYY-MM-DD HH24:MI') AS created_at
		  FROM bookings b
		  LEFT JOIN rooms r ON r.slug = b.room_slug
		 WHERE b.id = ${id}
	`;
	return row ? { ...row, id: Number(row.id), nights: Number(row.nights) } : undefined;
}

/* ------------------------------------------------------------------------- *
 * The owner's side of the diary
 * ------------------------------------------------------------------------- */

/**
 * Every individual night a room is unavailable, as plain ISO dates.
 *
 * The calendar on the room page needs to close a day before anyone clicks it,
 * and a list of days is what a grid of days can use directly. Derived from the
 * same rows and the same statuses the overlap constraint enforces, so what the
 * guest sees closed is exactly what the database would refuse.
 *
 * A stay occupies `[check_in, check_out)` — the departure morning is free for
 * the next arrival — so `check_out - 1` is the last night it actually holds.
 */
export async function closedNights(
	roomSlug: string,
	from: string,
	to: string
): Promise<string[]> {
	const sql = await dbReady();
	const rows = await sql<{ day: string }[]>`
		SELECT DISTINCT to_char(d::date, 'YYYY-MM-DD') AS day
		  FROM bookings b
		  CROSS JOIN generate_series(b.check_in, b.check_out - 1, interval '1 day') AS d
		 WHERE b.room_slug = ${roomSlug}
		   AND b.status = ANY(${HOLDING})
		   AND b.check_out > ${from}::date
		   AND b.check_in  < ${to}::date
		 ORDER BY day
	`;
	return rows.map((r) => r.day);
}

export type DiaryNight = {
	room_slug: string;
	day: string;
	reference: string;
	kind: 'booking' | 'block';
	status: BookingStatus;
	label: string;
};

/** Every held night across every room in a window, for the owner's month view. */
export async function diary(from: string, to: string): Promise<DiaryNight[]> {
	const sql = await dbReady();
	return sql<DiaryNight[]>`
		SELECT b.room_slug,
		       to_char(d::date, 'YYYY-MM-DD') AS day,
		       b.reference,
		       b.kind,
		       b.status,
		       COALESCE(NULLIF(b.guest_name, ''), NULLIF(b.message, ''), 'Closed') AS label
		  FROM bookings b
		  CROSS JOIN generate_series(b.check_in, b.check_out - 1, interval '1 day') AS d
		 WHERE b.status = ANY(${HOLDING})
		   AND b.check_out > ${from}::date
		   AND b.check_in  < ${to}::date
		 ORDER BY b.room_slug, day
	`;
}

/** The rooms with nothing on them for the whole span, for an availability search. */
export async function freeRooms(checkIn: string, checkOut: string): Promise<string[]> {
	const sql = await dbReady();
	const rows = await sql<{ slug: string }[]>`
		SELECT r.slug
		  FROM rooms r
		 WHERE r.is_available
		   AND NOT EXISTS (
		       SELECT 1 FROM bookings b
		        WHERE b.room_slug = r.slug
		          AND b.status = ANY(${HOLDING})
		          AND daterange(b.check_in, b.check_out, '[)')
		           && daterange(${checkIn}::date, ${checkOut}::date, '[)')
		   )
		 ORDER BY r.position, r.slug
	`;
	return rows.map((r) => r.slug);
}

/**
 * A booking the owner took themselves — telephone, WhatsApp, or someone at
 * the door. It goes in the same table as a web booking and is therefore held
 * by the same constraint: the owner cannot write over a guest's nights, and a
 * guest cannot book over this.
 *
 * Differences from the public path, all of them deliberate:
 *  - an email address is optional, because a telephone booking often has none;
 *  - the rate can be overridden, because the owner gives discounts;
 *  - it defaults to `confirmed`, because the owner is the person who would
 *    otherwise be confirming it;
 *  - past dates are allowed, so the diary can be brought up to date.
 */
export async function createAdminBooking(input: {
	roomSlug: string;
	checkIn: string;
	checkOut: string;
	guests: number;
	name: string;
	email?: string | null;
	phone?: string | null;
	message?: string | null;
	rateUsd?: number | null;
	status?: Extract<BookingStatus, 'pending' | 'confirmed'>;
	takenBy?: string;
}): Promise<{ reference: string; total: number; nights: number }> {
	const sql = await dbReady();

	const [room] = await sql<{ rate_usd: number }[]>`
		SELECT rate_usd FROM rooms WHERE slug = ${input.roomSlug}
	`;
	if (!room) throw new Error('Unknown room.');

	// An override of 0 is meaningful — a complimentary stay — so only null and
	// undefined fall back to the room's rate.
	const rate = input.rateUsd ?? room.rate_usd;
	const stay = nights(input.checkIn, input.checkOut);
	const total = rate * stay;
	const status = input.status ?? 'confirmed';

	for (let attempt = 0; attempt < 5; attempt++) {
		const reference = newReference();
		try {
			await sql`
				INSERT INTO bookings
					(reference, kind, room_slug, check_in, check_out, guests,
					 guest_name, email, phone, message, rate_usd, total_usd,
					 status, source, taken_by)
				VALUES
					(${reference}, 'booking', ${input.roomSlug}, ${input.checkIn}, ${input.checkOut},
					 ${input.guests}, ${input.name}, ${input.email || null}, ${input.phone || null},
					 ${input.message ?? ''}, ${rate}, ${total},
					 ${status}, 'admin', ${input.takenBy ?? ''})
			`;
			return { reference, total, nights: stay };
		} catch (error) {
			const code = (error as { code?: string }).code;
			if (code === '23P01') throw new DatesTakenError();
			if (code === '23505' && attempt < 4) continue;
			throw error;
		}
	}
	throw new Error('Could not allocate a booking reference.');
}

/**
 * Moves or amends an existing entry. Whatever is passed is changed and the
 * rest is left alone; the total is recomputed whenever the rate or the dates
 * move, so it can never disagree with them.
 *
 * Changing dates can collide with another booking. As everywhere else, the
 * exclusion constraint decides that, not a check performed beforehand.
 */
export async function editBooking(
	id: number,
	patch: {
		checkIn?: string;
		checkOut?: string;
		guests?: number;
		rateUsd?: number;
		guestName?: string;
		email?: string | null;
		phone?: string | null;
		message?: string;
		note?: string;
	}
): Promise<void> {
	const sql = await dbReady();

	const [current] = await sql<
		{ check_in: string; check_out: string; rate_usd: number }[]
	>`
		SELECT to_char(check_in, 'YYYY-MM-DD') AS check_in,
		       to_char(check_out, 'YYYY-MM-DD') AS check_out,
		       rate_usd
		  FROM bookings WHERE id = ${id}
	`;
	if (!current) throw new Error('That booking is no longer there.');

	const checkIn = patch.checkIn ?? current.check_in;
	const checkOut = patch.checkOut ?? current.check_out;
	const rate = patch.rateUsd ?? current.rate_usd;
	const total = rate * nights(checkIn, checkOut);

	try {
		await sql`
			UPDATE bookings SET
				check_in   = ${checkIn},
				check_out  = ${checkOut},
				rate_usd   = ${rate},
				total_usd  = ${total},
				guests     = COALESCE(${patch.guests ?? null}, guests),
				guest_name = COALESCE(${patch.guestName ?? null}, guest_name),
				-- A CASE on a plain boolean, because these two are the only
				-- fields that can legitimately be set back to nothing, and
				-- COALESCE cannot tell "leave it" from "clear it".
				email      = CASE WHEN ${patch.email !== undefined}
				                  THEN ${patch.email || null}::text ELSE email END,
				phone      = CASE WHEN ${patch.phone !== undefined}
				                  THEN ${patch.phone || null}::text ELSE phone END,
				message    = COALESCE(${patch.message ?? null}, message),
				note       = COALESCE(${patch.note ?? null}, note),
				updated_at = now()
			 WHERE id = ${id}
		`;
	} catch (error) {
		if ((error as { code?: string }).code === '23P01') throw new DatesTakenError();
		throw error;
	}
}
