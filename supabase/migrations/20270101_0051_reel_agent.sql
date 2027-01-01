-- ============================================================================
-- 0051  Personal reel agent: chat and applications
--
-- One person's own agent, not a tenant feature, so nothing here has a tenant.
--
-- Additive and idempotent. The application tolerates this migration not being
-- applied: the agent does not reply and nothing else changes.
-- ============================================================================

-- The Instagram account the agent answers from.
create table if not exists public.reel_agent (
  ig_id                   text        primary key,
  access_token_encrypted  text        not null,
  token_expires_at        timestamptz not null,
  -- Where the online browser keeps the person's logins.
  browser_profile_id      text,
  -- What the person has said about themselves, to fill in forms.
  about_encrypted         text,
  updated_at              timestamptz not null default now()
);

create table if not exists public.reel_applications (
  id               uuid        primary key default gen_random_uuid(),
  -- The reel or message it came from, so a repeat adds nothing.
  source_key       text        not null unique,
  title            text        not null,
  url              text        not null,
  status           text        not null default 'waiting' check (status in (
                     'waiting', 'offered', 'intro', 'running', 'asking', 'person',
                     'confirm', 'submitting', 'submitted', 'stopped', 'failed')),
  session_id       text,
  run_id           text,
  runs             integer     not null default 0,
  -- Questions, answers to approve and notes, as an encrypted JSON object.
  detail_encrypted text,
  -- When the person was last told where this stands. A yes sent before this
  -- does not count, because they had not seen what they were agreeing to.
  told_at          timestamptz,
  -- Goes up on every change, so two overlapping runs cannot both act.
  version          integer     not null default 0,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);

-- One application at a time, so an answer can only mean that one.
create unique index if not exists reel_applications_one_active
  on public.reel_applications ((true))
  where status in ('offered', 'intro', 'running', 'asking', 'person', 'confirm', 'submitting');

-- Passwords the agent made for accounts it created.
create table if not exists public.reel_site_logins (
  host               text        primary key,
  password_encrypted text        not null,
  created_at         timestamptz not null default now()
);

-- Meta repeats deliveries; each message is acted on once.
create table if not exists public.reel_messages_seen (
  mid     text        primary key,
  seen_at timestamptz not null default now()
);

-- Reached only through the API (service role): there is no policy, so no
-- browser key can read a row.
alter table public.reel_agent          enable row level security;
alter table public.reel_applications   enable row level security;
alter table public.reel_site_logins    enable row level security;
alter table public.reel_messages_seen  enable row level security;
revoke all on public.reel_agent, public.reel_applications, public.reel_site_logins, public.reel_messages_seen
  from anon, authenticated;
grant all on public.reel_agent, public.reel_applications, public.reel_site_logins, public.reel_messages_seen
  to service_role;
