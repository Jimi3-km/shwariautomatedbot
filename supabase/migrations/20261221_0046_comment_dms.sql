-- Private messages to people who comment with a keyword or an enquiry.
-- Off until the owner turns it on.
alter table public.tenants add column if not exists comment_dm boolean not null default false;
alter table public.tenants add column if not exists comment_keywords text[] not null default '{}';

alter table public.post_comments add column if not exists dm_status text
  check (dm_status in ('sending', 'sent', 'failed', 'skipped'));
alter table public.post_comments add column if not exists dm_text text;
alter table public.post_comments add column if not exists dm_error text;
alter table public.post_comments add column if not exists dm_at timestamptz;
