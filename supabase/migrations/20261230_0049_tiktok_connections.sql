-- ============================================================================
-- 0049  TikTok connections
--
-- A business connects its own TikTok account so Shwari can post to it.
--
-- Additive and idempotent. The application tolerates this migration not being
-- applied: TikTok cannot be connected and nothing else changes.
-- ============================================================================

-- One TikTok account per business. Reached only through the API (service role):
-- there is no policy, so no browser key can read a row.
create table if not exists public.tiktok_connections (
  tenant_id               uuid        primary key references public.tenants(id) on delete cascade,
  open_id                 text        not null,
  nickname                text,
  -- AES-256-GCM envelopes. TikTok replaces the refresh token on each use.
  access_token_encrypted  text        not null,
  refresh_token_encrypted text        not null,
  access_expires_at       timestamptz not null,
  refresh_expires_at      timestamptz not null,
  scopes                  text[]      not null default '{}',
  connected_by            uuid,
  connected_at            timestamptz not null default now(),
  updated_at              timestamptz not null default now()
);

alter table public.tiktok_connections enable row level security;
revoke all on public.tiktok_connections from anon, authenticated;
grant all on public.tiktok_connections to service_role;
