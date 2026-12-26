"""Make one new Shwari reel and hand it to Shwari as a proposal.

    python make_reel.py                 # tomorrow (Nairobi), write, voice, render, upload
    python make_reel.py --no-upload     # everything but the upload
    python make_reel.py --sample        # no Gemini: render the built-in sample script

Environment:
    GEMINI_API_KEY        Google AI Studio key (not needed with --sample)
    SHWARI_URL            e.g. https://ai.tryavora.space
    DAILY_REEL_SECRET     same value as on the Vercel project
    GEMINI_TEXT_MODEL     default gemini-3.5-flash-lite
    GEMINI_TTS_MODEL      default gemini-3.8-flash-tts
    GEMINI_VOICE          default Sulafat

Gemini writes the script; a second Gemini pass checks it against facts.md;
local rules check it again. Gemini TTS voices each scene (edge-tts with the
approved voice if Gemini TTS fails). Nothing is posted: Shwari puts the reel
on the calendar as "Needs approval".
"""
import argparse
import base64
import datetime as dt
import io
import json
import os
import random
import re
import subprocess
import sys
import time
import wave


import requests

import compose
import render

HERE = os.path.dirname(os.path.abspath(__file__))
API = "https://generativelanguage.googleapis.com/v1beta"
TZ = dt.timezone(dt.timedelta(hours=3), "Africa/Nairobi")  # no daylight saving
LEAD, TARGET_LUFS, MAX_BYTES = 0.3, -14.0, int(3.7 * 1024 * 1024)
HASHTAGS = "#ShwariAgents #SmallBusiness #AIagents"
CTAS = [
    ("Comment SAMPLE", "Comment SAMPLE for a free 15-second sample ad."),
    ("Book a free setup call", "Book a free 20-minute setup call: ai.tryavora.space/b/shwari"),
]

BANNED = [
    "revolutionary", "seamless", "supercharge", "effortless", "10x", "game-changer", "game changer", "unlock",
    "fully automated", "never miss", "ai-powered", "24/7", "24 7", "testimonial", "android", "ios app",
    "app store", "play store", "guarantee", "replaces your staff", "replace your staff", "no person",
]
# Agent + payment confirmation in one sentence is the claim we must never make.
PAYMENT_CLAIM = re.compile(r"\b(agent|agents|shwari|ai)\b[^.]{0,40}\b(verif|confirm|mark)\w*[^.]{0,30}\bpa(id|yment)", re.I)
NEGATION = re.compile(r"\b(never|not|no|doesn't|don't|cannot|can't)\b", re.I)
ALLOWED_NUMBERS = {"15", "20", "15-second", "20-minute"}

SAMPLE = {
    "about": "the same price question, answered from your catalogue",
    "caption": "Answering the same price question all day? Your Shwari agents answer from your catalogue, "
               "and you step in whenever you want.",
    "scenes": [
        {"say": "How much is the braids package? You have answered that all day.",
         "caption": "The same question, again", "mode": "chat",
         "bubbles": [{"who": "customer", "text": "How much is the braids package?"}]},
        {"say": "Your Shwari agent answers from your own catalogue.", "caption": "Answered from your catalogue",
         "mode": "chat", "bubbles": [{"who": "customer", "text": "How much is the braids package?"},
                                     {"who": "agent", "text": "Here is the price from the catalogue. Want to book?"}]},
        {"say": "If it is not in your catalogue, the agent does not make it up.",
         "caption": "No made-up prices", "mode": "badge", "label": "Only what is in your catalogue"},
        {"say": "And you can take over any chat.", "caption": "You can take over any chat", "mode": "points",
         "points": ["One inbox for every chat", "Take over when you want", "You verify every payment"]},
    ],
}

