# Synthesises a soundtrack from the timing file, so hits, risers and drums land on the visual cuts. No samples, no licences.
# python music.py [timing.js] [audio/music.wav]
# Every cue list in the timing file is optional; see references/timing-file.md for the keys.
import json, re, sys, wave
import numpy as np
from scipy.signal import butter, sosfilt, fftconvolve, sawtooth

SR = 48000
TIMING_FILE = sys.argv[1] if len(sys.argv) > 1 else 'timing.js'
T = json.loads(re.search(r'/\*JSON\*/(.*?)/\*END\*/', open(TIMING_FILE, encoding='utf-8').read(), re.S).group(1))
BEAT = 60 / T.get('bpm', 120)
DUR = T['duration']
N = int((DUR + 1) * SR)
rng = np.random.default_rng(T.get('seed', 7))

def tt(sec): return np.arange(int(sec * SR)) / SR
def lp(x, f, o=2): return sosfilt(butter(o, f, 'low', fs=SR, output='sos'), x)
def hp(x, f, o=2): return sosfilt(butter(o, f, 'high', fs=SR, output='sos'), x)
def bp(x, lo, hi, o=2): return sosfilt(butter(o, [lo, hi], 'band', fs=SR, output='sos'), x)
def noise(sec): return rng.standard_normal(int(sec * SR))
def put(bus, sig, at, gain=1.0, pan=0.0):
    i = int(at * SR)
    if i >= len(bus): return
    s = sig[: len(bus) - i] * gain
    bus[i:i + len(s), 0] += s * np.sqrt(0.5 * (1 - pan))
    bus[i:i + len(s), 1] += s * np.sqrt(0.5 * (1 + pan))

def kick():
    t = tt(.45)
    f = 44 + 120 * np.exp(-t * 32)
    s = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t * 7)
    s += lp(noise(.45), 3000) * np.exp(-t * 260) * .5
    return np.tanh(s * 1.8)
def clap():
    t = tt(.35)
    env = np.zeros_like(t)
    for d in (0, .011, .022): env += (t >= d) * np.exp(-np.clip(t - d, 0, None) * (300 if d < .02 else 22))
    return bp(noise(.35), 900, 3200) * env * .9
def hat(open_=False):
    t = tt(.25 if open_ else .07)
    return hp(noise(len(t) / SR), 7000) * np.exp(-t * (14 if open_ else 70)) * .5
def tom(f0=90):
    t = tt(.6)
    f = f0 * (1 + .6 * np.exp(-t * 18))
    return np.tanh(np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t * 6) * 1.6 + lp(noise(.6), 1500) * np.exp(-t * 40) * .4)
def impact():
    t = tt(2.5)
    f = 30 + 40 * np.exp(-t * 3)
    s = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t * 2.2)
    s += lp(noise(2.5), 700) * np.exp(-t * 3.5) * .6
    return np.tanh(s * 1.4)
def tick(f=2200):
    t = tt(.05)
    return np.sin(2 * np.pi * f * t) * np.exp(-t * 90) * .5
def bell(f, sec=1.6):
    t = tt(sec)
    return (np.sin(2 * np.pi * f * t) + .35 * np.sin(2 * np.pi * 2.01 * f * t) + .12 * np.sin(2 * np.pi * 3.02 * f * t)) * np.exp(-t * 3) * .5
def denied():
    t = tt(.09)
    return lp(np.sign(np.sin(2 * np.pi * 170 * t)), 1200) * np.exp(-t * 18) * .5
def sweep(sec, f0, f1, shape='rise'):
    # Noise through a lowpass whose cutoff moves, block by block.
    n = int(sec * SR); x = noise(sec); out = np.zeros(n); blk = 1024
    for i in range(0, n, blk):
        p = i / n
        f = f0 * (f1 / f0) ** p if shape == 'rise' else f0 * (f1 / f0) ** (1 - abs(2 * p - 1))
        out[i:i + blk] = lp(x[i:i + blk], min(f, SR / 2 - 100), 1)
    env = np.linspace(0, 1, n) ** 2 if shape == 'rise' else np.sin(np.linspace(0, np.pi, n)) ** 2
    tone = np.sin(2 * np.pi * np.cumsum(np.geomspace(180, 900, n)) / SR) * .15 if shape == 'rise' else 0
    return (out * .9 + tone) * env

