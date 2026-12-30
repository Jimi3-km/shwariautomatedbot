# Daily reel

One new reel a day for Shwari's own Instagram and Facebook, written by hand in
code (`handmade/`), voiced with edge-tts, animated with HyperFrames, finished with FFmpeg, and run by GitHub
Actions (`.github/workflows/daily-reel.yml`), so it works
with every computer switched off.

Each day at 06:30 Nairobi:

1. It takes the script in `handmade/` named for that date
   (`YYYY-MM-DD-topic.json`), else the first undated or later-dated one that
   Shwari has not posted yet. Scripts dated before the run date count as used.
   No AI key is needed. Gemini writing is still available with `--gemini`.
2. It checks the script against local rules (banned words, numbers, "an agent
   confirms a payment"). If it breaks one, the run fails and nothing is sent.
3. Every script was written by hand from the claims in `facts.md`.
4. The approved edge-tts voice (`en-US-AvaMultilingualNeural`, +4%) reads
   each scene. Gemini TTS is used only if a `GEMINI_API_KEY` is set.
5. `compose.py` writes the reel as a HyperFrames composition (HTML and a GSAP
   timeline, 1080x1920 at 30 fps, the look of the 19 Dec reels, with the
   "AI-generated visuals and voice" label) and HyperFrames renders it in
   headless Chrome. FFmpeg adds the voice at -14 LUFS and keeps it under 4 MB.
   If HyperFrames fails, `render.py` draws a plainer version with Pillow, so a
   day is never missed.
6. It sends the reel to Shwari (`POST /api/internal/daily-reel`). Shwari adds it
   to the Library and puts it on tomorrow's 18:00 slot on every connected
   platform. If that slot holds an older reel, the older one is taken off; a
   photo keeps its slot and the reel goes to the next free time instead
   (13:00, 15:00 or 20:00).

By default the reel is approved at once and posts by itself. To check each
one first, set the repository variable `DAILY_REEL_APPROVAL` to `owner`; the
reel then waits on the Marketing calendar as Needs approval. Each run keeps the
video, script and composition as a downloadable artifact for 14 days.

To add reels, put more scripts under `handmade/` (same shape as the others).
A pushed script is rendered, not sent, so you can download and watch it first.
When every script has been posted, the run fails with a message saying so.

## One-time setup

Do these from a clean device (this PC had credential-stealing malware).

1. **Optional Gemini key** (only for `--gemini` or Gemini TTS).
2. **Shared secret.** Make a random string of at least 32 characters, for
   example with a password manager.
3. **Vercel** (project settings, Environment Variables, Production):
   - `DAILY_REEL_SECRET`: the shared secret
   - `DAILY_REEL_TENANT`: `shwari` (the booking page name in
     ai.tryavora.space/b/shwari; the workspace id also works)

   Then redeploy.
4. **GitHub** (repo Settings, Secrets and variables, Actions):
   - Secret: `DAILY_REEL_SECRET` (and `GEMINI_API_KEY` only if you want Gemini)
   - Optional variables: `DAILY_REEL_APPROVAL` (`auto` or `owner`),
     `SHWARI_URL` (default `https://ai.tryavora.space`),
     `GEMINI_TEXT_MODEL`, `GEMINI_TTS_MODEL`, `GEMINI_VOICE`
5. **Test it.** Actions tab, "Daily reel", Run workflow, untick "Send it to
   Shwari", and download the artifact. Then run it again with the box ticked.

GitHub only runs scheduled workflows from the default branch, and pauses them
after 60 days with no activity in the repository. If that happens, GitHub
emails you and one click turns it back on.

## Run it here

```
pip install -r requirements.txt
npm install -g hyperframes gsap            # needs Node 22.19+, FFmpeg and Chrome
export GSAP_JS="$(npm root -g)/gsap/dist/gsap.min.js"
python make_reel.py --sample --no-upload   # no Gemini, no upload
python make_reel.py --script handmade/2026-12-24-price-questions.json --no-upload
```