SCRIPT_SCHEMA = {
    "type": "object",
    "properties": {
        "about": {"type": "string", "description": "8 to 14 words: the one idea of this reel"},
        "caption": {"type": "string", "description": "Instagram caption body, 1 to 3 short sentences, no hashtags"},
        "scenes": {
            "type": "array", "minItems": 4, "maxItems": 6,
            "items": {
                "type": "object",
                "properties": {
                    "say": {"type": "string", "description": "voiceover, at most 18 words"},
                    "caption": {"type": "string", "description": "on-screen words, at most 8 words"},
                    "mode": {"type": "string", "enum": ["chat", "points", "badge"]},
                    "bubbles": {"type": "array", "items": {"type": "object", "properties": {
                        "who": {"type": "string", "enum": ["customer", "agent", "owner"]},
                        "text": {"type": "string"}}, "required": ["who", "text"]}},
                    "points": {"type": "array", "items": {"type": "string"}},
                    "label": {"type": "string"},
                },
                "required": ["say", "caption", "mode"],
            },
        },
    },
    "required": ["about", "caption", "scenes"],
}

REVIEW_SCHEMA = {
    "type": "object",
    "properties": {"ok": {"type": "boolean"}, "problems": {"type": "array", "items": {"type": "string"}}},
    "required": ["ok", "problems"],
}


def log(*a):
    print(*a, flush=True)


# --- Gemini ------------------------------------------------------------------

def _post(url, body, extra=None):
    headers = {"x-goog-api-key": os.environ["GEMINI_API_KEY"], "Content-Type": "application/json"}
    headers.update(extra or {})
    for attempt in range(4):
        r = requests.post(url, headers=headers, json=body, timeout=180)
        if r.status_code in (429, 500, 502, 503, 504) and attempt < 3:
            time.sleep(10 * (attempt + 1))
            continue
        return r
    return r


def _find(obj, want):
    """Every value under key `want`, depth first, from any JSON shape."""
    if isinstance(obj, dict):
        for k, v in obj.items():
            if k == want and isinstance(v, str):
                yield v
            else:
                yield from _find(v, want)
    elif isinstance(obj, list):
        for v in obj:
            yield from _find(v, want)


def gemini_json(prompt, schema):
    """JSON from the Interactions API; the older generateContent shape as a fallback."""
    model = os.environ.get("GEMINI_TEXT_MODEL", "gemini-3.5-flash-lite")
    r = _post(f"{API}/interactions", {
        "model": model, "input": prompt,
        "response_format": {"type": "text", "mime_type": "application/json", "schema": schema},
    }, {"Api-Revision": "2026-05-20"})
    if r.ok:
        data = r.json()
        texts = [data["output_text"]] if isinstance(data.get("output_text"), str) else list(_find(data, "text"))
    else:
        log("interactions text call failed:", r.status_code, r.text[:300])
        r = _post(f"{API}/models/{model}:generateContent", {
            "contents": [{"role": "user", "parts": [{"text": prompt}]}],
            "generationConfig": {"responseMimeType": "application/json", "responseSchema": _upper(schema)},
        })
        r.raise_for_status()
        texts = list(_find(r.json(), "text"))
    for t in reversed(texts):
        try:
            return json.loads(t)
        except ValueError:
            continue
    raise RuntimeError("Gemini returned no JSON")


def _upper(schema):
    """generateContent wants OpenAPI-style upper-case type names."""
    out = {}
    for k, v in schema.items():
        if k == "type":
            out[k] = v.upper()
        elif k == "properties":
            out[k] = {p: _upper(s) for p, s in v.items()}
        elif k == "items":
            out[k] = _upper(v)
        elif k in ("minItems", "maxItems", "additionalProperties"):
            continue
        else:
            out[k] = v
    return out


