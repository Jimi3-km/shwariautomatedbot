// Finds Chrome and ffmpeg, and opens a reel page ready to render. Shared by render.mjs and check.mjs.
import puppeteer from 'puppeteer-core';
import { existsSync, readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export function chromePath() {
  const env = process.env.CHROME_PATH;
  if (env && existsSync(env)) return env;
  const local = process.env.LOCALAPPDATA || '';
  const list = [
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
    local + '/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser',
  ];
  const hit = list.find(p => existsSync(p));
  if (!hit) throw new Error('Chrome not found: set CHROME_PATH to a Chrome or Chromium executable');
  return hit;
}

export function ffmpegPath() {
  if (process.env.FFMPEG) return process.env.FFMPEG;
  try {
    return execFileSync(process.platform === 'win32' ? 'python' : 'python3',
      ['-c', 'import imageio_ffmpeg;print(imageio_ffmpeg.get_ffmpeg_exe())']).toString().trim();
  } catch { return 'ffmpeg'; }
}

// Size from the timing file ("size": [w, h]) unless --size is given.
export function stageSize(sizeArg, timingFile = 'timing.js') {
  if (sizeArg) return sizeArg.split('x').map(Number);
  try {
    const T = JSON.parse(readFileSync(timingFile, 'utf8').match(/\/\*JSON\*\/([\s\S]*?)\/\*END\*\//)[1]);
    if (T.size) return T.size;
  } catch {}
  return [1920, 1080];
}

// Closing Chrome can stall for minutes on Windows: give it 5 s, then kill the process.
export async function closeReel(page) {
  const b = page.browser();
  await Promise.race([b.close().catch(() => {}), new Promise(r => setTimeout(r, 5000))]);
  try { b.process()?.kill('SIGKILL'); } catch {}
}

// One browser per page: a background tab in a shared browser never paints, so its screenshots hang.
export async function openReel(html, w, h, onError = e => console.error('page error:', e.message)) {
  const browser = await puppeteer.launch({
    executablePath: chromePath(),
    headless: true,
    protocolTimeout: 120000,
    args: ['--force-device-scale-factor=1', '--hide-scrollbars', '--allow-file-access-from-files', '--font-render-hinting=none',
      '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows'],
  });
  const page = (await browser.pages())[0] || await browser.newPage();
  await page.setViewport({ width: w, height: h, deviceScaleFactor: 1 });
  page.on('pageerror', onError);
  // vo/narration.js is optional (absent when captions only); any other missing file is a real problem.
  page.on('requestfailed', r => { if (!r.url().endsWith('vo/narration.js')) console.error('request failed:', r.url().slice(-120)); });
  await page.goto(pathToFileURL(resolve(html)).href + '?render=1', { waitUntil: 'load' });
  await page.evaluate(() => window.ready);
  return page;
}
