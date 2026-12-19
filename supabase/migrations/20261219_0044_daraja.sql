-- ============================================================================
-- 0044  M-Pesa STK push with a business's own Daraja app
-- ============================================================================

create table if not exists public.daraja_accounts (
  tenant_id          uuid        primary key references public.tenants(id) on delete cascade,
  environment        text        not null check (environment in ('sandbox', 'production')),
  kind               text        not null check (kind in ('paybill', 'till')),
  shortcode          text        not null,
  till_number        text,
  credentials_cipher text        not null,
  connected_by       uuid,
  created_at         timestamptz not null default now()
);

-- The server only: these credentials move money.
alter table public.daraja_accounts enable row level security;
revoke all on public.daraja_accounts from anon, authenticated;
grant all on public.daraja_accounts to service_role;

alter table public.collections add column if not exists provider text not null default 'paystack';
alter table public.collections add column if not exists checkout_request_id text;
alter table public.collections add column if not exists phone text;
alter table public.collections drop constraint if exists collections_status_check;
alter table public.collections add constraint collections_status_check
  check (status in ('pending', 'paid', 'review', 'failed'));
create index if not exists collections_phone_idx on public.collections (phone, created_at desc) where phone is not null;
