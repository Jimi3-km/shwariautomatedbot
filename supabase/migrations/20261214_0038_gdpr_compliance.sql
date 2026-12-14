-- GDPR Compliance tables: DSAR log (30-day timer), consent records, Art. 30 RoPA register.

create table if not exists public.dsar_requests (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  requester_email text not null,
  request_type text not null check (request_type in ('export', 'delete', 'rectify', 'ccpa_opt_out')),
  status text not null default 'open' check (status in ('open', 'in_progress', 'completed', 'rejected')),
  due_at timestamptz not null default (now() + interval '30 days'),
  notes text,
  created_at timestamptz not null default now(),
  completed_at timestamptz
);

create table if not exists public.consent_records (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid references public.tenants(id) on delete set null,
  subject_id text not null,
  policy_version text not null,
  analytics_granted boolean not null default false,
  marketing_granted boolean not null default false,
  ccpa_opt_out boolean not null default false,
  recorded_at timestamptz not null default now()
);

create table if not exists public.ropa_records (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  activity_name text not null,
  purpose text not null,
  data_categories text not null,
  legal_basis text not null,
  retention_period text not null,
  recipients text not null,
  created_at timestamptz not null default now()
);

alter table public.dsar_requests enable row level security;
alter table public.consent_records enable row level security;
alter table public.ropa_records enable row level security;

drop policy if exists dsar_tenant_isolation on public.dsar_requests;
create policy dsar_tenant_isolation on public.dsar_requests
  using (tenant_id in (select tenant_id from public.tenant_users where user_id = auth.uid()));

drop policy if exists ropa_tenant_isolation on public.ropa_records;
create policy ropa_tenant_isolation on public.ropa_records
  using (tenant_id in (select tenant_id from public.tenant_users where user_id = auth.uid()));
