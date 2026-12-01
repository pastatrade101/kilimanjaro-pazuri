-- The owner's side of the booking table, and a version marker for the loader.
--
-- 0005 made a guest booking impossible to double-sell. This adds what the
-- villa needs to actually run the diary: bookings the owner takes by
-- telephone or at the door, and a record of where each one came from.

/*
 * Why the loader needs this table.
 *
 * db.ts skips the whole schema when it finds the 0005 overlap constraint, so
 * on any database that has already seen 0005 this file would never run. A
 * version number the migrations themselves set is the only sentinel that
 * keeps working as files are added, so from here on that is what db.ts reads.
 */
create table if not exists schema_meta (
	id      boolean primary key default true,
	version integer not null,
	applied timestamptz not null default now(),
	constraint schema_meta_one_row check (id)
);

/*
 * A booking taken over the telephone has a name and very often no email
 * address at all — the guest reads out a phone number and that is that.
 * 0005 demanded both, which left the owner unable to record a real booking.
 * The name stays required: a held room nobody can be matched to is useless.
 */
alter table bookings drop constraint if exists bookings_guest_identified;
alter table bookings add  constraint bookings_guest_identified check (
	kind <> 'booking' or guest_name is not null
);

-- Where the booking came in. The owner needs to tell their own entries from
-- the website's, and it is the only way to read the diary honestly later.
alter table bookings add column if not exists source text not null default 'web';
alter table bookings drop constraint if exists bookings_source;
alter table bookings add  constraint bookings_source check (source in ('web', 'admin'));

-- Who took it, for an owner-entered booking. Free text: there is one admin
-- account today, and a name in a note beats a foreign key to nothing.
alter table bookings add column if not exists taken_by text not null default '';

create index if not exists idx_bookings_source on bookings (source, created_at desc);

insert into schema_meta (id, version) values (true, 6)
on conflict (id) do update set version = 6, applied = now();
