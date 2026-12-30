#!/usr/bin/env bash
# Needs the reels-edit skills installed, and "av<17" in their venv (newer PyAV breaks faster-whisper).
# Build one promo reel with the product-launch-promo skill. Usage: make.sh <slug> [voice|build|finish]
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"; SLUG="$1"; STEP="${2:-finish}"
SKILL="$HOME/.claude/skills/product-launch-promo"; RUN="$HOME/reels/$SLUG"; BIN="$HOME/.cache/reels-edit/venv/bin"
cd "$SKILL"
if [ ! -d "$RUN" ]; then python3 reel.py new "$SLUG"; python3 "$HERE/brand.py" "$RUN"; fi
cp "$HERE/$SLUG"/{script,title,caption}.txt "$RUN/"
mkdir -p "$RUN/assets/logos"; cp "$HERE/shwari.svg" "$RUN/assets/logos/"
find "$RUN/src/scenes" -name '0[1-9]_*.js' -delete; cp "$HERE/$SLUG"/scenes/*.js "$RUN/src/scenes/"
python3 reel.py icon $(cat "$HERE/$SLUG/icons.txt") --run "$SLUG" >/dev/null
if [ ! -f "$RUN/assets/audio/vo.wav" ] || [ "$STEP" = voice ]; then
  for i in 1 2 3 4; do "$BIN/edge-tts" --voice "${VOICE:-en-US-AndrewMultilingualNeural}" --rate=+4% -f "$RUN/script.txt" --write-media "$RUN/work/vo.mp3" && break; sleep 3; done
  python3 reel.py voice work/vo.mp3 --run "$SLUG"
fi
python3 reel.py build --run "$SLUG"
if [ "$STEP" = finish ]; then
  # The same steps as `reel.py finish`, but at the 30 fps that gets posted (half the render time of 60).
  python3 reel.py music --run "$SLUG"; python3 reel.py sfx --run "$SLUG"
  python3 reel.py render --fps 30 --run "$SLUG"
  python3 reel.py review --run "$SLUG"; python3 reel.py deliver --local --run "$SLUG"
  # Shwari's upload limit is about 4.5 MB on Vercel, so make a smaller two-pass copy for the library.
  SRC="$RUN/final/$SLUG.mp4"; D=$(ffprobe -v error -show_entries format=duration -of csv=p=0 "$SRC")
  VB=$(python3 -c "print(int(4.0*8*1024*1024/$D/1000-128))")
  for p in 1 2; do
    O="$RUN/final/$SLUG-shwari.mp4"; [ $p = 1 ] && O=/dev/null
    A="-c:a aac -b:a 128k"; [ $p = 1 ] && A="-an -f null"
    ffmpeg -v error -y -i "$SRC" -r 30 -c:v libx264 -preset veryslow -b:v "${VB}k" -pass $p -passlogfile "/tmp/$SLUG" -pix_fmt yuv420p -movflags +faststart $A "$O"
  done
  ls -la "$RUN/final"
fi
