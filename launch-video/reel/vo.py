# Places the voice-over clips on the timeline, writes caption timing, and mixes the soundtrack.
# python vo.py [--lufs -16]   (after tts.py; music.py first if there is music)
# Writes vo/narration.js (window.NARRATION and window.MARKS), audio/voice.wav and audio/mix.wav (voice + ducked music),
# both loudness-normalised. Captions only ("tts": false in timing.js, --no-voice, or no vo/words.json): it only
# normalises the music into audio/mix.wav and removes vo/narration.js.
import argparse, json, os, re, shutil, subprocess, wave
import numpy as np
from scipy.signal import butter, sosfilt

ap = argparse.ArgumentParser()
ap.add_argument('--timing', default='timing.js')
ap.add_argument('--lufs', type=float, default=-16.0, help='-16 for phones and social, -14 for YouTube')
ap.add_argument('--music-db', type=float, default=-6.0, help='music level under the whole piece')
ap.add_argument('--duck-db', type=float, default=-10.0, help='extra music cut while the narrator speaks')
ap.add_argument('--no-voice', action='store_true', help='captions only: ignore any voice clips')
args = ap.parse_args()

SR = 48000
src = open(args.timing, encoding='utf-8').read()
T = json.loads(re.search(r'/\*JSON\*/(.*?)/\*END\*/', src, re.S).group(1))
DUR = float(T['duration'])
# Speech may lag the picture but never runs into the next section.
BOUNDS = sorted(set([float(b) for b in T.get('sections', [])] + [DUR]))
GAP = float(T.get('line_gap', .25))
MARK = re.compile(r'^\{(\w+)\}$')
os.makedirs('audio', exist_ok=True)

def ffmpeg():
    if os.environ.get('FFMPEG'): return os.environ['FFMPEG']
    try:
        import imageio_ffmpeg
        return imageio_ffmpeg.get_ffmpeg_exe()
    except ImportError:
        return shutil.which('ffmpeg') or 'ffmpeg'

def read_wav(path):
    with wave.open(path) as w:
        x = np.frombuffer(w.readframes(w.getnframes()), '<i2').astype(float) / 32767
        return x.reshape(-1, w.getnchannels()) if w.getnchannels() > 1 else x
def write_wav(path, x):
    x = x[:, None] if x.ndim == 1 else x
    with wave.open(path, 'wb') as w:
        w.setnchannels(x.shape[1]); w.setsampwidth(2); w.setframerate(SR)
        w.writeframes((np.clip(x, -1, 1) * 32767).astype('<i2').tobytes())

def loudnorm(path, target):
    """Two-pass EBU R128 normalisation in place: measure, then apply a linear gain to the target, peaks under -1 dBTP."""
    ff = ffmpeg()
    f = f'loudnorm=I={target}:TP=-1.0:LRA=11'
    r = subprocess.run([ff, '-hide_banner', '-i', path, '-af', f + ':print_format=json', '-f', 'null', '-'],
                       capture_output=True, text=True)
    m = json.loads(r.stderr[r.stderr.rindex('{'):r.stderr.rindex('}') + 1])
    f2 = (f + f":measured_I={m['input_i']}:measured_TP={m['input_tp']}:measured_LRA={m['input_lra']}"
          f":measured_thresh={m['input_thresh']}:offset={m['target_offset']}:linear=true")
    tmp = path[:-4] + '.tmp.wav'
    subprocess.run([ff, '-y', '-loglevel', 'error', '-i', path, '-af', f2, '-ar', str(SR), tmp], check=True)
    os.replace(tmp, path)
    r = subprocess.run([ff, '-hide_banner', '-i', path, '-af', f + ':print_format=json', '-f', 'null', '-'],
                       capture_output=True, text=True)
    m = json.loads(r.stderr[r.stderr.rindex('{'):r.stderr.rindex('}') + 1])
    print(f"  {path}: {float(m['input_i']):.1f} LUFS, peak {float(m['input_tp']):.1f} dBTP")

N = int(DUR * SR)
music = None
if os.path.exists('audio/music.wav'):
    music = read_wav('audio/music.wav')[:N]
    music = music if music.ndim == 2 else np.stack([music, music], 1)
    music = np.pad(music, ((0, N - len(music)), (0, 0)))

if args.no_voice or T.get('tts') is False or not os.path.exists('vo/words.json'):
    # Captions only: drop stale voice timing so the page falls back to the narration in timing.js.
    if os.path.exists('vo/narration.js'): os.remove('vo/narration.js')
    if music is None:
        print('no voice and no music: nothing to mix (the video will be silent)')
        raise SystemExit(0)
    write_wav('audio/mix.wav', music)
    loudnorm('audio/mix.wav', args.lufs)
    print('wrote audio/mix.wav (music only)')
    raise SystemExit(0)

