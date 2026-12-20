-- ============================================================================
-- 0045  Notifications by email and web push, and five more kinds of news
--
-- Additive and idempotent. The application tolerates this migration not being
-- applied: no email alerts, no push, and the new kinds are not announced.
-- ============================================================================

alter table public.notifications drop constraint if exists notifications_kind_check;
alter table public.notifications
  add constraint notifications_kind_check
  check (kind in ('new_order', 'new_booking', 'payment_claim', 'payment_verified', 'needs_human',
                  'posts_to_approve', 'post_published', 'post_failed',
                  'invoice_paid', 'invoice_overdue',
                  'new_lead', 'library_low', 'channel_down', 'agent_failed', 'delivery_failed'));

alter table public.tenants alter column alert_kinds set default array[
  'payment_claim', 'new_order', 'new_booking', 'needs_human', 'payment_verified',
  'posts_to_approve', 'post_failed', 'post_published', 'invoice_paid', 'invoice_overdue',
  'new_lead', 'library_low', 'channel_down', 'agent_failed', 'delivery_failed'
];

-- The column doubles as the mark that the new kinds have been switched on once,
-- so running this again never re-ticks something an owner has turned off.
do $$
begin
  if not exists (
    select 1 from information_schema.columns
     where table_schema = 'public' and table_name = 'tenants' and column_name = 'alert_email'
  ) then
    alter table public.tenants add column alert_email boolean not null default true;
    update public.tenants
       set alert_kinds = alert_kinds || array['new_lead', 'library_low', 'channel_down', 'agent_failed', 'delivery_failed']
     where alert_kinds is not null;
  end if;
end $$;
-- Columns of tenants are granted one by one (0028).
grant select (alert_email) on public.tenants to authenticated;

-- Both tables are reached only through the API (service role).
create table if not exists public.push_subscriptions (
  id          uuid        primary key default gen_random_uuid(),
  tenant_id   uuid        not null references public.tenants(id) on delete cascade,
  user_id     uuid        not null references auth.users(id) on delete cascade,
  endpoint    text        not null,
  p256dh      text        not null,
  auth        text        not null,
  created_at  timestamptz not null default now(),
  unique (tenant_id, endpoint)
);
alter table public.push_subscriptions enable row level security;
revoke all on public.push_subscriptions from anon, authenticated;
grant all on public.push_subscriptions to service_role;

create table if not exists public.push_keys (
  id                     int  primary key check (id = 1),
  public_key             text not null,
  private_key_encrypted  text not null,
  created_at             timestamptz not null default now()
);
alter table public.push_keys enable row level security;
revoke all on public.push_keys from anon, authenticated;
grant all on public.push_keys to service_role;
