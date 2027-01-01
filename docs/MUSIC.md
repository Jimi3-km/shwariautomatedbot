# Posts with music

## What Shwari does

In Marketing, Library, **Add music** makes a copy of a photo, video or carousel
with one of the business's own tracks inside the file. A photo becomes a video
of 5 to 60 seconds (15 by default) and is posted as a reel; a video keeps its
picture and length and gets the track, with its own sound underneath if asked.
The copy is a draft and is approved like any other item.

- Tracks are the business's own uploads (MP3, M4A, WAV, up to 15 MB). The
  person uploading confirms the right to use them; that is written to
  `audit_events` (`music.rights_confirmed`). Shwari ships and fetches none.
- Tracks live in `post-media/<tenant>/music/`. There is no migration.
- The file is made on the server with `ffmpeg-static`
  (`src/server/services/reelRender.ts`).
- A carousel stays swipeable: every slide becomes a video with the track, so
  the song starts again on each swipe (Instagram's API cannot lay one song over
  a carousel). That copy is for Instagram only: a Page cannot take videos in a
  carousel. Slides are made three at a time, within 40 seconds in all.
- TikTok is not offered any copy.

## Songs from Instagram's library (reels only)

**Instagram song** on a single video searches Instagram's library, and the reel
is published with that song. Meta's Audio API offers this through Facebook
Login only, so it uses the Facebook Page connection. It needs:

- the Instagram account linked to that Page (the same one Shwari posts to);
- `instagram_basic` and `instagram_content_publish` added to the Facebook Login
  configuration in the Meta dashboard, then the Page reconnected. Businesses
  other than the app's own testers are expected to need App Review for these;
- migration 0051.

If the song cannot be attached, the post fails rather than going out without
it. A Facebook Page post of the same item goes without the song. Carousels and
photos are not offered library songs. Not tried against Meta yet: in particular
whether song search accepts the Page token (Meta's page says a user token).

Source: <https://developers.facebook.com/docs/instagram-platform/content-publishing/audio-api> (read 1 Jan 2027).
