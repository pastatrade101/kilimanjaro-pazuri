<!--
	The nights this room can actually be had.

	A native `<input type="date">` cannot close individual days, so a guest could
	pick a week that was already gone and only be told after filling the rest of
	the form in. This grid closes a taken night before anyone clicks it — the
	same rows, and the same statuses, that the overlap constraint on the table
	enforces. What looks shut here is exactly what the database would refuse.

	Dates are half-open, `[arrival, departure)`. The departure morning is not a
	night anyone occupies, so a stay may *end* on a day that is otherwise taken:
	leaving on the morning a new guest arrives is normal. Arrivals cannot land
	on a taken night, and no night inside a stay may be taken.
-->
<script lang="ts">
	type Props = {
		/** Every ISO night already spoken for. */
		closed?: string[];
		/** Earliest and latest selectable day, inclusive. */
		from: string;
		until: string;
		/** Nightly rate, for the running total. */
		rate?: number;
		maxNights?: number;
		checkIn?: string;
		checkOut?: string;
	};

	let {
		closed = [],
		from,
		until,
		rate = 0,
		maxNights = 60,
		checkIn = $bindable(''),
		checkOut = $bindable('')
	}: Props = $props();

	const DAY = 86_400_000;

	function parse(value: string): number {
		return Date.parse(value + 'T00:00:00Z');
	}
	function iso(stamp: number): string {
		return new Date(stamp).toISOString().slice(0, 10);
	}
	function addDays(value: string, days: number): string {
		return iso(parse(value) + days * DAY);
	}
	function firstOfMonth(value: string): string {
		return value.slice(0, 7) + '-01';
	}
	function addMonths(value: string, months: number): string {
		const date = new Date(parse(firstOfMonth(value)));
		date.setUTCMonth(date.getUTCMonth() + months);
		return date.toISOString().slice(0, 10);
	}
	function nightsBetween(a: string, b: string): number {
		return Math.round((parse(b) - parse(a)) / DAY);
	}

	const shut = $derived(new Set(closed));

	/*
	 * Empty means "wherever the bookable window starts". Deriving the shown
	 * month rather than seeding state from `from` keeps it correct when the
	 * props change — moving between rooms re-renders this with new dates.
	 */
	let cursor = $state('');
	let hover = $state('');

	const shown = $derived(cursor || firstOfMonth(from));

	/** The two months on show. The second is hidden on a narrow screen by CSS. */
	const months = $derived([shown, addMonths(shown, 1)]);

	const canGoBack = $derived(shown > firstOfMonth(from));
	const canGoOn = $derived(addMonths(shown, 1) <= firstOfMonth(until));

	/**
	 * A grid of six weeks from Monday, with leading and trailing blanks, so
	 * every month renders at the same height and the columns never shift.
	 */
	function grid(monthStart: string): (string | null)[] {
		const start = new Date(parse(monthStart));
		// getUTCDay() is 0 for Sunday; this week begins on Monday.
		const lead = (start.getUTCDay() + 6) % 7;
		const daysInMonth = new Date(
			Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 0)
		).getUTCDate();

		const cells: (string | null)[] = Array(lead).fill(null);
		for (let day = 1; day <= daysInMonth; day++) {
			cells.push(addDays(monthStart, day - 1));
		}
		while (cells.length % 7 !== 0) cells.push(null);
		return cells;
	}

	function monthName(monthStart: string): string {
		return new Date(parse(monthStart)).toLocaleDateString('en-GB', {
			month: 'long',
			year: 'numeric',
			timeZone: 'UTC'
		});
	}

	/** Whether every night from `a` up to (not including) `b` is free. */
	function spanFree(a: string, b: string): boolean {
		for (let day = a; day < b; day = addDays(day, 1)) {
			if (shut.has(day)) return false;
		}
		return true;
	}

	function rangeOk(a: string, b: string): boolean {
		const stay = nightsBetween(a, b);
		return stay >= 1 && stay <= maxNights && spanFree(a, b);
	}

	/** True while the next click sets a departure rather than a fresh arrival. */
	const choosingDeparture = $derived(Boolean(checkIn) && !checkOut);

	function selectable(day: string | null): boolean {
		if (!day) return false;
		if (day < from || day > until) return false;
		if (choosingDeparture) return day > checkIn && rangeOk(checkIn, day);
		// An arrival cannot be a night that is already taken, and there must be
		// at least one free night to be had from it.
		return !shut.has(day) && day < until;
	}

	function pick(day: string) {
		if (choosingDeparture && selectable(day)) {
			checkOut = day;
			hover = '';
			return;
		}
		// Anything else starts again, which is what a guest who clicks a third
		// time, or an unreachable day, means by it.
		checkIn = day;
		checkOut = '';
		hover = '';
	}

	function clear() {
		checkIn = '';
		checkOut = '';
		hover = '';
	}

	/** The far end of the band being drawn: the real one, or the hovered one. */
	const tentative = $derived(
		checkOut || (choosingDeparture && hover && selectable(hover) ? hover : '')
	);

	function dayState(day: string | null) {
		if (!day) return '';
		if (day === checkIn) return 'start';
		if (day === tentative) return 'end';
		if (checkIn && tentative && day > checkIn && day < tentative) return 'inside';
		if (day < from || day > until) return 'out';
		/*
		 * A day can be a taken night and still be a legitimate departure — you
		 * leave on the morning the next guest arrives. Struck through but
		 * clickable reads as a mistake, so anything selectable right now is
		 * drawn as open, whatever else holds that night.
		 */
		if (selectable(day)) return '';
		if (shut.has(day)) return 'closed';
		return '';
	}

	function label(day: string): string {
		const pretty = new Date(parse(day)).toLocaleDateString('en-GB', {
			weekday: 'long',
			day: 'numeric',
			month: 'long',
			timeZone: 'UTC'
		});
		if (shut.has(day) && !choosingDeparture) return `${pretty} — already taken`;
		if (!selectable(day)) return `${pretty} — not available`;
		return choosingDeparture ? `Leave on ${pretty}` : `Arrive on ${pretty}`;
	}

	const stay = $derived(checkIn && checkOut ? nightsBetween(checkIn, checkOut) : 0);
	const weekdays = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
