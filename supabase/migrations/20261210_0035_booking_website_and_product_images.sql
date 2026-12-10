-- Add booking website configuration to tenants and image_url to products.

alter table public.tenants
  add column if not exists booking_slug text,
  add column if not exists booking_site jsonb not null default '{}'::jsonb;

create unique index if not exists tenants_booking_slug_uidx
  on public.tenants (lower(booking_slug))
  where booking_slug is not null;

alter table public.products
  add column if not exists image_url text;
