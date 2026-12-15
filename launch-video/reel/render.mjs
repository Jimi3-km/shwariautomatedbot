// Renders a page that exposes window.render(t) and window.ready into an mp4.
// node render.mjs reel.html out/reel.mp4 [--size 1080x1920] [--fps 60] [--from 0] [--to <sec>] [--workers 4]
//                [--audio audio/mix.wav] [--crf 15] [--preset medium] [--keep-frames] [--stills 1.5,8,20]
import { spawnSync } from 'node:child_process';
import { mkdirSync, rmSync, existsSync } from 'node:fs';
import { resolve, dirname, join } from 'node:path';
import { openReel, closeReel, ffmpegPath, stageSize } from './tools.mjs';

const args = process.argv.slice(2);
const opt = (name, def) => { const i = args.indexOf('--' + name); return i >= 0 ? args[i + 1] : def; };
const flag = name => args.includes('--' + name);
const VALUED = ['--size', '--fps', '--from', '--to', '--workers', '--audio', '--crf', '--preset', '--stills'];
const [htmlArg, outArg] = args.filter((a, i) => !a.startsWith('--') && !VALUED.includes(args[i - 1]));
if (!htmlArg || !outArg) { console.error('usage: node render.mjs reel.html out/reel.mp4 [options]'); process.exit(2); }
const fps = Number(opt('fps', 60));
const workers = Number(opt('workers', 4));
const audio = opt('audio', null);
const stills = opt('stills', null);
const [VW, VH] = stageSize(opt('size', null));
const out = resolve(outArg);
mkdirSync(dirname(out), { recursive: true });

if (stills) {
  // One PNG per requested time, for checking layout before a full render.
  const page = await openReel(htmlArg, VW, VH);
  // Start clean, so a contact sheet never mixes frames from an earlier layout.
  if (existsSync(out)) rmSync(out, { recursive: true });
  mkdirSync(out, { recursive: true });
  for (const s of stills.split(',').map(Number)) {
    await page.evaluate(t => window.render(t), s);
    await page.screenshot({ path: join(out, `still_${s.toFixed(2).padStart(7, '0')}.png`) });
  }
  await closeReel(page);
  console.log('stills in', out);
  process.exit(0);
}

const probe = await openReel(htmlArg, VW, VH);
const duration = Number(opt('to', await probe.evaluate(() => window.DURATION)));
await closeReel(probe);
const from = Number(opt('from', 0));
const first = Math.round(from * fps), last = Math.round(duration * fps);
const total = last - first;
const frames = out.replace(/\.mp4$/, '') + '_frames';
if (existsSync(frames)) rmSync(frames, { recursive: true });
mkdirSync(frames, { recursive: true });

let done = 0;
const t0 = Date.now();
const chunk = Math.ceil(total / workers);
await Promise.all(Array.from({ length: workers }, async (_, w) => {
  const page = await openReel(htmlArg, VW, VH);
  for (let i = first + w * chunk; i < Math.min(first + (w + 1) * chunk, last); i++) {
    await page.evaluate(t => window.render(t), i / fps);
    await page.screenshot({ path: join(frames, `f_${String(i - first).padStart(6, '0')}.jpg`), type: 'jpeg', quality: 94, optimizeForSpeed: true });
    if (++done % 240 === 0 || done === total) console.log(`${done}/${total} frames, ${((Date.now() - t0) / 1000).toFixed(0)} s`);
  }
  await closeReel(page);
}));

const ff = ['-y', '-framerate', String(fps), '-i', join(frames, 'f_%06d.jpg')];
if (audio) ff.push('-ss', String(from), '-i', resolve(audio));
// JPEG frames are full range: convert to limited-range yuv420p, which every player and PowerPoint expect.
ff.push('-vf', 'scale=in_range=pc:out_range=tv,format=yuv420p', '-color_range', 'tv',
  '-c:v', 'libx264', '-preset', opt('preset', 'medium'), '-crf', opt('crf', '15'), '-movflags', '+faststart');
if (audio) ff.push('-c:a', 'aac', '-b:a', '192k', '-shortest');
ff.push(out);
const tEnc = Date.now();
const r = spawnSync(ffmpegPath(), ff, { stdio: ['ignore', 'ignore', 'pipe'] });
if (r.status !== 0) { console.error(r.stderr.toString().slice(-2000)); process.exit(1); }
if (!flag('keep-frames')) rmSync(frames, { recursive: true });
console.log(`wrote ${out}: ${total} frames in ${((Date.now() - t0) / 1000).toFixed(0)} s (encode ${((Date.now() - tEnc) / 1000).toFixed(0)} s)`);
