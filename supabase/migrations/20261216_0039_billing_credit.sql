-- ============================================================================
-- 0039  Prepaid credit: what a business has paid Shwari and what it has used
-- ============================================================================
-- Money a business pays the platform, through the platform's own Paystack
-- account. Nothing here is a customer's payment to a business.
-- ============================================================================

create table if not exists public.billing_topups (
  reference   text          primary key,
  tenant_id   uuid          not null references public.tenants(id) on delete cascade,
  amount      numeric(14,2) not null check (amount > 0),
  currency    char(3)       not null,
  -- 'review' means Paystack reported a different amount or currency.
  status      text          not null default 'pending' check (status in ('pending', 'paid', 'review')),
  created_by  uuid,
  created_at  timestamptz   not null default now(),
  paid_at     timestamptz
);
create index if not exists billing_topups_tenant_idx on public.billing_topups (tenant_id, created_at desc);

-- Append only. The balance is the sum; a top-up adds, a charge subtracts.
create table if not exists public.billing_ledger (
  id          bigint        generated always as identity primary key,
  tenant_id   uuid          not null references public.tenants(id) on delete cascade,
  kind        text          not null check (kind in ('topup', 'result', 'adjustment')),
  amount      numeric(14,2) not null,
  currency    char(3)       not null,
  -- One row per thing that happened, however many times it is reported.
  reference   text          not null unique,
  note        text,
  created_at  timestamptz   not null default now()
);
create index if not exists billing_ledger_tenant_idx on public.billing_ledger (tenant_id, created_at desc);

create or replace view public.billing_balances with (security_invoker = true) as
  select tenant_id, currency, sum(amount) as balance
  from public.billing_ledger
  group by tenant_id, currency;

alter table public.billing_topups enable row level security;
alter table public.billing_ledger enable row level security;

drop policy if exists billing_topups_select on public.billing_topups;
create policy billing_topups_select on public.billing_topups
  for select to authenticated
  using (tenant_id in (select public.current_tenant_ids()));

drop policy if exists billing_ledger_select on public.billing_ledger;
create policy billing_ledger_select on public.billing_ledger
  for select to authenticated
  using (tenant_id in (select public.current_tenant_ids()));

revoke all on public.billing_topups, public.billing_ledger, public.billing_balances from anon, authenticated;
grant select on public.billing_topups, public.billing_ledger, public.billing_balances to authenticated;
grant all on public.billing_topups, public.billing_ledger to service_role;
grant select on public.billing_balances to service_role;
