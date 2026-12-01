<!--
	The diary: every room against every night of a month.

	This is the view the villa actually works from — who is in, which nights
	are closed, and where the gaps are. It reads the same held nights the
	public calendar shuts and the overlap constraint enforces, so all three
	agree.

	A booking is drawn as one bar across the nights it holds, carrying the
	guest's name, rather than a letter in each cell. A run of initials needs
	decoding; a name does not.
-->
<script lang="ts">
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();

	type Night = (typeof data.nights)[number];

	/** room slug → ISO night → what holds it. */
	const held = $derived.by(() => {
		const map = new Map<string, Map<string, Night>>();
		for (const night of data.nights) {
			let room = map.get(night.room_slug);
			if (!room) map.set(night.room_slug, (room = new Map()));
			room.set(night.day, night);
		}
		return map;
	});

	type Segment = { span: number; night: Night | null };

	/**
	 * Collapses a room's month into runs. Consecutive nights held by the same
	 * reference become one cell, so a four-night stay is one bar with a name
	 * rather than four cells with an initial.
	 */
	function runs(slug: string): Segment[] {
		const room = held.get(slug);
		const out: Segment[] = [];

		for (const day of data.days) {
			const night = room?.get(day.iso) ?? null;
			const last = out[out.length - 1];
			const sameAsLast =
				last && (last.night?.reference ?? null) === (night?.reference ?? null);

			if (sameAsLast) last.span += 1;
			else out.push({ span: 1, night });
		}
		return out;
	}

	function soldIn(slug: string): number {
		const room = held.get(slug);
		if (!room) return 0;
		let count = 0;
		for (const night of room.values()) if (night.kind === 'booking') count++;
		return count;
	}

	const monthName = $derived(
		new Date(Date.parse(data.month + '-01T00:00:00Z')).toLocaleDateString('en-GB', {
			month: 'long',
			year: 'numeric',
			timeZone: 'UTC'
		})
	);

	const freeNights = $derived(
		data.rooms.length * data.days.length -
			data.rooms.reduce((sum, room) => sum + (held.get(room.slug)?.size ?? 0), 0)
	);
	const soldNights = $derived(
		data.rooms.reduce((sum, room) => sum + soldIn(room.slug), 0)
	);
</script>

<svelte:head><title>Diary | Kilimanjaro Pazuri</title></svelte:head>

<header class="kpa-head">
	<div>
		<h1 class="kpa-head__title">{monthName}</h1>
		<p class="kpa-head__sub">
			{soldNights} room-{soldNights === 1 ? 'night' : 'nights'} sold ·
			{freeNights} still free across {data.rooms.length}
			{data.rooms.length === 1 ? 'room' : 'rooms'}.
		</p>
	</div>
	<div class="kpa-head__actions">
		<a class="kpa-btn kpa-btn--second" href="?month={data.previous}">&#8592; Earlier</a>
		<a class="kpa-btn kpa-btn--second" href="?month={data.next}">Later &#8594;</a>
		<a class="kpa-btn kpa-btn--primary" href="/admin/bookings">Add a booking</a>
	</div>
</header>

<div class="kpa-sheet">
	<div class="kpa-scroll">
		<table class="kpa-diary">
			<thead>
				<tr>
					<th class="kpa-diary__room">Room</th>
					{#each data.days as day (day.iso)}
						<th
							class="kpa-diary__dayhead"
							class:kpa-diary__dayhead--weekend={day.weekend}
							class:kpa-diary__dayhead--today={day.iso === data.today}
						>
							{day.day}
						</th>
					{/each}
					<th class="kpa-diary__sold">Sold</th>
				</tr>
			</thead>
			<tbody>
				{#each data.rooms as room (room.slug)}
					<tr>
						<th class="kpa-diary__room">{room.name}</th>
						{#each runs(room.slug) as seg, index (room.slug + '-' + index)}
							{#if seg.night}
								<td
									class="kpa-diary__bar kpa-diary__bar--{seg.night.kind === 'block'
										? 'block'
										: seg.night.status}"
									colspan={seg.span}
									title="{seg.night.label} — {seg.night.reference} ({seg.night.status}), {seg.span} {seg.span === 1 ? 'night' : 'nights'}"
								>
									<span class="kpa-diary__barlabel">{seg.night.label}</span>
								</td>
							{:else}
								<td class="kpa-diary__gap" colspan={seg.span}></td>
							{/if}
						{/each}
						<td class="kpa-diary__sold">{soldIn(room.slug)}</td>
					</tr>
				{/each}
			</tbody>
		</table>
	</div>
</div>

<div class="kpa-diary__key">
	<span><i class="kpa-diary__swatch kpa-diary__swatch--confirmed"></i> Confirmed</span>
	<span><i class="kpa-diary__swatch kpa-diary__swatch--pending"></i> Awaiting you</span>
	<span><i class="kpa-diary__swatch kpa-diary__swatch--block"></i> Closed off</span>
	<span><i class="kpa-diary__swatch kpa-diary__swatch--free"></i> Free</span>
</div>
