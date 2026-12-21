/**
 * Numbered, forward-only migrations. Add a new entry to change the schema;
 * never edit one that has shipped. Kept in TypeScript so the build copies them.
 *
 * Times of day are stored as minutes from midnight in the business's time zone;
 * moments are timestamptz (UTC). Converting between the two happens in one place:
 * src/availability/engine.ts.
 */
export const migrations: { id: string; sql: string }[] = [
  {
    id: '001_init',
    sql: `
      create extension if not exists btree_gist;

      -- One business per deployment. The check keeps it to a single row.
      create table business (
        id int primary key default 1 check (id = 1),
        name text not null,
        tagline text,
        timezone text not null,
        email text,
        phone text,
        address text,
        currency text not null default 'USD',
        slot_interval_min int not null default 15 check (slot_interval_min between 5 and 120),
        min_notice_min int not null default 120 check (min_notice_min between 0 and 20160),
        max_advance_days int not null default 60 check (max_advance_days between 1 and 365),
        cancel_cutoff_min int not null default 120 check (cancel_cutoff_min between 0 and 20160),
        reminder_offsets_min int[] not null default '{1440,120}',
        updated_at timestamptz not null default now()
      );

      -- Bookable people and dashboard accounts are the same table: a staff member
      -- with no password can be booked but can't sign in.
      create table staff (
        id uuid primary key default gen_random_uuid(),
        name text not null,
        email text,
        role text not null default 'staff' check (role in ('owner', 'staff')),
        password_hash text,
        color text not null default '#7a2e55',
        bio text,
        bookable boolean not null default true,
        active boolean not null default true,
        created_at timestamptz not null default now()
      );
      create unique index staff_email_key on staff (lower(email)) where email is not null;

      create table sessions (
        id uuid primary key default gen_random_uuid(),
        staff_id uuid not null references staff(id) on delete cascade,
        token_hash text not null unique,
        expires_at timestamptz not null,
        last_seen_at timestamptz not null default now(),
        created_at timestamptz not null default now()
      );
      create index sessions_staff_idx on sessions (staff_id);

      create table password_tokens (
        id uuid primary key default gen_random_uuid(),
        staff_id uuid not null references staff(id) on delete cascade,
        token_hash text not null unique,
        expires_at timestamptz not null,
        used_at timestamptz,
        created_at timestamptz not null default now()
      );

      create table services (
        id uuid primary key default gen_random_uuid(),
        name text not null,
        description text,
        duration_min int not null check (duration_min between 5 and 600),
        buffer_before_min int not null default 0 check (buffer_before_min between 0 and 240),
        buffer_after_min int not null default 0 check (buffer_after_min between 0 and 240),
        price_cents int check (price_cents >= 0),
        active boolean not null default true,
        sort int not null default 0,
        created_at timestamptz not null default now()
      );

      create table staff_services (
        staff_id uuid not null references staff(id) on delete cascade,
        service_id uuid not null references services(id) on delete cascade,
        primary key (staff_id, service_id)
      );

      -- ISO weekday (1 = Monday). Several rows a day make room for breaks.
      create table working_hours (
        id uuid primary key default gen_random_uuid(),
        staff_id uuid not null references staff(id) on delete cascade,
        weekday int not null check (weekday between 1 and 7),
        start_min int not null check (start_min between 0 and 1439),
        end_min int not null check (end_min between 1 and 1440),
        check (end_min > start_min)
      );
      create index working_hours_staff_idx on working_hours (staff_id, weekday);

      create table time_off (
        id uuid primary key default gen_random_uuid(),
        staff_id uuid not null references staff(id) on delete cascade,
        starts_at timestamptz not null,
        ends_at timestamptz not null,
        reason text,
        created_by uuid references staff(id) on delete set null,
        created_at timestamptz not null default now(),
        check (ends_at > starts_at)
      );
      create index time_off_staff_idx on time_off (staff_id, ends_at);

      create table customers (
        id uuid primary key default gen_random_uuid(),
        name text not null,
        email text not null,
        phone text,
        created_at timestamptz not null default now()
      );
      create unique index customers_email_key on customers (lower(email));

      create table bookings (
        id uuid primary key default gen_random_uuid(),
        service_id uuid not null references services(id),
        staff_id uuid not null references staff(id),
        customer_id uuid not null references customers(id),
        starts_at timestamptz not null,
        ends_at timestamptz not null,
        -- The visit plus its buffers: the time nobody else may book.
        busy_from timestamptz not null,
        busy_until timestamptz not null,
        status text not null default 'confirmed' check (status in ('confirmed', 'cancelled', 'completed', 'no_show')),
        source text not null check (source in ('online', 'staff')),
        customer_note text,
        -- Copied at booking time, so renaming or repricing a service doesn't rewrite history.
        service_name text not null,
        price_cents int,
        cancelled_at timestamptz,
        cancel_reason text,
        created_at timestamptz not null default now(),
        updated_at timestamptz not null default now(),
        check (ends_at > starts_at),
        check (busy_from <= starts_at and busy_until >= ends_at),
        -- The last line of defence against double booking: the database itself refuses
        -- two live bookings for one person whose busy times overlap.
        constraint bookings_no_overlap exclude using gist (
          staff_id with =,
          tstzrange(busy_from, busy_until, '[)') with &&
        ) where (status <> 'cancelled')
      );
      create index bookings_starts_idx on bookings (starts_at);
      create index bookings_staff_idx on bookings (staff_id, starts_at);
      create index bookings_customer_idx on bookings (customer_id);

      create table booking_events (
        id uuid primary key default gen_random_uuid(),
        booking_id uuid not null references bookings(id) on delete cascade,
        type text not null,
        actor text not null,
        detail jsonb not null default '{}',
        created_at timestamptz not null default now()
      );
      create index booking_events_booking_idx on booking_events (booking_id, created_at);

      -- The email queue. A row per message with the moment it is due; the job claims
      -- due rows, sends them and records the outcome, so each message goes out once.
      create table notifications (
        id uuid primary key default gen_random_uuid(),
        booking_id uuid not null references bookings(id) on delete cascade,
        kind text not null check (kind in ('confirmation', 'reminder', 'cancelled', 'rescheduled', 'staff_new', 'staff_cancelled')),
        offset_min int,
        due_at timestamptz not null,
        status text not null default 'pending' check (status in ('pending', 'sending', 'sent', 'failed', 'skipped')),
        attempts int not null default 0,
        locked_at timestamptz,
        sent_at timestamptz,
        last_error text,
        created_at timestamptz not null default now()
      );
      create index notifications_due_idx on notifications (due_at) where status in ('pending', 'sending');
      create index notifications_booking_idx on notifications (booking_id);

      create table outbox_emails (
        id uuid primary key default gen_random_uuid(),
        booking_id uuid references bookings(id) on delete cascade,
        to_email text not null,
        subject text not null,
        text_body text not null,
        html_body text not null,
        ics text,
        sent_at timestamptz,
        error text,
        created_at timestamptz not null default now()
      );
      create index outbox_booking_idx on outbox_emails (booking_id);
    `,
  },
  {
    id: '002_staff_notices',
    sql: `
      -- Team emails can go to a named person (the one a booking moved away from), and a
      -- moved booking tells its team member too.
      alter table notifications add column staff_id uuid references staff(id) on delete set null;
      alter table notifications drop constraint notifications_kind_check;
      alter table notifications add constraint notifications_kind_check check (kind in
        ('confirmation', 'reminder', 'cancelled', 'rescheduled', 'staff_new', 'staff_cancelled', 'staff_moved', 'staff_moved_away'));
    `,
  },
  {
    id: '003_opening_hours_closed_dates',
    sql: `
      -- The business's own opening hours: shown on the booking page and copied to new team members.
      create table business_hours (
        weekday int not null check (weekday between 1 and 7),
        start_min int not null check (start_min between 0 and 1440),
        end_min int not null check (end_min between 0 and 1440 and end_min > start_min)
      );
      insert into business_hours (weekday, start_min, end_min)
      values (1, 540, 1020), (2, 540, 1020), (3, 540, 1020), (4, 540, 1020), (5, 540, 1020);

      -- Whole days nobody can be booked (public holidays, a refit). Local dates in the business's zone.
      create table closed_dates (
        id uuid primary key default gen_random_uuid(),
        starts_on date not null,
        ends_on date not null check (ends_on >= starts_on),
        reason text,
        created_at timestamptz not null default now()
      );

      -- Phone and walk-in bookings made by the team may have no email.
      alter table customers alter column email drop not null;
    `,
  },
];
