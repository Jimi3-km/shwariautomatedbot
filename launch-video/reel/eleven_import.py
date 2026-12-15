# Imports ElevenLabs clips (vo11/line_N.mp3, made through the Composio ElevenLabs connection) into the motion-reel
# pipeline: vo/line_NN.wav + vo/words.json with word times from faster-whisper. Then run: python vo.py
import json, re, subprocess, os
from faster_whisper import WhisperModel
import imageio_ffmpeg, numpy as np
ff = imageio_ffmpeg.get_ffmpeg_exe()
src = open('timing.js', encoding='utf-8').read()
T = json.loads(re.search(r'/\*JSON\*/(.*?)/\*END\*/', src, re.S).group(1))
m = WhisperModel('base.en', device='cpu', compute_type='int8')
os.makedirs('vo', exist_ok=True); res = []
for i, (a, b, text) in enumerate(T['narration']):
    wav = f'vo/line_{i:02d}.wav'
    subprocess.run([ff, '-y', '-loglevel', 'error', '-i', f'vo11/line_{i}.mp3', '-ar', '48000', '-ac', '1', wav], check=True)
    pcm = np.frombuffer(subprocess.run([ff, '-loglevel', 'error', '-i', wav, '-ar', '16000', '-ac', '1', '-f', 'f32le', '-'], capture_output=True, check=True).stdout, np.float32)
    segs, _ = m.transcribe(pcm, word_timestamps=True, language='en')
    heard = [w for s in segs for w in s.words]
    toks = text.split(); marks = {}; words = []; k = 0
    for t in toks:
        mk = re.fullmatch(r'\{(\w+)\}', t)
        if mk: marks[mk.group(1)] = None; continue
        w = heard[min(k, len(heard) - 1)] if heard else None
        words.append(round(w.start, 3) if w else 0)
        for key in [x for x, v in marks.items() if v is None]: marks[key] = words[-1]
        k += 1
    end = heard[-1].end if heard else 0
    print(i, len(words), 'caption words /', len(heard), 'heard', round(end, 2), 's')
    res.append({'i': i, 'spoken': text, 'rate': '+0%', 'words': words, 'marks': marks, 'speech_end': round(end, 3),
                'unmatched': abs(len(words) - len(heard)), 'cached': True, 'start': a, 'end': b, 'voice': 'elevenlabs:George'})
json.dump(res, open('vo/words.json', 'w', encoding='utf-8'), indent=1)
