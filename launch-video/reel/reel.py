# One entry point for the whole pipeline. Each step can also be run on its own.
#   python reel.py music              audio/music.wav from the cues in timing.js
#   python reel.py voice              tts.py + vo.py: voice clips (cached), caption timing, audio/mix.wav
#                                     captions only ("tts": false in timing.js or --no-voice): no text leaves the machine
#   python reel.py mix                vo.py only (after changing music or levels)
#   python reel.py check              script errors and layout findings over the whole timeline
#   python reel.py stills [t1,t2,..]  PNG stills + out/sheet.png; default: mid-section and both sides of every cut
#   python reel.py draft              30 fps, faster encode, with sound: out/draft.mp4
#   python reel.py render             final with sound: out/reel.mp4 (--silent: no audio, --voice-only: audio/voice.wav)
#   python reel.py verify [file]      size, fps, pixel format, duration and loudness of a rendered file
#   python reel.py all                music, voice, check, stills, render, verify
# Options: --page reel.html  --out out/reel.mp4  --workers 4  --silent  --voice-only  --no-voice
import json, os, re, subprocess, sys

argv = sys.argv[1:]
def opt(name, default):
    if '--' + name in argv:
        i = argv.index('--' + name); v = argv[i + 1]; del argv[i:i + 2]; return v
    return default
def flag(name):
    if '--' + name in argv: argv.remove('--' + name); return True
    return False
PAGE = opt('page', 'reel.html')
OUT = opt('out', 'out/reel.mp4')
WORKERS = opt('workers', '4')
SILENT = flag('silent')
VOICE_ONLY = flag('voice-only')
NO_VOICE = flag('no-voice')
cmd, rest = (argv[0] if argv else 'help'), argv[1:]
PY = sys.executable
T = json.loads(re.search(r'/\*JSON\*/(.*?)/\*END\*/', open('timing.js', encoding='utf-8').read(), re.S).group(1))
SIZE = 'x'.join(map(str, T.get('size', [1920, 1080])))

def run(*a):
    print('>', ' '.join(a), flush=True)
    r = subprocess.run(a)
    if r.returncode: raise SystemExit(r.returncode)

def ffmpeg():
    try:
        import imageio_ffmpeg
        return imageio_ffmpeg.get_ffmpeg_exe()
    except ImportError:
        return os.environ.get('FFMPEG', 'ffmpeg')

def music(): run(PY, 'music.py', 'timing.js', 'audio/music.wav')
def use_voice(): return bool(T.get('narration')) and T.get('tts', True) is not False and not NO_VOICE
def voice():
    if use_voice(): run(PY, 'tts.py')
    mix()
def mix(): run(PY, 'vo.py', *([] if use_voice() else ['--no-voice']))
def check(): run('node', 'check.mjs', PAGE, '--size', SIZE)
def stills(times=None):
    if not times:
        cuts = sorted(set(T.get('sections', [])))
        edges = [0] + cuts + [T['duration']]
        ts = [round((a + b) / 2, 2) for a, b in zip(edges, edges[1:])]
        for c in cuts: ts += [round(c - .15, 2), round(c + .15, 2)]
        times = ','.join(str(x) for x in sorted(t for t in ts if 0 <= t <= T['duration']))
    run('node', 'render.mjs', PAGE, 'out/stills', '--stills', times)
    run(PY, 'sheet.py', 'out/stills', 'out/sheet.png', '6')
def audio_args():
    track = 'audio/voice.wav' if VOICE_ONLY else 'audio/mix.wav'
    return [] if SILENT or not os.path.exists(track) else ['--audio', track]
def draft():
    run('node', 'render.mjs', PAGE, 'out/draft.mp4', '--fps', '30', '--crf', '23', '--workers', WORKERS, *audio_args())
def render():
    run('node', 'render.mjs', PAGE, OUT, '--fps', str(T.get('fps', 60)), '--workers', WORKERS, *audio_args())
    verify(OUT)
def verify(path=None):
    path = path or OUT
    r = subprocess.run([ffmpeg(), '-hide_banner', '-i', path], capture_output=True, text=True)
    for line in r.stderr.splitlines():
        if 'Duration' in line or 'Stream' in line: print(' ', line.strip())
    if 'Audio' in r.stderr:
        r = subprocess.run([ffmpeg(), '-hide_banner', '-i', path, '-af', 'loudnorm=print_format=json', '-f', 'null', '-'],
                           capture_output=True, text=True)
        m = json.loads(r.stderr[r.stderr.rindex('{'):r.stderr.rindex('}') + 1])
        print(f"  loudness {float(m['input_i']):.1f} LUFS, true peak {float(m['input_tp']):.1f} dBTP")

steps = {'music': music, 'voice': voice, 'mix': mix, 'check': check, 'draft': draft, 'render': render,
         'stills': lambda: stills(rest[0] if rest else None), 'verify': lambda: verify(rest[0] if rest else None)}
if cmd == 'all':
    if any(k in T for k in ('hits', 'drums', 'risers')): music()
    voice(); check(); stills(); render()
elif cmd in steps:
    steps[cmd]()
else:
    print(open(__file__, encoding='utf-8').read().split('import json')[0])
