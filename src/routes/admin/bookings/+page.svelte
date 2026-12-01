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
		{ key: 'blocked', label: 'Blocked nights' }
	];

	function href(key: string | null) {
		const url = new URL(page.url);
		if (key) url.searchParams.set('status', key);
		else url.searchParams.delete('status');
		return url.pathname + url.search;
	}

	/** A number the owner can read at a glance, rather than an ISO string. */
	function pretty(iso: string) {
		return new Date(iso + 'T00:00:00Z').toLocaleDateString('en-GB', {
			day: 'numeric',
			month: 'short',
			year: 'numeric'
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
</script>

<svelte:head><title>Bookings | Kilimanjaro Pazuri</title></svelte:head>

{#if form?.error}
	<div class="kp-alert kp-alert--bad" role="alert">{form.error}</div>
{:else if form?.created}
	<div class="kp-alert kp-alert--ok" role="status">
		Booked — reference <strong>{form.created}</strong>. Those nights are now closed on the
		website.{#if form.emailed} The guest has been emailed a confirmation.{/if}
	</div>
{:else if form?.moved}
	<div class="kp-alert kp-alert--ok" role="status">Moved to the new dates.</div>
{:else if form?.blocked}
	<div class="kp-alert kp-alert--ok" role="status">Those nights are closed off.</div>
{/if}

<div class="row gutter-y-30 mb-4">
	{#each [['pending', 'Awaiting you'], ['confirmed', 'Confirmed'], ['blocked', 'Blocked'], ['declined', 'Declined']] as [key, label] (key)}
		<div class="col-6 col-lg-3">
			<div class="kp-rates text-center py-4">
				<span class="kp-room__price">{data.counts[key] ?? 0}</span>
				<span class="d-block kp-rate__summary">{label}</span>
			</div>
		</div>
	{/each}
</div>

{#if arriving > 0}
	<div class="kp-alert kp-alert--ok mb-3">
		{arriving} confirmed {arriving === 1 ? 'arrival' : 'arrivals'} still to come.
	</div>
{/if}

<div class="d-flex flex-wrap gap-2 mb-3">
	{#each filters as filter (filter.label)}
		<a
			href={href(filter.key)}
			class="zoomvilla-btn {data.filter === filter.key ? '' : 'zoomvilla-btn--border'}"
		>
			{filter.label}
		</a>
	{/each}
</div>

<!--
	A booking the villa took itself, by telephone, WhatsApp or at the door.

	Same table as a website booking, so the overlap constraint covers both: this
	closes the nights on the public calendar straight away, and it cannot be
	saved on top of a stay that is already held.
-->
<details class="kp-admin__block mb-3">
	<summary>Add a booking we took ourselves</summary>
	<form method="POST" action="?/create" use:enhance class="kp-form kp-admin__block__form">
		<div class="kp-field-row">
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
		</div>

		<div class="kp-field-row">
			<div class="kp-field">
				<label for="ab-name">Guest name</label>
				<input id="ab-name" type="text" name="name" required maxlength="120" />
			</div>
			<div class="kp-field">
				<label for="ab-guests">Guests</label>
				<input id="ab-guests" type="number" name="guests" min="1" max="20" value="2" required />
			</div>
		</div>

		<div class="kp-field-row">
			<div class="kp-field">
				<label for="ab-email">Email <span class="kp-field__hint">optional</span></label>
				<input id="ab-email" type="email" name="email" maxlength="200" />
			</div>
			<div class="kp-field">
				<label for="ab-phone">Telephone or WhatsApp</label>
				<input id="ab-phone" type="tel" name="phone" maxlength="40" />
			</div>
		</div>

		<div class="kp-field-row">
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
		</div>

		<div class="kp-field">
			<label for="ab-message">Note <span class="kp-field__hint">optional</span></label>
			<input id="ab-message" type="text" name="message" placeholder="Paying cash on arrival, late check-in…" />
		</div>

		<!-- Deliberately off by default: the owner has usually just told this
		     guest on the telephone that they are booked. -->
		<label class="kp-check">
			<input type="checkbox" name="notify" />
			Email the guest a confirmation (needs an email address)
		</label>

		<button type="submit" class="kp-btn kp-btn--primary">Save this booking</button>
	</form>
</details>

<!--
	Taking nights off sale. It writes into the same table as a booking, so the
	database refuses a block that would sit on top of one.
-->
<details class="kp-admin__block mb-4">
	<summary>Close nights off sale</summary>
	<form method="POST" action="?/block" use:enhance class="kp-form kp-admin__block__form">
		<div class="kp-field-row">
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
		</div>
		<div class="kp-field">
			<label for="bl-reason">Why (optional)</label>
			<input id="bl-reason" type="text" name="reason" placeholder="Maintenance, family staying…" />
		</div>
		<button type="submit" class="kp-btn kp-btn--primary">Close these nights</button>
	</form>
</details>

{#if data.bookings.length === 0}
	<div class="kp-alert kp-alert--ok">Nothing here yet.</div>
{:else}
	<div style="overflow-x:auto;">
		<table class="kp-admin__table">
			<thead>
				<tr>
					<th>Reference</th>
					<th>Room</th>
					<th>Stay</th>
					<th>Guest</th>
					<th>Total</th>
					<th>Status</th>
				</tr>
			</thead>
			<tbody>
				{#each data.bookings as booking (booking.id)}
					<tr class:kp-admin__row--past={booking.check_out < data.today}>
						<td>
							<strong>{booking.reference}</strong>
							{#if booking.kind === 'block'}
								<span class="d-block kp-badge">blocked</span>
							{:else}
								<span class="d-block kp-badge">{booking.created_at}</span>
								<span class="d-block kp-badge">
									{booking.source === 'admin' ? 'taken by us' : 'from the website'}
								</span>
							{/if}
						</td>
						<td>{booking.room_name ?? booking.room_slug}</td>
						<td>
							<span class="d-block">{pretty(booking.check_in)}</span>
							<span class="d-block">→ {pretty(booking.check_out)}</span>
							<span class="d-block kp-badge">
								{booking.nights}
								{booking.nights === 1 ? 'night' : 'nights'}
							</span>
						</td>
						<td>
							{#if booking.kind === 'block'}
								<em>{booking.message || 'Closed off'}</em>
							{:else}
								<strong>{booking.guest_name}</strong>
								<span class="d-block"><a href="mailto:{booking.email}">{booking.email}</a></span>
								{#if booking.phone}
									<span class="d-block">
										<a href={whatsapp(booking)} target="_blank" rel="noopener">
											WhatsApp {booking.phone}
										</a>
									</span>
								{/if}
								<span class="d-block kp-badge">
									{booking.guests}
									{booking.guests === 1 ? 'guest' : 'guests'}
								</span>
								{#if booking.message}<span class="d-block">{booking.message}</span>{/if}
							{/if}
						</td>
						<td>
							{#if booking.kind === 'booking'}
								<strong>${booking.total_usd}</strong>
								<span class="d-block kp-badge">${booking.rate_usd}/night</span>
							{/if}
						</td>
						<td>
							<span class="d-block kp-badge">{booking.status}</span>

							<!-- Shifting a stay is the commonest change of all; the
							     constraint refuses a move onto held nights. -->
							<details class="kp-admin__move">
								<summary>Move</summary>
								<form method="POST" action="?/move" use:enhance class="kp-admin__move__form">
									<input type="hidden" name="id" value={booking.id} />
									<label for="mv-in-{booking.id}">Arrival</label>
									<input id="mv-in-{booking.id}" type="date" name="check_in"
										value={booking.check_in} required />
									<label for="mv-out-{booking.id}">Departure</label>
									<input id="mv-out-{booking.id}" type="date" name="check_out"
										value={booking.check_out} required />
									<button type="submit" class="kp-btn kp-btn--outline kp-btn--small">
										Save dates
									</button>
								</form>
							</details>

							{#if booking.kind === 'block'}
								<form method="POST" action="?/unblock" use:enhance>
									<input type="hidden" name="id" value={booking.id} />
									<button type="submit" class="kp-btn kp-btn--outline kp-btn--small">
										Reopen
									</button>
								</form>
							{:else}
								<form method="POST" action="?/status" use:enhance class="d-flex flex-wrap gap-1">
									<input type="hidden" name="id" value={booking.id} />
									{#if booking.status !== 'confirmed'}
										<button name="status" value="confirmed" class="kp-btn kp-btn--primary kp-btn--small">
											Confirm
										</button>
									{/if}
									{#if booking.status === 'pending'}
										<button name="status" value="declined" class="kp-btn kp-btn--outline kp-btn--small">
											Decline
										</button>
									{/if}
									{#if booking.status === 'confirmed'}
										<button name="status" value="cancelled" class="kp-btn kp-btn--outline kp-btn--small">
											Cancel
										</button>
									{/if}
								</form>
							{/if}
						</td>
					</tr>
				{/each}
			</tbody>
		</table>
	</div>
{/if}