</script>

<div class="kp-cal">
	<input type="hidden" name="check_in" value={checkIn} />
	<input type="hidden" name="check_out" value={checkOut} />

	<div class="kp-cal__head">
		<button
			type="button"
			class="kp-cal__nav"
			onclick={() => (cursor = addMonths(shown, -1))}
			disabled={!canGoBack}
			aria-label="Previous month"
		>
			&#8592;
		</button>
		<p class="kp-cal__prompt" aria-live="polite">
			{#if !checkIn}
				Choose your arrival
			{:else if !checkOut}
				Now choose when you leave
			{:else}
				{stay} {stay === 1 ? 'night' : 'nights'}{#if rate > 0}&nbsp;· <strong>${rate * stay} USD</strong>{/if}
			{/if}
		</p>
		<button
			type="button"
			class="kp-cal__nav"
			onclick={() => (cursor = addMonths(shown, 1))}
			disabled={!canGoOn}
			aria-label="Next month"
		>
			&#8594;
		</button>
	</div>

	<div class="kp-cal__months">
		{#each months as monthStart, index (monthStart)}
			<div class="kp-cal__month" class:kp-cal__month--second={index === 1}>
				<p class="kp-cal__name">{monthName(monthStart)}</p>
				<div class="kp-cal__week">
					{#each weekdays as day (day)}
						<abbr class="kp-cal__dow" title={day}>{day.slice(0, 1)}</abbr>
					{/each}
				</div>
				<div class="kp-cal__grid" role="group" aria-label={monthName(monthStart)}>
					{#each grid(monthStart) as day, cell (monthStart + '-' + cell)}
						{#if day}
							<button
								type="button"
								class="kp-cal__day kp-cal__day--{dayState(day) || 'free'}"
								disabled={!selectable(day)}
								aria-label={label(day)}
								onclick={() => pick(day)}
								onmouseenter={() => (hover = day)}
								onfocus={() => (hover = day)}
							>
								{Number(day.slice(8, 10))}
							</button>
						{:else}
							<span class="kp-cal__day kp-cal__day--blank" aria-hidden="true"></span>
						{/if}
					{/each}
				</div>
			</div>
		{/each}
	</div>

	<div class="kp-cal__foot">
		<span class="kp-cal__key"><i class="kp-cal__swatch kp-cal__swatch--free"></i> Free</span>
		<span class="kp-cal__key"><i class="kp-cal__swatch kp-cal__swatch--closed"></i> Taken</span>
		<span class="kp-cal__key"><i class="kp-cal__swatch kp-cal__swatch--stay"></i> Your stay</span>
		{#if checkIn}
			<button type="button" class="kp-cal__clear" onclick={clear}>Start again</button>
		{/if}
	</div>
</div>
