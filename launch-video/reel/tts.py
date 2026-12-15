# Voice-over: one neural TTS clip per narration line, with the time of every caption word.
# python tts.py [--voice en-US-AndrewMultilingualNeural] [--rate +6%] [--force 3,7]
# Reads "narration" from timing.js and say.json; writes vo/line_NN.wav (48 kHz mono) and vo/words.json.
# Clips are cached by (spoken text, voice, rate): editing one line re-synthesises only that line.
#
# Narration entry: [start, end, "text"]. start is when the line should begin, end is the end of its slot.
# A token {name} inside the text is a mark: vo.py turns it into MARKS.name, the time the next word is spoken.
import argparse, asyncio, hashlib, json, os, re, shutil, subprocess

ap = argparse.ArgumentParser()
ap.add_argument('--timing', default='timing.js')
ap.add_argument('--voice', default=None, help='default: "voice" in timing.js, else en-US-AndrewMultilingualNeural')
ap.add_argument('--rate', default=None, help='edge-tts rate such as +6%%; default: "rate" in timing.js, else +0%%')
ap.add_argument('--force', default='', help='line numbers to re-synthesise even when cached')
ap.add_argument('--provider', default='edge')
args = ap.parse_args()

def load_timing(path):
    src = open(path, encoding='utf-8').read()
    return json.loads(re.search(r'/\*JSON\*/(.*?)/\*END\*/', src, re.S).group(1))

T = load_timing(args.timing)
VOICE = args.voice or T.get('voice', 'en-US-AndrewMultilingualNeural')
RATE = args.rate or T.get('rate', '+0%')
LINES = T.get('narration', [])
# How a caption word is said. Keys are caption words without trailing punctuation. Each project owns its say.json.
SAY = json.load(open('say.json', encoding='utf-8')) if os.path.exists('say.json') else {}
# Per-line rate overrides: {"7": "+12%"}.
RATES = T.get('rates', {})
MARK = re.compile(r'^\{(\w+)\}$')

def tokens(text):
    """Caption tokens with how each is spoken; marks become (None, name)."""
    out = []
    for tok in text.split():
        m = MARK.match(tok)
        if m: out.append((None, m.group(1))); continue
        core, punct = re.match(r'^(.*?)([.,:;!?]*)$', tok).groups()
        out.append((tok, SAY.get(core, core) + punct))
    return out

def norm(s):
    # Unicode-aware: letters and digits of any script count, punctuation and spaces do not.
    return re.sub(r'[\W_]', '', s.casefold())

# Providers return (mp3 bytes, [(offset_s, duration_s, word)]). Add another service here; it must give word timings,
# or run a forced aligner on its audio to get them.
async def edge(spoken, voice, rate):
    import edge_tts
    com = edge_tts.Communicate(spoken, voice, rate=rate, boundary='WordBoundary')
    audio, bounds = bytearray(), []
    async for ch in com.stream():
        if ch['type'] == 'audio': audio += ch['data']
        elif ch['type'] == 'WordBoundary': bounds.append((ch['offset'] / 1e7, ch['duration'] / 1e7, ch['text']))
    return bytes(audio), bounds

PROVIDERS = {'edge': edge}

def ffmpeg():
    if os.environ.get('FFMPEG'): return os.environ['FFMPEG']
    try:
        import imageio_ffmpeg
        return imageio_ffmpeg.get_ffmpeg_exe()
    except ImportError:
        return shutil.which('ffmpeg') or 'ffmpeg'

def align(toks, bounds):
    """Time of each caption word = start of the first spoken word that covers it (matched by letter count)."""
    times, marks, k = [], {}, 0
    for cap, spoken in toks:
        if cap is None:
            marks[spoken] = bounds[k][0] if k < len(bounds) else (times[-1] + .25 if times else 0)
            continue
        need = len(norm(spoken))
        times.append(bounds[k][0] if k < len(bounds) else (times[-1] + .25 if times else 0))
        got = 0
        while k < len(bounds) and got < need:
            got += len(norm(bounds[k][2])); k += 1
    return times, marks, len(bounds) - k

async def speak(i, text, rate):
    toks = tokens(text)
    spoken = ' '.join(s for c, s in toks if c is not None)
    key = hashlib.sha256(json.dumps([args.provider, VOICE, rate, spoken]).encode()).hexdigest()[:16]
    cache = f'vo/cache/{key}.json'
    wav = f'vo/line_{i:02d}.wav'
    if os.path.exists(cache) and str(i) not in args.force.split(','):
        bounds = json.load(open(cache))['bounds']
        shutil.copy(f'vo/cache/{key}.wav', wav)
        hit = True
    else:
        for attempt in range(4):
            try:
                audio, bounds = await PROVIDERS[args.provider](spoken, VOICE, rate)
                if not audio: raise RuntimeError('no audio')
                break
            except Exception as e:   # the online service drops a request now and then
                print(f'line {i}: {e} (try {attempt + 1})')
                await asyncio.sleep(2 + attempt * 3)
        else:
            raise SystemExit(f'line {i} failed: {spoken}')
        open(f'vo/cache/{key}.mp3', 'wb').write(audio)
        subprocess.run([ffmpeg(), '-y', '-loglevel', 'error', '-i', f'vo/cache/{key}.mp3', '-ar', '48000', '-ac', '1',
                        f'vo/cache/{key}.wav'], check=True)
        json.dump({'spoken': spoken, 'voice': VOICE, 'rate': rate, 'bounds': bounds}, open(cache, 'w'))
        shutil.copy(f'vo/cache/{key}.wav', wav)
        hit = False
    times, marks, unmatched = align(toks, bounds)
    end = bounds[-1][0] + bounds[-1][1] if bounds else 0
    return {'i': i, 'spoken': spoken, 'rate': rate, 'words': [round(x, 3) for x in times],
            'marks': {k: round(v, 3) for k, v in marks.items()}, 'speech_end': round(end, 3),
            'unmatched': unmatched, 'cached': hit}

async def main():
    os.makedirs('vo/cache', exist_ok=True)
    res = []
    for i, (a, b, text) in enumerate(LINES):
        r = await speak(i, text, RATES.get(str(i), RATE))
        r.update(start=a, end=b, voice=VOICE)
        res.append(r)
    json.dump(res, open('vo/words.json', 'w', encoding='utf-8'), indent=1, ensure_ascii=False)
    print(f'voice {VOICE}, rate {RATE}, {len(res)} lines')
    for r in res:
        slot = r['end'] - r['start']
        flag = '  LONG for its slot' if r['speech_end'] > slot - .15 else ''
        warn = f"  {r['unmatched']} spoken words not matched, check say.json" if r['unmatched'] else ''
        print(f"{r['i']:2d} {r['start']:6.1f}s slot {slot:4.1f}s speech {r['speech_end']:4.1f}s"
              f"{' cached' if r['cached'] else ''}{flag}{warn}")

asyncio.run(main())
