<!--
	The administration shell.

	Everything used to be one row of identical outlined buttons — six pages,
	"View site" and "Sign out" all in the same visual class, wrapping onto a
	second line. Nothing said which page you were on, which link was the way
	out, or what mattered. A standing rail fixes that: the pages sit in two
	named groups, the current one is marked, and the two actions that are not
	navigation sit apart at the bottom.
-->
<script lang="ts">
	import { page } from '$app/state';
	import { site } from '$lib/content/site';
	import type { LayoutData } from './$types';

	let { data, children }: { data: LayoutData; children: any } = $props();

	const groups = [
		{
			label: 'The desk',
			links: [
				{ href: '/admin', label: 'Enquiries' },
				{ href: '/admin/bookings', label: 'Bookings' },
				{ href: '/admin/calendar', label: 'Diary' }
			]
		},
		{
			label: 'The website',
			links: [
				{ href: '/admin/rooms', label: 'Rooms and rates' },
				{ href: '/admin/content', label: 'Pages and copy' },
				{ href: '/admin/gallery', label: 'Gallery' }
			]
		}
	];

	/** `/admin` is a prefix of every other page, so it only matches exactly. */
	function current(href: string): boolean {
		return href === '/admin'
			? page.url.pathname === '/admin'
			: page.url.pathname === href || page.url.pathname.startsWith(href + '/');
	}
</script>

<svelte:head>
	<title>Admin | {site.name}</title>
	<meta name="robots" content="noindex, nofollow" />
</svelte:head>

{#if page.url.pathname === '/admin/login'}
	{@render children()}
{:else}
	<div class="kpa">
		{#if data.admin}
			<nav class="kpa__rail" aria-label="Administration">
				<a class="kpa__brand" href="/admin">
					<img src="/assets/images/villa/logo.png" alt="" width="132" height="44" />
					<span class="kpa__brand__sub">Villa desk</span>
				</a>

				{#each groups as group (group.label)}
					<p class="kpa__group">{group.label}</p>
					<ul class="kpa__nav">
						{#each group.links as link (link.href)}
							<li>
								<a
									href={link.href}
									class="kpa__link"
									class:kpa__link--on={current(link.href)}
									aria-current={current(link.href) ? 'page' : undefined}
								>
									{link.label}
								</a>
							</li>
						{/each}
					</ul>
				{/each}

				<div class="kpa__rail__foot">
					<a class="kpa__quiet" href="/" target="_blank" rel="noopener">View the website</a>
					<form method="POST" action="/admin/logout">
						<button type="submit" class="kpa__quiet kpa__quiet--button">Sign out</button>
					</form>
					<p class="kpa__who">Signed in as {data.admin.username}</p>
				</div>
			</nav>
		{/if}

		<main class="kpa__main">
			{@render children()}
		</main>
	</div>
{/if}