def _as_wav(raw):
    if raw[:4] == b"RIFF":
        return raw
    buf = io.BytesIO()
    with wave.open(buf, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(24000)
        w.writeframes(raw)
    return buf.getvalue()


def gemini_tts(text, path):
    model = os.environ.get("GEMINI_TTS_MODEL", "gemini-3.8-flash-tts")
    voice = os.environ.get("GEMINI_VOICE", "Sulafat")
    style = "Warm, calm and natural, like a friendly shop owner explaining something. Not salesy."
    r = _post(f"{API}/interactions", {
        "model": model,
        "input": [{"type": "user_input", "content": [{"type": "text", "text": text,
                                                       "annotations": [{"type": "speech_metadata", "style": style}]}]}],
        "response_format": {"type": "audio"},
        "generation_config": {"speech_config": [{"voice": voice}]},
    })
    if not r.ok:
        log("interactions TTS call failed:", r.status_code, r.text[:300])
        r = _post(f"{API}/models/{model}:generateContent", {
            "contents": [{"parts": [{"text": f"Say in a warm, calm, natural voice: {text}"}]}],
            "generationConfig": {"responseModalities": ["AUDIO"], "speechConfig": {
                "voiceConfig": {"prebuiltVoiceConfig": {"voiceName": voice}}}},
        })
        r.raise_for_status()
    datas = [d for d in _find(r.json(), "data") if len(d) > 1000]
    if not datas:
        raise RuntimeError("Gemini TTS returned no audio")
    with open(path, "wb") as f:
        f.write(_as_wav(base64.b64decode(datas[-1])))


def edge_tts(text, path):
    """The voice approved on 19 Dec 2026, if Gemini TTS is down."""
    mp3 = path[:-4] + ".mp3"
    for attempt in range(4):
        r = subprocess.run([sys.executable, "-m", "edge_tts", "--voice", "en-US-AvaMultilingualNeural", "--rate=+4%",
                            "--text", text, "--write-media", mp3], capture_output=True, text=True)
        if r.returncode == 0:
            break
        time.sleep(5 * (attempt + 1))
    else:
        raise RuntimeError("edge-tts failed: " + r.stderr[-300:])
    ff("-i", mp3, "-ar", "24000", "-ac", "1", path)


# --- writing and checking ----------------------------------------------------

def facts():
    with open(os.path.join(HERE, "facts.md"), encoding="utf-8") as f:
        return f.read()


def history(base, secret):
    if not base or not secret:
        return []
    r = requests.get(f"{base}/api/internal/daily-reel/history", headers={"x-daily-reel-secret": secret}, timeout=30)
    r.raise_for_status()
    return r.json().get("reels", [])


def write_prompt(past, cta_label, problems):
    done = "\n".join(f"- {p['about']}" for p in past[:40]) or "- (none yet)"
    fix = ("\n\nYour last draft was rejected for these reasons. Fix every one:\n- " + "\n- ".join(problems)) if problems else ""
    return f"""You write one 15 to 25 second vertical reel for Shwari's own Instagram and Facebook.

{facts()}

Rules:
- Pick ONE idea that is clearly different from every reel already made (list below). Rotate across owner problems,
  agents, inbox, payments, invoices and receipts, alerts, team roles, marketing calendar, setting up by talking to Shwari.
- Use ONLY claims from "True today". If unsure, leave it out.
- 4 to 6 scenes. Scene "say" is the voiceover (max 18 words, spoken English, UK spelling, no symbols).
  Scene "caption" is the on-screen text (max 8 words). Modes:
  chat = a short chat on a phone; fill "bubbles" (1 to 3, who is customer, agent or owner, max 14 words each).
  points = up to 3 short lines in "points" (max 6 words each). badge = a green tick with a short "label".
- Example business details in chats must be generic (a salon, a bakery). No prices, names or figures.
- The last scene sets up this call to action, which is added after it: "{cta_label}". Do not repeat it.
- "caption" is the post text: 1 to 3 short sentences, no hashtags, no call to action.
- No exclamation marks, no em dashes, no emojis.

Reels already made (do not repeat these ideas):
{done}{fix}"""


def review_prompt(script):
    return f"""You check a short social video script for a small-business software product before it is published.

{facts()}

Script (JSON):
{json.dumps(script, ensure_ascii=False, indent=1)}

List every problem: a claim not in "True today", anything under "Never say", invented numbers, prices, names,
banned words, exclamation marks, a voiceover line over 18 words, or wording a small business owner would find
confusing. ok is true only if there are no problems."""


def local_problems(s):
    out = []
    texts = [s["about"], s["caption"]]
    for sc in s["scenes"]:
        texts += [sc.get("say", ""), sc.get("caption", ""), sc.get("label", "")]
        texts += [b.get("text", "") for b in sc.get("bubbles") or []]
        texts += list(sc.get("points") or [])
        if len(sc.get("say", "").split()) > 20:
            out.append(f"Voiceover too long: {sc['say']}")
        if sc.get("mode") == "chat" and not sc.get("bubbles"):
            out.append("A chat scene has no bubbles.")
        if sc.get("mode") == "points" and not sc.get("points"):
            out.append("A points scene has no points.")
    for t in texts:
        low = t.lower()
        out += [f'Banned wording "{w}" in: {t}' for w in BANNED if w in low]
        if "!" in t or "\u2014" in t:
            out.append(f"Exclamation mark or em dash in: {t}")
        for n in re.findall(r"\d[\d,.:%/-]*\w*", t):
            if n.lower() not in ALLOWED_NUMBERS:
                out.append(f'Number "{n}" in: {t}')
        for sentence in re.split(r"[.?]", t):
            if PAYMENT_CLAIM.search(sentence) and not NEGATION.search(sentence):
                out.append(f"Sounds like an agent confirms a payment: {sentence.strip()}")
    if not 4 <= len(s["scenes"]) <= 6:
        out.append("There must be 4 to 6 scenes.")
    return out


def write_script(past, cta_label):
    problems = []
    for attempt in range(4):
        s = gemini_json(write_prompt(past, cta_label, problems), SCRIPT_SCHEMA)
        problems = local_problems(s)
        if not problems:
            review = gemini_json(review_prompt(s), REVIEW_SCHEMA)
            problems = [] if review.get("ok") and not review.get("problems") else list(review.get("problems") or ["not ok"])
        if not problems:
            return s
        log(f"draft {attempt + 1} rejected:", *problems, sep="\n  ")
    raise RuntimeError("No script passed the checks after 4 drafts:\n  " + "\n  ".join(problems))


# --- audio and video ---------------------------------------------------------

def ff(*a):
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", *a], check=True)


def duration(path):
    out = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", path],
                         capture_output=True, text=True, check=True).stdout
    return float(out)


