-- ============================================================================
-- 0041  Where a business's online payments are paid out (Paystack sub-account)
-- ============================================================================

create table if not exists public.payout_accounts (
  tenant_id       uuid        primary key references public.tenants(id) on delete cascade,
  subaccount_code text        not null,
  business_name   text        not null,
  bank_code       text        not null,
  bank_name       text        not null,
  last4           text        not null,
  connected_by    uuid,
  created_at      timestamptz not null default now()
);

-- The server only: this decides where money goes.
alter table public.payout_accounts enable row level security;
revoke all on public.payout_accounts from anon, authenticated;
grant all on public.payout_accounts to service_role;
