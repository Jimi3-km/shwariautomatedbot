// node tools/client-ads/make-ad.mjs outreach/<slug>  ->  ad.mp4 and ad.jpg in that folder
import { readFileSync, writeFileSync, existsSync, copyFileSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = fileURLToPath(new URL('.', import.meta.url)), dir = resolve(process.argv[2]);
const py = process.env.PYTHON || 'python', music = process.env.MUSIC || join(here, 'assets/music.wav'); // optional music bed; silent if missing
const brief = JSON.parse(readFileSync(join(dir, 'brief.json'), 'utf8'));
for (const k of ['business', 'hook', 'points', 'cta', 'contact']) if (!brief[k]) throw new Error('brief.json is missing ' + k);
const ff = execFileSync(py, ['-c', 'import imageio_ffmpeg;print(imageio_ffmpeg.get_ffmpeg_exe())']).toString().trim();
const run = a => execFileSync(ff, ['-y', '-loglevel', 'error', ...a]);
const tmp = ['_pop.wav', '_whoosh.wav', '_music.wav', '_props.json', '_raw.mp4', '_font.woff2', '_grain.png'].map(f => join(dir, f));
copyFileSync(join(here, 'node_modules/@fontsource/space-grotesk/files/space-grotesk-latin-700-normal.woff2'), tmp[5]);
if (brief.vo) execFileSync(py, [join(here, 'vo.py'), dir], { stdio: 'inherit' });
const words = brief.vo ? JSON.parse(readFileSync(join(dir, 'words.json'), 'utf8')) : [];
run(['-f', 'lavfi', '-i', 'nullsrc=s=256x256,format=gray,geq=lum=random(1)*255', '-frames:v', '1', tmp[6]]);
run(['-f', 'lavfi', '-i', 'sine=frequency=620:duration=0.14', '-af', 'afade=t=out:d=0.14', tmp[0]]);
run(['-f', 'lavfi', '-i', 'anoisesrc=color=pink:duration=0.45:seed=1', '-af', 'bandpass=f=1400:w=1200,afade=t=in:d=0.25,afade=t=out:st=0.25:d=0.2', tmp[1]]);
if (existsSync(music)) run(['-ss', '10', '-i', music, '-t', '40', tmp[2]]); else run(['-f', 'lavfi', '-i', 'anullsrc', '-t', '1', tmp[2]]);
const duration = Math.max(15, Math.ceil((words.at(-1)?.e || 0) + 1.5));
writeFileSync(tmp[3], JSON.stringify({ accent: '#4B3BDB', photos: [], grain: true, ...brief, words, duration, voice: !!brief.vo }));
const chrome = process.env.REMOTION_BROWSER || ''; // optional: path to your own Chrome; otherwise Remotion downloads one
try {
  execFileSync('node', [join(here, 'node_modules/@remotion/cli/remotion-cli.js'), 'render', 'src/index.jsx', 'Ad', tmp[4],
    `--props=${tmp[3]}`, `--public-dir=${dir}`, '--crf=23', '--log=error', ...(chrome && existsSync(chrome) ? [`--browser-executable=${chrome}`, '--chrome-mode=chrome-for-testing'] : [])], { cwd: here, stdio: 'inherit' });
  run(['-i', tmp[4], '-vf', 'scale=in_range=full:out_range=tv,format=yuv420p', '-c:v', 'libx264', '-preset', 'medium', '-crf', '26', '-maxrate', '3500k', '-bufsize', '7000k', '-af', 'loudnorm=I=-14:TP=-1.5', '-ar', '48000', '-movflags', '+faststart', join(dir, 'ad.mp4')]);
  run(['-ss', '1.6', '-i', join(dir, 'ad.mp4'), '-frames:v', '1', '-vf', 'scale=540:-1', join(dir, 'ad.jpg')]);
} finally { tmp.forEach(f => rmSync(f, { force: true })); }
