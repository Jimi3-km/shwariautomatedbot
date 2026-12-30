-- ============================================================================
-- 0050  TikTok posts on the calendar
--
-- scheduled_posts may now be for TikTok, and holds what the owner chose for
-- that post (who can view it, comments, duet, stitch, commercial disclosure).
-- TikTok allows no defaults for these, so the column is empty until chosen.
--
-- Additive and idempotent.
-- ============================================================================

alter table public.scheduled_posts
  add column if not exists tiktok_choices jsonb;

alter table public.scheduled_posts
  drop constraint if exists scheduled_posts_platform_check;
alter table public.scheduled_posts
  add constraint scheduled_posts_platform_check
  check (platform in ('instagram', 'facebook', 'tiktok'));