CHORDS = [  # A minor, one chord per bar: Am F C G
    (55.00, [220.00, 261.63, 329.63]),
    (43.65, [174.61, 220.00, 261.63]),
    (65.41, [196.00, 261.63, 329.63]),
    (49.00, [196.00, 246.94, 293.66]),
]
def chord_at(sec): return CHORDS[int(sec // (4 * BEAT)) % 4]

def pad(freqs, sec, cutoff=1400):
    t = tt(sec); s = np.zeros((len(t), 2))
    for f in freqs:
        for d, side in ((-.0013, 0), (.0011, 1), (0, None)):
            v = sawtooth(2 * np.pi * f * (1 + d) * t + rng.uniform(0, 6.28))
            if side is None: s += v[:, None] * .5
            else: s[:, side] += v
    env = np.minimum(1, t / .35) * np.minimum(1, (sec - t) / .4)
    s = np.stack([lp(s[:, 0], cutoff), lp(s[:, 1], cutoff)], 1) * env[:, None]
    return s * .05
def bass(f, sec, cutoff=520):
    t = tt(sec)
    s = sawtooth(2 * np.pi * f * t) * .6 + np.sin(2 * np.pi * f * t)
    env = np.minimum(1, t / .004) * (0.55 + .45 * np.exp(-t * 9)) * np.minimum(1, (sec - t) / .02)
    return lp(s, cutoff) * env * .32

drums = np.zeros((N, 2)); music = np.zeros((N, 2)); fx = np.zeros((N, 2)); verb = np.zeros((N, 2))
on = lambda s, ranges: any(a <= s < b for a, b in ranges)
BREAKS = T.get('breaks', [])
INTRO, OUTRO = T.get('intro_end', 0), T.get('outro_start', DUR)
DRUMS = T.get('drums', [[INTRO, OUTRO]])
kicks = []

# Drums: four on the floor, offbeat hats, claps on 2 and 4 after 8 s of groove, 16th hats after 16 s.
for i in range(int(DUR / (BEAT / 4))):
    s = i * BEAT / 4
    if not on(s, DRUMS): continue
    sixteenth = i % 4
    beat_i = int(round(s / BEAT))
    if sixteenth == 0:
        put(drums, kick(), s, .95); kicks.append(s)
        if s >= INTRO + 8 and beat_i % 2 == 1: put(drums, clap(), s, .55); put(verb, clap(), s, .25)
    if sixteenth == 2: put(drums, hat(open_=(beat_i % 4 == 3)), s, .45 if s >= INTRO + 8 else .3, .25)
    if sixteenth in (1, 3) and s >= INTRO + 16: put(drums, hat(), s, .16, -.3)
# Outside the beat: a heartbeat under the pulsing point.
for s in T.get('heart', []):
    put(drums, lp(kick(), 280), s, .55 if s < INTRO else .4); kicks.append(s)

# Sidechain: pads and bass duck under every kick.
duck = np.ones(N)
for s in kicks:
    i = int(s * SR); n = min(int(.4 * SR), N - i)
    if n > 0: duck[i:i + n] = np.minimum(duck[i:i + n], 1 - .55 * np.exp(-np.arange(n) / SR * 11))

# Pads every bar; filtered down in the breakdown and the intro.
bar = 4 * BEAT
for b in range(int(DUR / bar)):
    s = b * bar
    root, ch = chord_at(s)
    cut = 700 if s < INTRO else 900 if on(s, BREAKS) else 1600 if s < OUTRO else 1000
    pd = pad(ch, bar + .4, cut)
    put(music, pd[:, 0], s, 1.0, -.35)
    put(music, pd[:, 1], s, 1.0, .35)
# Bass: eighths with an octave jump, held long in the breakdown.
for i in range(int(DUR / (BEAT / 2))):
    s = i * BEAT / 2
    root, _ = chord_at(s)
    if on(s, DRUMS) and s < OUTRO - .5:
        put(music, bass(root * (2 if i % 4 == 3 else 1), BEAT / 2 * .9), s, 1.0)
    elif on(s, BREAKS) and i % 8 == 0:
        put(music, bass(root, 4 * BEAT * .98, 260), s, 1.1)
music *= duck[:, None]

# Bells: [time, frequency in Hz], e.g. when the through-line element appears.
for s, f in T.get('bells', []):
    put(fx, bell(f), s, .35); put(verb, bell(f), s, .3)

# Hits on cuts, slams, ticks, risers before cuts, whooshes on moves, a buzz for a refused action.
for s in T.get('hits', []): put(fx, impact(), s, .8); put(verb, impact(), s, .25)
SLAMS = T.get('slams', [])
for i, s in enumerate(SLAMS): put(fx, tom(85 if i < len(SLAMS) / 2 else 70), s, .7); put(verb, tom(), s, .2)
for s in T.get('ticks', []): put(fx, tick(), s, .5)
for a, b in T.get('risers', []): put(fx, sweep(b - a, 300, 9000), a, .28)
for s, d in T.get('whooshes', []):
    put(fx, sweep(d, 400, 6000, 'whoosh'), s, .3)
for s in T.get('denied', []): put(fx, denied(), s, .6)
# Scans: soft ticks while a list streams in, {"start", "dur", "count"}.
for sc in T.get('scans', []):
    for i in range(sc['count']): put(fx, tick(3200), sc['start'] + i * sc['dur'] / sc['count'], .12, (i % 2) * .4 - .2)

# A short room on the hits and bells.
ir_t = tt(1.8)
ir = lp(noise(1.8), 4000) * np.exp(-ir_t * 3.2)
ir = np.stack([ir, np.roll(ir, 311)], 1) * .02
wet = np.stack([fftconvolve(verb[:, c], ir[:, c])[:N] for c in range(2)], 1)

mix = drums * .9 + music + fx + wet
mix = np.stack([hp(mix[:, c], 28) for c in range(2)], 1)
mix = np.tanh(mix * 1.3) / np.tanh(1.3)
fade = np.ones(N); f0, f1 = int((DUR - 2.2) * SR), int(DUR * SR)
fade[f0:f1] = np.linspace(1, 0, f1 - f0) ** 1.5; fade[f1:] = 0
mix *= fade[:, None]
mix = mix[: int(DUR * SR)]
mix *= 0.89 / np.max(np.abs(mix))

out = sys.argv[2] if len(sys.argv) > 2 else 'audio/music.wav'
import os; os.makedirs(os.path.dirname(out) or '.', exist_ok=True)
with wave.open(out, 'wb') as w:
    w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR)
    w.writeframes((mix * 32767).astype('<i2').tobytes())
print(f'wrote {out}: {DUR} s, peak -1 dBFS')