def lufs(path):
    err = subprocess.run(["ffmpeg", "-hide_banner", "-nostats", "-i", path, "-vn", "-af", "ebur128=peak=true",
                          "-f", "null", "-"], capture_output=True, text=True).stderr
    err = err[err.rindex("Summary:"):]
    return float(re.search(r"I:\s+(-?[\d.]+) LUFS", err)[1])


def mix(lines, starts, total, out):
    ins = []
    for p in lines:
        ins += ["-i", p]
    flt = ";".join(f"[{i}:a]aresample=48000,adelay={round(s * 1000)}:all=1[a{i}]" for i, s in enumerate(starts))
    flt += ";" + "".join(f"[a{i}]" for i in range(len(lines)))
    flt += f"amix=inputs={len(lines)}:normalize=0,apad=whole_dur={total:.3f}[m]"
    raw = out[:-4] + "_raw.wav"
    ff(*ins, "-filter_complex", flt, "-map", "[m]", "-ar", "48000", raw)
    gain = TARGET_LUFS - lufs(raw)
    for _ in range(6):
        ff("-i", raw, "-af", f"volume={gain:.2f}dB,aresample=192000,alimiter=limit=0.80:attack=3:release=60:level=disabled,"
           "aresample=48000", out)
        err = TARGET_LUFS - lufs(out)
        if abs(err) <= 0.2:
            break
        gain += err


