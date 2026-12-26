-- ============================================================================
-- 0046  Google Calendar and Meet
--
-- A business connects its own Google account. Every booking is then written to
-- a "Shwari bookings" calendar in it, and services marked as online get a Meet
-- link.
--
-- Additive and idempotent. The application tolerates this migration not being
-- applied: Google cannot be connected and bookings behave as they did before.
-- ============================================================================

alter table public.services add column if not exists online_meeting boolean not null default false;

-- ends_at is only set for bookings that span days (website rentals and stays).
alter table public.appointments add column if not exists ends_at timestamptz;
alter table public.appointments add column if not exists meet_link text;
-- What the customer was last told: the link and the time it was for.
alter table public.appointments add column if not exists meet_link_sent text;
-- True while the calendar is behind the booking.
alter table public.appointments add column if not exists calendar_dirty boolean not null default false;
alter table public.appointments add column if not exists calendar_state text;
alter table public.appointments add column if not exists calendar_error text;
alter table public.appointments add column if not exists calendar_tried_at timestamptz;

create index if not exists appointments_calendar_dirty_idx
  on public.appointments (tenant_id, calendar_tried_at) where calendar_dirty;

-- Marked by the database, so no write path can forget: the agents, the
-- dashboard, the booking website, data erasure and whatever comes next.
create or replace function public.mark_calendar_dirty()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    new.calendar_dirty := true;
  elsif (new.starts_at, new.ends_at, new.duration_minutes, new.status, new.service_name, new.customer_name, new.notes)
        is distinct from
        (old.starts_at, old.ends_at, old.duration_minutes, old.status, old.service_name, old.customer_name, old.notes) then
    new.calendar_dirty := true;
  end if;
  return new;
end;
$$;

drop trigger if exists appointments_calendar_dirty on public.appointments;
create trigger appointments_calendar_dirty
  before insert or update on public.appointments
  for each row execute function public.mark_calendar_dirty();

-- One Google account per business. Reached only through the API (service role):
-- there is no policy, so no browser key can read a row.
create table if not exists public.google_connections (
  tenant_id               uuid        primary key references public.tenants(id) on delete cascade,
  google_email            text,
  -- AES-256-GCM envelope. Null once disconnected.
  refresh_token_encrypted text,
  -- Kept after disconnecting, so reconnecting reuses the same calendar.
  calendar_id             text,
  status                  text        not null default 'active'
                            check (status in ('active', 'broken', 'disconnected')),
  connected_by            uuid,
  connected_at            timestamptz not null default now(),
  updated_at              timestamptz not null default now()
);

alter table public.google_connections enable row level security;
revoke all on public.google_connections from anon, authenticated;
grant all on public.google_connections to service_role;
