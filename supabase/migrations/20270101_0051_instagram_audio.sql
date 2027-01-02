-- 0051: a song from Instagram's library, chosen for a reel.
--
--   {"audio_id": "...", "title": "...", "artist": "..."}
--
-- Only Meta's id and the names shown to the owner; the song itself is never
-- stored. A post takes a copy when it is put on the calendar.
--
-- Additive and idempotent. Until it is applied, choosing a song says it is not
-- set up and everything else works as before.

alter table public.content_items
  add column if not exists ig_audio jsonb;

alter table public.scheduled_posts
  add column if not exists ig_audio jsonb;
