import type { PageServerLoad } from './$types';
import { listRooms } from '$lib/server/repo';
import { diary, today } from '$lib/server/bookings';

/** `?month=YYYY-MM`, falling back to the month we are actually in. */
function monthOf(value: string | null): string {
	return /^\d{4}-(0[1-9]|1[0-2])$/.test(value ?? '') ? (value as string) : today().slice(0, 7);
}

function shiftMonth(month: string, by: number): string {
	const date = new Date(Date.parse(`${month}-01T00:00:00Z`));
	date.setUTCMonth(date.getUTCMonth() + by);
	return date.toISOString().slice(0, 7);
}

export const load: PageServerLoad = async ({ url }) => {
	const month = monthOf(url.searchParams.get('month'));
	const from = `${month}-01`;
	const next = `${shiftMonth(month, 1)}-01`;

	const start = new Date(Date.parse(`${from}T00:00:00Z`));
	const length = new Date(
		Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 0)
	).getUTCDate();

	const days = Array.from({ length }, (_, index) => {
		const date = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), index + 1));
		return {
			iso: date.toISOString().slice(0, 10),
			day: index + 1,
			// Saturday and Sunday, to shade the weekend columns.
			weekend: date.getUTCDay() === 0 || date.getUTCDay() === 6
		};
	});

	return {
		month,
		previous: shiftMonth(month, -1),
		next: shiftMonth(month, 1),
		days,
		rooms: await listRooms(),
		nights: await diary(from, next),
		today: today()
	};
};