def encode(silent, audio, total, out):
    """Two-pass H.264 sized to stay under MAX_BYTES (Vercel's request limit is 4.5 MB)."""
    kbps = max(500, int(MAX_BYTES * 8 / total / 1000) - 96 - 60)
    base = ["-i", silent, "-i", audio, "-map", "0:v", "-map", "1:a", "-c:v", "libx264", "-preset", "slow",
            "-b:v", f"{kbps}k", "-maxrate", f"{int(kbps * 1.5)}k", "-bufsize", f"{kbps * 2}k", "-pix_fmt", "yuv420p"]
    log_prefix = out[:-4] + "_2pass"
    ff(*base, "-pass", "1", "-passlogfile", log_prefix, "-an", "-f", "mp4", os.devnull)
    ff(*base, "-pass", "2", "-passlogfile", log_prefix, "-c:a", "aac", "-b:a", "96k", "-movflags", "+faststart",
       "-shortest", out)


def build(script, cta, workdir):
    label, _ = cta
    scenes = script["scenes"] + [{"say": CTAS_SAY[label], "caption": "Try it for your business", "mode": "cta", "label": label}]
    lines, durs = [], []
    voice_used = "gemini"
    for i, sc in enumerate(scenes):
        path = os.path.join(workdir, f"line{i}.wav")
        try:
            if os.environ.get("GEMINI_API_KEY"):
                gemini_tts(sc["say"], path)
            else:
                raise RuntimeError("no GEMINI_API_KEY")
        except Exception as e:  # noqa: BLE001 - any failure falls back to the approved voice
            log(f"Gemini TTS failed for scene {i} ({e}); using edge-tts")
            edge_tts(sc["say"], path)
            voice_used = "edge-tts"
        lines.append(path)
        durs.append(duration(path))
    secs, starts, t = [], [], 0.0
    for i, d in enumerate(durs):
        lead = LEAD if i == 0 else 0.15
        bubbles = len(scenes[i].get("bubbles") or scenes[i].get("points") or [])
        tail = max(0.5, 0.9 * bubbles - d + 0.8) if bubbles > 1 else 0.5
        if i == len(durs) - 1:
            tail = 1.5
        starts.append(t + lead)
        n = round((lead + d + tail) * compose.FPS) / compose.FPS  # whole HyperFrames frames
        secs.append(n)
        t += n
    silent = os.path.join(workdir, "silent.mp4")
    renderer = "hyperframes"
    try:
        gsap = os.environ.get("GSAP_JS") or ""
        if not os.path.exists(gsap):
            raise RuntimeError("GSAP_JS is not set, so HyperFrames cannot run")
        compose.write(scenes, secs, os.path.join(workdir, "hyperframes"), gsap)
        compose.render(os.path.join(workdir, "hyperframes"), silent, log=log)
    except Exception as e:  # noqa: BLE001 - a reel from the simpler renderer beats no reel
        if os.environ.get("REQUIRE_HYPERFRAMES") == "1":
            raise
        log(f"HyperFrames failed ({e}); drawing the reel with Pillow instead")
        renderer = "pillow"
        render.render_silent(scenes, [round(x * render.FPS) for x in secs], silent)
    audio = os.path.join(workdir, "voice.wav")
    mix(lines, starts, t, audio)
    final = os.path.join(workdir, "reel.mp4")
    encode(silent, audio, t, final)
    return final, t, voice_used, renderer


CTAS_SAY = {
    "Comment SAMPLE": "Comment SAMPLE for a free fifteen second sample ad.",
    "Book a free setup call": "Book a free twenty minute setup call. The link is in the caption.",
}


def upload(base, secret, path, script, cta_text, date):
    caption = f"{script['caption'].strip()} {cta_text} {HASHTAGS}"
    with open(path, "rb") as f:
        r = requests.post(f"{base}/api/internal/daily-reel", headers={"x-daily-reel-secret": secret},
                          data={"caption": caption, "about": script["about"], "date": date,
                                "approve": "1" if os.environ.get("DAILY_REEL_APPROVAL", "auto") == "auto" else "0"},
                          files={"file": ("reel.mp4", f, "video/mp4")}, timeout=120)
    if not r.ok:
        raise RuntimeError(f"Shwari refused the reel: {r.status_code} {r.text[:300]}")
    return r.json()


