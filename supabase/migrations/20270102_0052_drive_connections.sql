-- ============================================================================
-- 0052  Google Drive connections
--
-- A business connects its own Google Drive. Photos and videos it adds to the
-- library are kept there, not in Shwari's storage.
--
-- Additive and idempotent. The application tolerates this migration not being
-- applied: Drive cannot be connected and uploads stay where they were.
-- ============================================================================

-- One Drive per business. Reached only through the API (service role):
-- there is no policy, so no browser key can read a row.
create table if not exists public.drive_connections (
  tenant_id               uuid        primary key references public.tenants(id) on delete cascade,
  google_email            text,
  -- AES-256-GCM envelope.
  refresh_token_encrypted text,
  -- "Shwari posts", and "Posted" inside it.
  folder_id               text,
  posted_folder_id        text,
  status                  text        not null default 'active'
    check (status in ('active', 'broken', 'disconnected')),
  connected_by            uuid,
  connected_at            timestamptz not null default now(),
  updated_at              timestamptz not null default now()
);

alter table public.drive_connections enable row level security;
revoke all on public.drive_connections from anon, authenticated;
grant all on public.drive_connections to service_role;
