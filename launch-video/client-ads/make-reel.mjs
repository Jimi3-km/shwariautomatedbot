// node make-reel.mjs <props.json> <out.mp4>   Renders the Shwari Agents brand reel (1080x1920, silent AAC track so every app accepts it)
import { readFileSync, copyFileSync, mkdirSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { resolve, join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const here = fileURLToPath(new URL('.', import.meta.url));
const props = resolve(process.argv[2]), out = resolve(process.argv[3]);
const py = process.env.PYTHON || 'python';
const ff = execFileSync(py, ['-c', 'import imageio_ffmpeg;print(imageio_ffmpeg.get_ffmpeg_exe())']).toString().trim();
const pub = join(dirname(out), '_public_' + Date.now()); mkdirSync(pub, { recursive: true });
const raw = join(dirname(out), '_raw_' + Date.now() + '.mp4');
for (const w of [500, 700]) copyFileSync(join(here, `node_modules/@fontsource/space-grotesk/files/space-grotesk-latin-${w}-normal.woff2`), join(pub, `sg-${w}.woff2`));
const chrome = process.env.REMOTION_BROWSER || '';
try {
  execFileSync('node', [join(here, 'node_modules/@remotion/cli/remotion-cli.js'), 'render', 'src/index.jsx', 'Reel', raw,
    `--props=${props}`, `--public-dir=${pub}`, '--crf=22', '--log=error', ...(chrome ? [`--browser-executable=${chrome}`, '--chrome-mode=chrome-for-testing'] : [])], { cwd: here, stdio: 'inherit' });
  execFileSync(ff, ['-y', '-loglevel', 'error', '-i', raw, '-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo', '-shortest',
    '-vf', 'scale=in_range=full:out_range=tv,format=yuv420p', '-c:v', 'libx264', '-preset', 'medium', '-crf', '24', '-maxrate', '3500k', '-bufsize', '7000k',
    '-c:a', 'aac', '-b:a', '64k', '-movflags', '+faststart', out]);
} finally { rmSync(pub, { recursive: true, force: true }); rmSync(raw, { force: true }); }