def pick_handmade(date, past):
    """The hand-written script for this date, else the first later or undated one not yet posted.

    Scripts live in handmade/ as YYYY-MM-DD-topic.json. Each is written and checked by hand,
    so the daily run needs no AI key. "past" is the list of earlier reels' "about" lines.
    """
    folder = os.path.join(HERE, "handmade")
    names = sorted(n for n in os.listdir(folder) if n.endswith(".json"))
    dated = [n for n in names if n.startswith(date)]
    if dated:
        return os.path.join(folder, dated[0])
    names = [n for n in names if not re.match(r"\d{4}-\d{2}-\d{2}", n) or n[:10] > date]
    done = {str(x.get("about", "") if isinstance(x, dict) else x).strip().lower() for x in past}
    for n in names:
        with open(os.path.join(folder, n), encoding="utf-8") as f:
            if json.load(f)["about"].strip().lower() not in done:
                return os.path.join(folder, n)
    sys.exit("Every script in handmade/ has been posted. Add new ones (see README).")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--date", help="local date to post, YYYY-MM-DD (default: tomorrow in Nairobi)")
    ap.add_argument("--out", default=os.path.join(HERE, "out"))
    ap.add_argument("--no-upload", action="store_true")
    ap.add_argument("--sample", action="store_true", help="render the built-in script; no Gemini text call")
    ap.add_argument("--script", help="render this script.json (it is still checked)")
    ap.add_argument("--gemini", action="store_true", help="ask Gemini to write the script instead of using handmade/")
    a = ap.parse_args()

    date = a.date or (dt.datetime.now(TZ).date() + dt.timedelta(days=1)).isoformat()
    os.makedirs(a.out, exist_ok=True)
    base = os.environ.get("SHWARI_URL", "").rstrip("/")
    secret = os.environ.get("DAILY_REEL_SECRET", "")
    upload_on = not a.no_upload
    if upload_on and not (base and secret):
        sys.exit("SHWARI_URL and DAILY_REEL_SECRET are required to upload (or pass --no-upload).")

    given = None
    if not (a.script or a.sample or a.gemini):
        a.script = pick_handmade(date, [] if not upload_on else history(base, secret))
    if a.script:
        log("script:", os.path.relpath(a.script, HERE))
        with open(a.script, encoding="utf-8") as f:
            given = json.load(f)
        problems = local_problems(given)
        if problems:
            sys.exit("The script breaks the rules: " + "; ".join(problems))
    past = [] if (a.sample or not upload_on) else history(base, secret)
    cta = CTAS[len(past) % len(CTAS)]
    if given and given.get("cta") in dict(CTAS):
        cta = next(c for c in CTAS if c[0] == given["cta"])
    script = given or (SAMPLE if a.sample else write_script(past, cta[0]))
    log("idea:", script["about"])
    with open(os.path.join(a.out, "script.json"), "w", encoding="utf-8") as f:
        json.dump(script, f, ensure_ascii=False, indent=1)

    path, seconds, voice, renderer = build(script, cta, a.out)
    size = os.path.getsize(path)
    log(f"rendered {path} with {renderer}: {seconds:.1f}s, {size / 1048576:.2f} MB, voice {voice}, "
        f"loudness {lufs(path):.1f} LUFS")
    if size > 4 * 1024 * 1024:
        sys.exit("The video is over 4 MB; Shwari would refuse it.")
    if upload_on:
        result = upload(base, secret, path, script, cta[1], date)
        log("Shwari:", json.dumps(result))
        if not result.get("posts"):
            sys.exit("Shwari stored the reel but found no free time for it on " + date)


if __name__ == "__main__":
    random.seed()
    main()
