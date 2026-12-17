-- Public comments on the business's posts, and what Marketing answers.
create table if not exists public.post_comments (
  id           uuid        primary key default gen_random_uuid(),
  tenant_id    uuid        not null references public.tenants(id) on delete cascade,
  platform     text        not null check (platform in ('instagram', 'facebook')),
  comment_id   text        not null,
  author_name  text,
  body         text        not null,
  reply        text,
  status       text        not null default 'waiting'
                 check (status in ('waiting', 'sending', 'replied', 'ignored')),
  error        text,
  created_at   timestamptz not null default now(),
  replied_at   timestamptz,
  -- Meta redelivers; one comment is answered once.
  unique (platform, comment_id)
);

create index if not exists post_comments_tenant_idx
  on public.post_comments (tenant_id, status, created_at desc);

alter table public.post_comments enable row level security;

drop policy if exists post_comments_select on public.post_comments;
create policy post_comments_select on public.post_comments
  for select to authenticated
  using (tenant_id in (select public.current_tenant_ids()));

-- Written through the API (service role), which checks the caller.
revoke all on public.post_comments from anon, authenticated;
grant select on public.post_comments to authenticated;
grant all on public.post_comments to service_role;

-- Off by default: a public reply goes out unread only when the owner asks for that.
alter table public.tenants add column if not exists comment_auto_reply boolean not null default false;
