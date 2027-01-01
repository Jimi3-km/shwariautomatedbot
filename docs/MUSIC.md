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

## Instagram's own music library (not built)

Read from Meta's documentation on 1 Jan 2027:
<https://developers.facebook.com/docs/instagram-platform/content-publishing/audio-api>

Since June 2026 an Instagram Audio API can attach a library track to a **Reel**
(`audio_configuration`), and search trending audio. It is not documented for
photos, carousels or stories.

It needs Instagram connected through **Facebook Login**, with a Facebook Page,
`instagram_basic` and `instagram_content_publish`. Meta says it is not
supported with Instagram Login, which is how Shwari connects Instagram today.
The catalogue is what Meta has authorised for third-party use and may differ
from the app's.

Building it would mean: those two permissions in the Facebook Login
configuration (and Meta's app review for businesses outside the app's own
roles), publishing through `graph.facebook.com` for businesses connected that
way, a track picker, and a way for the calendar to remember the chosen track
(a migration).
