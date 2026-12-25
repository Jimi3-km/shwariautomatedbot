-- 0047  Carousel posts: several photos or videos in one post
--
-- media_url / media_type stay what they were: the only media of a single post,
-- and the first slide of a carousel. The slides after it are listed here, in
-- order, as [{"url": "...", "path": "...", "type": "image" | "video"}].
--
-- Additive and idempotent. Until it is applied the application posts single
-- photos and videos exactly as before and refuses to save a carousel.

alter table public.content_items
  add column if not exists extra_media jsonb not null default '[]'::jsonb;

alter table public.scheduled_posts
  add column if not exists extra_media jsonb not null default '[]'::jsonb;
