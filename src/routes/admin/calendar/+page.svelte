<!--
	The diary: every room against every night of a month.

	This is the view the villa actually works from — who is in, which nights are
	closed, and where the gaps are. It reads the same held nights the public
	calendar shuts and the overlap constraint enforces, so all three agree.
-->
<script lang="ts">
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();

	/** room slug → ISO night → what holds it. */
	const held = $derived.by(() => {
		const map = new Map<string, Map<string, (typeof data.nights)[number]>>();
		for (const night of data.nights) {
			let room = map.get(night.room_slug);
			if (!room) map.set(night.room_slug, (room = new Map()));
			room.set(night.day, night);
		}
		return map;
	});

	function at(slug: string, iso: string) {
		return held.get(slug)?.get(iso);
	}

	const monthName = $derived(
		new Date(Date.parse(data.month + '-01T00:00:00Z')).toLocaleDateString('en-GB', {
			month: 'long',
			year: 'numeric',
			timeZone: 'UTC'
		})
	);

	/** Nights sold this month, per room, for the row summary. */
	function soldIn(slug: string): number {
		const room = held.get(slug);
		if (!room) return 0;
		let count = 0;
		for (const night of room.values()) if (night.kind === 'booking') count++;
		return count;
	}

	const totalFree = $derived(
		data.rooms.length * data.days.length -
			data.rooms.reduce((sum, room) => sum + (held.get(room.slug)?.size ?? 0), 0)
	);
</script>

<svelte:head><title>Diary | Kilimanjaro Pazuri</title></svelte:head>

<div class="kp-diary__head">
	<a class="kp-btn kp-btn--outline kp-btn--small" href="?month={data.previous}">&#8592; Earlier</a>
	<h2 class="kp-diary__month">{monthName}</h2>
	<a class="kp-btn kp-btn--outline kp-btn--small" href="?month={data.next}">Later &#8594;</a>
</div>

<p class="kp-diary__summary">
	{totalFree} free room-nights across {data.rooms.length}
	{data.rooms.length === 1 ? 'room' : 'rooms'} this month.
</p>

<div class="kp-diary__scroll">
	<table class="kp-diary">
		<thead>
			<tr>
				<th class="kp-diary__room">Room</th>
				{#each data.days as day (day.iso)}
					<th
						class="kp-diary__dayhead"
						class:kp-diary__dayhead--weekend={day.weekend}
						class:kp-diary__dayhead--today={day.iso === data.today}
					>
						{day.day}
					</th>
				{/each}
				<th class="kp-diary__sold">Sold</th>
			</tr>
		</thead>
		<tbody>
			{#each data.rooms as room (room.slug)}
				<tr>
					<th class="kp-diary__room">{room.name}</th>
					{#each data.days as day (day.iso)}
						{@const night = at(room.slug, day.iso)}
						<td
							class="kp-diary__cell"
							class:kp-diary__cell--weekend={day.weekend}
							class:kp-diary__cell--booking={night?.kind === 'booking'}
							class:kp-diary__cell--block={night?.kind === 'block'}
							class:kp-diary__cell--pending={night?.status === 'pending'}
							title={night
								? `${room.name}, ${day.iso} — ${night.label} (${night.reference}, ${night.status})`
								: `${room.name}, ${day.iso} — free`}
						>
							<span class="kp-diary__mark">
								{#if night}{night.label.slice(0, 1).toUpperCase()}{/if}
							</span>
						</td>
					{/each}
					<td class="kp-diary__sold">{soldIn(room.slug)}</td>
				</tr>
			{/each}
		</tbody>
	</table>
</div>

<div class="kp-diary__key">
	<span><i class="kp-diary__swatch kp-diary__swatch--free"></i> Free</span>
	<span><i class="kp-diary__swatch kp-diary__swatch--booking"></i> Booked</span>
	<span><i class="kp-diary__swatch kp-diary__swatch--pending"></i> Pending</span>
	<span><i class="kp-diary__swatch kp-diary__swatch--block"></i> Closed off</span>
	<a href="/admin/bookings">Add or move a booking &#8594;</a>
</div>