lines = sorted(json.load(open('vo/words.json', encoding='utf-8')), key=lambda r: r['i'])
prev_end, plan = 0.0, []
for r in lines:
    want, speech = r['start'], r['speech_end']
    limit = next((b for b in BOUNDS if b > want + .01), DUR) - .25
    at = max(want, prev_end + GAP)
    if at + speech > limit:                     # start earlier if the line before leaves room
        at = max(prev_end + .1, limit - speech)
    over = at + speech - limit
    plan.append(dict(r, at=round(at, 3), lag=round(at - want, 2), over=round(max(0, over), 2)))
    prev_end = at + speech
print('line  wanted  placed   lag  speech   ends')
for j, p in enumerate(plan):
    nxt = plan[j + 1]['at'] if j + 1 < len(plan) else DUR
    p['cap_end'] = round(min(nxt - .12, p['at'] + p['speech_end'] + 1.4), 3)
    print(f"{p['i']:4d} {p['start']:7.2f} {p['at']:7.2f} {p['lag']:+5.2f} {p['speech_end']:6.2f} {p['at'] + p['speech_end']:7.2f}"
          f"{'  OVER section by ' + str(p['over']) + ' s: shorten the line or raise its rate' if p['over'] > 0 else ''}")

# Captions: [start, end, text, absolute time of each word]; marks: name -> absolute time.
texts = [' '.join(w for w in t.split() if not MARK.match(w)) for _, _, t in T['narration']]
narr = [[p['at'], p['cap_end'], texts[p['i']], [round(p['at'] + w, 3) for w in p['words']]] for p in plan]
marks = {k: round(p['at'] + v, 3) for p in plan for k, v in p.get('marks', {}).items()}
open('vo/narration.js', 'w', encoding='utf-8').write(
    '// Generated by vo.py: caption timing follows the voice-over (start, end, text, time of each word).\n'
    'window.NARRATION = ' + json.dumps(narr, ensure_ascii=False) + ';\n'
    'window.MARKS = ' + json.dumps(marks) + ';\n')

# Voice track: each clip high-passed and levelled, then placed.
hp = butter(2, 70, 'high', fs=SR, output='sos')
voice = np.zeros(N)
active = np.zeros(N)
for p in plan:
    x = sosfilt(hp, read_wav(f"vo/line_{p['i']:02d}.wav"))
    voiced = x[np.abs(x) > .02]
    x *= (10 ** (-18 / 20)) / max(np.sqrt(np.mean(voiced ** 2)) if voiced.size else 1, 1e-4)
    i = int(p['at'] * SR); x = x[: max(0, N - i)]
    voice[i:i + len(x)] += x
    active[i:int((p['at'] + p['speech_end']) * SR)] = 1
# Gentle compression so loud syllables do not poke out.
env = sosfilt(butter(1, 12, 'low', fs=SR, output='sos'), np.abs(voice))
thr = 10 ** (-14 / 20)
voice *= np.where(env > thr, (thr / np.maximum(env, 1e-9)) ** (1 - 1 / 2.5), 1.0)

fade = np.ones(N); f0 = int((DUR - 1.5) * SR); fade[f0:] = np.linspace(1, 0, N - f0)
def master(x):
    x = np.tanh(x * 1.15) / np.tanh(1.15)
    return x * (.89 / max(np.max(np.abs(x)), 1e-9)) * fade[:, None]

write_wav('audio/voice.wav', master(np.stack([voice, voice], 1)))
outs = ['audio/voice.wav']
if music is not None:
    # Ducking: music sits at music_db all along and drops a further duck_db while the narrator speaks.
    ramp = int(.18 * SR)
    duck = np.convolve(active, np.ones(ramp) / ramp, mode='same')
    mgain = 10 ** (args.music_db / 20) * (1 - (1 - 10 ** (args.duck_db / 20)) * duck)
    write_wav('audio/mix.wav', master(music * mgain[:, None] + voice[:, None]))
    outs.append('audio/mix.wav')
else:
    shutil.copy('audio/voice.wav', 'audio/mix.wav')
for o in outs: loudnorm(o, args.lufs)
if music is None: shutil.copy('audio/voice.wav', 'audio/mix.wav')
print('wrote vo/narration.js,', ', '.join(outs) + ('' if music is not None else ', audio/mix.wav (voice only)'))
