<script lang="ts">
	import { enhance } from '$app/forms';
	import { page } from '$app/state';
	import type { ActionData, PageData } from './$types';

	let { data, form }: { data: PageData; form: ActionData } = $props();

	const filters = [
		{ key: null, label: 'All' },
		{ key: 'pending', label: 'Awaiting you' },
		{ key: 'confirmed', label: 'Confirmed' },
		{ key: 'declined', label: 'Declined' },
		{ key: 'cancelled', label: 'Cancelled' },
		{ key: 'blocked', label: 'Closed nights' }
	];

	/** The four worth a number at the top; the rest live in the filter row. */
	const counts = [
		{ key: 'pending', label: 'Awaiting you', wait: true },
		{ key: 'confirmed', label: 'Confirmed', wait: false },
		{ key: 'blocked', label: 'Closed nights', wait: false },
		{ key: 'declined', label: 'Declined', wait: false }
	];

	function href(key: string | null) {
		const url = new URL(page.url);
		if (key) url.searchParams.set('status', key);
		else url.searchParams.delete('status');
		return url.pathname + url.search;
	}

	/** A date the owner can read at a glance, rather than an ISO string. */
	function pretty(iso: string) {
		return new Date(iso + 'T00:00:00Z').toLocaleDateString('en-GB', {
			day: 'numeric',
			month: 'short',
			year: 'numeric',
			timeZone: 'UTC'
		});
	}

	/** Replying on WhatsApp is how this villa actually talks to guests. */
	function whatsapp(booking: { phone: string | null; reference: string; room_name?: string }) {
		const digits = (booking.phone ?? '').replace(/[^0-9]/g, '');
		const text = encodeURIComponent(
			`Hello, about your booking ${booking.reference} for the ${booking.room_name ?? 'villa'} — `
		);
		return `https://wa.me/${digits}?text=${text}`;
	}

	const arriving = $derived(
		data.bookings.filter((b) => b.status === 'confirmed' && b.check_in >= data.today).length
	);
	const waiting = $derived(data.counts.pending ?? 0);
</script>

<svelte:head><title>Bookings | Kilimanjaro Pazuri</title></svelte:head>

<header class="kpa-head">
	<div>
		<h1 class="kpa-head__title">Bookings</h1>
		<p class="kpa-head__sub">
			Every stay and every night closed off — the website's and your own.
		</p>
	</div>
	<div class="kpa-head__actions">
		<a class="kpa-btn kpa-btn--second" href="/admin/calendar">Open the diary</a>
	</div>
</header>

