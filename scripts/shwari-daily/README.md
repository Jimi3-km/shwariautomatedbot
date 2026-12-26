# Shwari daily posts

One reel (18:00) and two carousels (08:00 and 13:00, Nairobi time) for every day from 25 December 2026 to 31 December 2027.
`calendar.json` lists every slot with its library name, caption and files.

- Reels: scripts in `reels_a.py` to `reels_k.py`, scenes in `sh.js`. June to December (`reels_e.py` to `reels_k.py`) use the viral opening scenes in `vh.js`: a moving first frame and an answer held back to the end. `python reel_local.py reels.py stills <key>` gives a quick layout check, `build <key>` makes the video in `out/`. Set `REEL_WORK` to a scratch folder.
- Carousels: words in `edu*.txt` (08:00) and `fun*.txt` (13:00), read in order, one per day. A line such as `#11-26` stops the run if the next carousel does not fall on that date. `python carousels.py [key]` writes 1080x1350 slides to `car/out/`.
- Checks: `pcheck.py` and `rcheck.py` check the words before rendering; `vcheck.py 07` checks format, length, loudness and frozen frames for a month; `vsheet.py "" 2027-07` joins the frame sheets.
- Uploads: `vpack.py`, `batches.py`, `pack.py` and `reel_batch.py` bundle the files and captions.

Needs Python, headless Chrome, FFmpeg and edge-tts. No Node. `gsap.min.js` is the unmodified GSAP library.

The copy follows the Shwari claims: agents never verify payments, never invent prices and never post unapproved. Made-up chats are labelled "Example", and every caption says the post was made with AI.
