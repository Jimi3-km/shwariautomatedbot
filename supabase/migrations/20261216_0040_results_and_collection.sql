-- ============================================================================
-- 0040  Charging per result, and businesses collecting their own payments
-- ============================================================================

-- A business is charged only after its owner accepts the pricing.
create table if not exists public.billing_accounts (
  tenant_id   uuid        primary key references public.tenants(id) on delete cascade,
  accepted_by uuid,
  started_at  timestamptz not null default now()
);

-- One row per booking or order Shwari took.
create table if not exists public.billing_results (
  id          bigint        generated always as identity primary key,
  tenant_id   uuid          not null references public.tenants(id) on delete cascade,
  kind        text          not null check (kind in ('booking', 'order')),
  record_id   text          not null,
  source      text          not null check (source in ('agent', 'website')),
  status      text          not null default 'pending' check (status in ('pending', 'charged', 'free', 'void')),
  reason      text,
  customer    text,
  item        text,
  day         date,
  fee         numeric(14,2),
  created_at  timestamptz   not null default now(),
  settled_at  timestamptz,
  unique (kind, record_id)
);
create index if not exists billing_results_pending_idx on public.billing_results (created_at) where status = 'pending';
create index if not exists billing_results_tenant_idx on public.billing_results (tenant_id, created_at desc);

-- A business's own Paystack key, encrypted. Read by the server only.
create table if not exists public.payment_accounts (
  tenant_id     uuid        primary key references public.tenants(id) on delete cascade,
  secret_cipher text        not null,
  last4         text        not null,
  live          boolean     not null,
  connected_by  uuid,
  created_at    timestamptz not null default now()
);

-- One row per checkout a customer opened to pay a business.
create table if not exists public.collections (
  reference  text          primary key,
  tenant_id  uuid          not null references public.tenants(id) on delete cascade,
  kind       text          not null check (kind in ('order', 'invoice', 'booking')),
  record_id  text          not null,
  amount     numeric(14,2) not null check (amount > 0),
  currency   char(3)       not null,
  status     text          not null default 'pending' check (status in ('pending', 'paid', 'review')),
  created_at timestamptz   not null default now(),
  paid_at    timestamptz
);
create index if not exists collections_record_idx on public.collections (tenant_id, kind, record_id);
create index if not exists collections_pending_idx on public.collections (created_at) where status = 'pending';

alter table public.billing_accounts enable row level security;
alter table public.billing_results  enable row level security;
alter table public.payment_accounts enable row level security;
alter table public.collections      enable row level security;

drop policy if exists billing_accounts_select on public.billing_accounts;
create policy billing_accounts_select on public.billing_accounts
  for select to authenticated using (tenant_id in (select public.current_tenant_ids()));
drop policy if exists billing_results_select on public.billing_results;
create policy billing_results_select on public.billing_results
  for select to authenticated using (tenant_id in (select public.current_tenant_ids()));
drop policy if exists collections_select on public.collections;
create policy collections_select on public.collections
  for select to authenticated using (tenant_id in (select public.current_tenant_ids()));

revoke all on public.billing_accounts, public.billing_results, public.payment_accounts, public.collections from anon, authenticated;
grant select on public.billing_accounts, public.billing_results, public.collections to authenticated;
grant all on public.billing_accounts, public.billing_results, public.payment_accounts, public.collections to service_role;

-- A payment may also be confirmed by the payment provider. Only the server can
-- record that: a signed-in user still attests only as themselves.
alter table public.payments add column if not exists provider_reference text;
create unique index if not exists payments_provider_reference_idx
  on public.payments (tenant_id, provider_reference) where provider_reference is not null;

create or replace function public.enforce_payment_verification()
returns trigger
language plpgsql
security definer
set search_path = public, pg_catalog
as $$
declare
  v_is_end_user boolean := coalesce(auth.role(), '') = 'authenticated';
  v_becoming_verified boolean;
begin
  -- A verified payment is a statement that this amount was received. Changing
  -- the figure afterwards would silently rewrite that statement, so it has to
  -- be un-verified first (which clears the attestation below).
  if tg_op = 'UPDATE' and old.verification_status = 'verified' and new.verification_status = 'verified' then
    if new.amount is distinct from old.amount or new.currency is distinct from old.currency then
      raise exception 'The amount of a verified payment cannot be changed; reject or un-verify it first'
        using errcode = 'check_violation';
    end if;
  end if;

  if new.verification_status = 'verified' then
    -- Confirmed by the payment provider: the server only, with its reference.
    if new.verified_by is null and new.provider_reference is not null and not v_is_end_user then
      if new.verified_at is null then
        new.verified_at := now();
      end if;
      return new;
    end if;

    if new.verified_by is null then
      raise exception
        'payments.verification_status may only be set to verified together with verified_by (a staff user id)'
        using errcode = 'check_violation';
    end if;

    if tg_op = 'INSERT' then
      v_becoming_verified := true;
    else
      v_becoming_verified :=
        old.verification_status is distinct from 'verified'
        or new.verified_by is distinct from old.verified_by;
    end if;

    -- An end user can only attest for themselves, never in a colleague's name.
    if v_is_end_user and v_becoming_verified and new.verified_by is distinct from auth.uid() then
      raise exception 'payments.verified_by must be the user performing the verification'
        using errcode = 'insufficient_privilege';
    end if;

    if not exists (
      select 1 from public.tenant_users tu
      where tu.user_id = new.verified_by
        and tu.tenant_id = new.tenant_id
        and tu.role in ('owner','admin','member')
    ) then
      raise exception
        'payments.verified_by (%) is not a staff member of tenant %', new.verified_by, new.tenant_id
        using errcode = 'check_violation';
    end if;

    if new.verified_at is null then
      new.verified_at := now();
    end if;
  else
    -- Leaving the verified state clears the attestation.
    new.verified_by := null;
    new.verified_at := null;
  end if;

  return new;
end;
$$;
