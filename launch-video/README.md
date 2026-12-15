# Shwari launch ad (54 s, 1920x1080, 60 fps, voiced)

**Play:** `shwari-launch.mp4`

- Story: PAS (problem → agitate → solve → CTA), from the growthquest `copywriting` skill. Hook: "Nine at night. Your phone still hasn't stopped."
- Motion and pipeline: the EgiStr `motion-reel` kit. One accent point travels through every scene, the visuals are keyed to the voice's word times, captions appear word by word, and cuts land on a 120 BPM grid.
- Voice: ElevenLabs "George" (voice id `JBFqnCBsd6RMkjVDRZzb`, Multilingual v2), generated on your ElevenLabs account through Composio. The clips are in `reel/vo11/line_N.mp3`. `reel/eleven_import.py` converts them and gets the word times with faster-whisper; then `vo.py` mixes them. To change a line, regenerate that clip with the same voice and seed 7, save it as `vo11/line_N.mp3`, then run `eleven_import.py` and `vo.py`.
- Scenes were checked against the live app (ai.tryavora.space) on 14 Dec 2026: all five channels, an AI reply in Swahili, the booking page builder with its five booking styles, and a published Instagram post. The booking page is drawn in code because the live page's photos show a real person.
- Music is synthesised from the cue sheet (`reel/music.py`), so it is royalty-free.
- Claims follow `.claude/skills/shwari-marketing`. Product shots are the masked captures from `public/landing`.
- `v1/` is the earlier silent 36 s cut.

## Edit and re-render (run from `reel/`)

| Change | Command |
|---|---|
| Script / timing | edit `timing.js` (narration), regenerate the changed clips, then `.venv/Scripts/python.exe eleven_import.py` and `.venv/Scripts/python.exe vo.py` |
| Don't | run `reel.py voice` or `reel.py all`: they re-voice with the old edge-tts voice and overwrite `vo/words.json` |
| Music cues | `.venv/Scripts/python.exe reel.py music`, then `reel.py mix` |
| Site on end card | `URL_LINE` at the top of `reel.html` (now ai.tryavora.space) |
| Preview | open `reel.html` in Chrome (`?t=12` jumps there; click to play with sound) |
| Stills | `node render.mjs reel.html out/stills --stills 2,12,30` then `.venv/Scripts/python.exe sheet.py out/stills out/sheet.png` |
| Final | `node render.mjs reel.html ../shwari-launch.mp4 --fps 60 --workers 6 --audio audio/mix.wav` |

Setup once (already done here): `npm install`, `python -m venv .venv`, `.venv/Scripts/python.exe -m pip install edge-tts imageio-ffmpeg numpy scipy pillow faster-whisper`, `.venv/Scripts/python.exe fonts.py`.
