alter table public.products
  add column if not exists gallery jsonb not null default '[]'::jsonb;

alter table public.services
  add column if not exists gallery jsonb not null default '[]'::jsonb;