{#if form?.error}
	<div class="kpa-flash kpa-flash--bad" role="alert">{form.error}</div>
{:else if form?.created}
	<div class="kpa-flash kpa-flash--good" role="status">
		Booked — reference <strong>{form.created}</strong>. Those nights are now closed on the
		website.{#if form.emailed} The guest has been emailed a confirmation.{/if}
	</div>
{:else if form?.moved}
	<div class="kpa-flash kpa-flash--good" role="status">Moved to the new dates.</div>
{:else if form?.blocked}
	<div class="kpa-flash kpa-flash--good" role="status">Those nights are closed off.</div>
{:else if form?.unblocked}
	<div class="kpa-flash kpa-flash--good" role="status">Those nights are back on sale.</div>
{/if}

{#if waiting > 0}
	<div class="kpa-flash">
		<span>
			<strong>{waiting}</strong>
			{waiting === 1 ? 'request is' : 'requests are'} waiting on you.
			{#if arriving > 0}
				{arriving} confirmed {arriving === 1 ? 'arrival' : 'arrivals'} still to come.
			{/if}
		</span>
	</div>
{/if}

<div class="kpa-counts">
	{#each counts as count (count.key)}
		{@const n = data.counts[count.key] ?? 0}
		<a
			class="kpa-count"
			class:kpa-count--wait={count.wait && n > 0}
			class:kpa-count--zero={n === 0}
			href={href(count.key)}
		>
			<span class="kpa-count__n">{n}</span>
			<span class="kpa-count__label">{count.label}</span>
		</a>
	{/each}
</div>

<!--
	A booking the villa took itself, by telephone, WhatsApp or at the door.

	Same table as a website booking, so the overlap constraint covers both: it
	closes the nights on the public calendar straight away, and it cannot be
	saved on top of a stay that is already held.
-->
<details class="kpa-panel">
	<summary>Add a booking we took ourselves</summary>
	<div class="kpa-panel__body">
		<form method="POST" action="?/create" use:enhance>
			<div class="kpa-grid">
				<div class="kp-field">
					<label for="ab-room">Room</label>
					<select id="ab-room" name="room" required>
						{#each data.rooms as room (room.slug)}
							<option value={room.slug}>{room.name} — ${room.rate_usd}/night</option>
						{/each}
					</select>
				</div>
				<div class="kp-field">
					<label for="ab-in">Arrival</label>
					<input id="ab-in" type="date" name="check_in" required />
				</div>
				<div class="kp-field">
					<label for="ab-out">Departure</label>
					<input id="ab-out" type="date" name="check_out" required />
				</div>
				<div class="kp-field">
					<label for="ab-guests">Guests</label>
					<input id="ab-guests" type="number" name="guests" min="1" max="20" value="2" required />
				</div>
			</div>

			<div class="kpa-grid">
				<div class="kp-field">
					<label for="ab-name">Guest name</label>
					<input id="ab-name" type="text" name="name" required maxlength="120" />
				</div>
				<div class="kp-field">
					<label for="ab-phone">Telephone or WhatsApp</label>
					<input id="ab-phone" type="tel" name="phone" maxlength="40" />
				</div>
				<div class="kp-field">
					<label for="ab-email">Email <span class="kp-field__hint">optional</span></label>
					<input id="ab-email" type="email" name="email" maxlength="200" />
				</div>
			</div>

			<div class="kpa-grid">
				<div class="kp-field">
					<label for="ab-rate">
						Rate per night <span class="kp-field__hint">blank uses the room rate</span>
					</label>
					<input id="ab-rate" type="number" name="rate" min="0" step="1" placeholder="e.g. 85" />
				</div>
				<div class="kp-field">
					<label for="ab-status">Status</label>
					<select id="ab-status" name="status">
						<option value="confirmed">Confirmed</option>
						<option value="pending">Pending — not settled yet</option>
					</select>
				</div>
				<div class="kp-field">
					<label for="ab-message">Note <span class="kp-field__hint">optional</span></label>
					<input id="ab-message" type="text" name="message" placeholder="Paying cash on arrival…" />
				</div>
			</div>

			<!-- Deliberately off by default: the owner has usually just told this
			     guest on the telephone that they are booked. -->
			<label class="kp-check">
				<input type="checkbox" name="notify" />
				Email the guest a confirmation (needs an email address)
			</label>

			<button type="submit" class="kpa-btn kpa-btn--primary">Save this booking</button>
		</form>
	</div>
</details>

<!--
	Taking nights off sale. It writes into the same table as a booking, so the
	database refuses a block that would sit on top of one.
-->
<details class="kpa-panel">
	<summary>Close nights off sale</summary>
	<div class="kpa-panel__body">
		<form method="POST" action="?/block" use:enhance>
			<div class="kpa-grid">
				<div class="kp-field">
					<label for="bl-room">Room</label>
					<select id="bl-room" name="room" required>
						{#each data.rooms as room (room.slug)}
							<option value={room.slug}>{room.name}</option>
						{/each}
					</select>
				</div>
				<div class="kp-field">
					<label for="bl-from">First night</label>
					<input id="bl-from" type="date" name="from" required min={data.today} />
				</div>
				<div class="kp-field">
					<label for="bl-to">Free again on</label>
					<input id="bl-to" type="date" name="to" required min={data.today} />
				</div>
				<div class="kp-field">
					<label for="bl-reason">Why <span class="kp-field__hint">optional</span></label>
					<input id="bl-reason" type="text" name="reason" placeholder="Maintenance, family staying…" />
				</div>
			</div>
			<button type="submit" class="kpa-btn kpa-btn--second">Close these nights</button>
		</form>
	</div>
</details>

<div class="kpa-bar">
	{#each filters as filter (filter.label)}
		<a href={href(filter.key)} class="kpa-tab" class:kpa-tab--on={data.filter === filter.key}>
			{filter.label}
		</a>
	{/each}
</div>

<div class="kpa-sheet">
	{#if data.bookings.length === 0}
		<div class="kpa-empty">
			<p class="kpa-empty__title">Nothing here yet</p>
			<p>
				{#if data.filter}
					No bookings with that status. <a href={href(null)}>Show them all</a>.
				{:else}
					When a guest books on the website it appears here, and you can add one yourself above.
				{/if}
			</p>
		</div>
	{:else}
		<div class="kpa-scroll">
			<table class="kpa-table">
				<thead>
					<tr>
						<th>Booking</th>
						<th>Guest</th>
						<th>Room</th>
						<th>Stay</th>
						<th class="kpa-num">Total</th>
						<th>Status</th>
						<th><span class="kpa-vh">Actions</span></th>
					</tr>
				</thead>
				<tbody>
					{#each data.bookings as booking (booking.id)}
						<tr class:kpa-past={booking.check_out < data.today}>
							<td>
								<span class="kpa-ref">{booking.reference}</span>
								<span class="kpa-sub">
									{#if booking.kind === 'block'}
										Closed off
									{:else}
										{booking.source === 'admin' ? 'Taken by us' : 'Website'}
									{/if}
								</span>
							</td>

							<td>
								{#if booking.kind === 'block'}
									<em class="kpa-who__line">{booking.message || 'No reason given'}</em>
								{:else}
									<span class="kpa-who__name">{booking.guest_name}</span>
									{#if booking.email}
										<span class="kpa-who__line">
											<a href="mailto:{booking.email}">{booking.email}</a>
										</span>
									{/if}
									{#if booking.phone}
										<span class="kpa-who__line">
											<a href={whatsapp(booking)} target="_blank" rel="noopener">
												{booking.phone}
											</a>
										</span>
									{/if}
									<span class="kpa-sub">
										{booking.guests}
										{booking.guests === 1 ? 'guest' : 'guests'}
									</span>
									{#if booking.message}
										<span class="kpa-sub kpa-note" title={booking.message}>
											{booking.message}
										</span>
									{/if}
								{/if}
							</td>

							<td class="kpa-room" data-label="Room">{booking.room_name ?? booking.room_slug}</td>

							<td class="kpa-stay" data-label="Stay">
								{pretty(booking.check_in)}
								<span class="kpa-stay__to">→ {pretty(booking.check_out)}</span>
								<span class="kpa-sub">
									{booking.nights}
									{booking.nights === 1 ? 'night' : 'nights'}
								</span>
							</td>

							<td class="kpa-num" data-label="Total">
								{#if booking.kind === 'booking'}
									${booking.total_usd}
									<span class="kpa-sub">${booking.rate_usd}/night</span>
								{:else}
									<span class="kpa-sub">—</span>
								{/if}
							</td>

							<td data-label="Status">
								<span class="kpa-state kpa-state--{booking.status}">{booking.status}</span>
							</td>

							<td class="kpa-acts">
								<div class="kpa-row-actions">
									{#if booking.kind === 'block'}
										<form method="POST" action="?/unblock" use:enhance>
											<input type="hidden" name="id" value={booking.id} />
											<button type="submit" class="kpa-btn kpa-btn--quiet kpa-btn--sm">
												Reopen
											</button>
										</form>
									{:else}
										<form method="POST" action="?/status" use:enhance class="kpa-row-actions">
											<input type="hidden" name="id" value={booking.id} />
											{#if booking.status !== 'confirmed'}
												<button name="status" value="confirmed" class="kpa-btn kpa-btn--primary kpa-btn--sm">
													Confirm
												</button>
											{/if}
											{#if booking.status === 'pending'}
												<button name="status" value="declined" class="kpa-btn kpa-btn--quiet kpa-btn--sm">
													Decline
												</button>
											{/if}
											{#if booking.status === 'confirmed'}
												<button name="status" value="cancelled" class="kpa-btn kpa-btn--danger kpa-btn--sm">
													Cancel
												</button>
											{/if}
										</form>
									{/if}
								</div>

								<!-- Shifting a stay is the commonest change of all; the
								     constraint refuses a move onto held nights. -->
								<details class="kpa-move">
									<summary>Move dates</summary>
									<form method="POST" action="?/move" use:enhance class="kpa-move__form">
										<input type="hidden" name="id" value={booking.id} />
										<label for="mv-in-{booking.id}">Arrival</label>
										<input id="mv-in-{booking.id}" type="date" name="check_in"
											value={booking.check_in} required />
										<label for="mv-out-{booking.id}">Departure</label>
										<input id="mv-out-{booking.id}" type="date" name="check_out"
											value={booking.check_out} required />
										<button type="submit" class="kpa-btn kpa-btn--second kpa-btn--sm">
											Save dates
										</button>
									</form>
								</details>
							</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
	{/if}
</div>
