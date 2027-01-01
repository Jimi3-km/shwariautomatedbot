/**
 * A post with music: the sound is put into the video file, and the result is a
 * new draft in the library.
 *
 * ffmpeg runs for real on small files it makes itself. Supabase is stubbed at
 * fetch, so nothing is stored or sent anywhere.
 *
 * Run with:  npx tsx src/server/services/__tests__/music.test.mjs
 */

import assert from 'node:assert';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.SUPABASE_URL = 'https://stub.supabase.co';
process.env.SUPABASE_ANON_KEY = 'stub-anon-key';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'stub-service-key';
process.env.META_APP_SECRET = 'test-app-secret';
process.env.META_TOKEN_ENCRYPTION_KEY = 'a'.repeat(64);
process.env.SHWARI_API_KEY = 'stub-model-key';

let pass = 0;
let fail = 0;
async function t(name, fn) {
  try {
    await fn();
    pass++;
    console.log(`PASS  ${name}`);
  } catch (e) {
    fail++;
    console.log(`FAIL  ${name}\n      ${e.message}`);
  }
}

const { renderWithMusic, ffmpegPath } = await import('../reelRender.ts');
const { addMusic, signTrackUpload, trackTitle } = await import('../music.ts');

const dir = mkdtempSync(path.join(os.tmpdir(), 'music-test-'));
const ffmpeg = (...args) => spawnSync(ffmpegPath(), ['-hide_banner', '-y', ...args], { encoding: 'utf8' });
function make(name, ...args) {
  const file = path.join(dir, name);
  const out = ffmpeg(...args, file);
  assert.equal(out.status, 0, out.stderr);
  return readFileSync(file);
}
function inspect(video) {
  const file = path.join(dir, 'check.mp4');
  writeFileSync(file, video);
  const log = ffmpeg('-i', file).stderr;
  // The loudness of the sound track, so a silent one does not pass.
  const volume = ffmpeg('-i', file, '-vn', '-af', 'volumedetect', '-f', 'null', '-').stderr;
  const m = /Duration: 00:00:(\d+\.\d+)/.exec(log);
  return { log, seconds: m ? Number(m[1]) : 0, peak: Number(/max_volume: (-?[\d.]+) dB/.exec(volume)?.[1] ?? -99) };
}

const photo = make('photo.jpg', '-f', 'lavfi', '-i', 'color=c=red:s=801x601', '-frames:v', '1');
const song = make('song.mp3', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=2');
const silentClip = make('clip.mp4', '-f', 'lavfi', '-i', 'color=c=blue:s=320x568:d=4:r=30', '-c:v', 'libx264', '-pix_fmt', 'yuv420p');

await t('a photo becomes a reel with audible sound, to Meta\'s specification', async () => {
  const out = await renderWithMusic({ media: photo, mediaType: 'image', track: song, trackExt: 'mp3', seconds: 6 });
  const got = inspect(out);
  assert.match(got.log, /Video: h264.*yuv420p.*800x600/);
  assert.match(got.log, /Audio: aac.*48000 Hz, stereo/);
  assert.ok(Math.abs(got.seconds - 6) < 0.2, `lasts ${got.seconds}s (a 2s track must repeat)`);
  assert.ok(got.peak > -30, `peak ${got.peak} dB`);
  assert.ok(out.indexOf('moov') < out.indexOf('mdat'), 'moov is at the front');
  assert.equal(out.indexOf('elst'), -1, 'no edit list');
});

await t('a video gets the track and keeps its own length and picture', async () => {
  const out = await renderWithMusic({ media: silentClip, mediaType: 'video', track: song, trackExt: 'mp3', keepSound: true });
  const got = inspect(out);
  assert.match(got.log, /Video: h264.*320x568/);
  assert.ok(Math.abs(got.seconds - 4) < 0.2, `lasts ${got.seconds}s`);
  assert.ok(got.peak > -30, `peak ${got.peak} dB`);
});

await t('keeping the video\'s own sound mixes the two', async () => {
  const talking = make('talking.mp4', '-f', 'lavfi', '-i', 'color=c=blue:s=320x568:d=3:r=30',
    '-f', 'lavfi', '-i', 'sine=frequency=880:duration=3', '-c:v', 'libx264', '-c:a', 'aac', '-shortest');
  const got = inspect(await renderWithMusic({ media: talking, mediaType: 'video', track: song, trackExt: 'mp3', keepSound: true }));
  assert.match(got.log, /Audio: aac/);
  assert.ok(Math.abs(got.seconds - 3) < 0.2);
});

await t('a file that is not music is refused', async () => {
  await assert.rejects(
    renderWithMusic({ media: photo, mediaType: 'image', track: Buffer.from('#EXTM3U\nhttp://x.test/a.ts\n'), trackExt: 'mp3' }),
    /could not be read/);
});

// ---------------------------------------------------------------------------

const TENANT = '11111111-1111-1111-1111-111111111111';
const ITEM = '22222222-2222-2222-2222-222222222222';
const TRACK = '33333333-3333-3333-3333-333333333333--Morning.mp3';
const item = {
  id: ITEM, tenant_id: TENANT, media_url: 'https://stub/x.jpg', media_path: `${TENANT}/x.jpg`, media_type: 'image',
  caption: 'Fresh today', product_id: null, service_id: null, about: 'Bread',
  platforms: ['instagram', 'tiktok'], status: 'approved', max_uses: 3,
};

let calls;
let row;
let insertFails;
function stub() {
  calls = [];
  row = item;
  insertFails = false;
  globalThis.fetch = async (input, init = {}) => {
    const url = new URL(String(input instanceof Request ? input.url : input));
    const method = init.method ?? (input instanceof Request ? input.method : 'GET');
    const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
    const p = decodeURIComponent(url.pathname);
    calls.push({ method, path: p, body: init.body });
    if (p.includes('/object/upload/sign/')) return json({ url: '/object/upload/sign/post-media/x?token=abc' });
    if (p.includes('/storage/v1/object/')) {
      if (method === 'GET') return new Response(p.endsWith('.mp3') ? song : photo);
      return json({ Key: 'ok' });
    }
    if (p.endsWith('/content_items')) {
      if (method === 'GET') return json(row ? [row] : []);
      if (insertFails) return json({ message: 'nope' }, 400);
      return json([{ id: 'new', ...JSON.parse(init.body) }], 201);
    }
    return json([]);
  };
}
const uploads = () => calls.filter((c) => c.method === 'POST' && c.path.includes('/object/post-media/'));
const options = { track: TRACK, seconds: 5, userId: 'u1' };

await t('the music version is a new draft video; the original is not touched', async () => {
  stub();
  const out = await addMusic(TENANT, ITEM, options);
  assert.equal(out.media_type, 'video');
  assert.equal(out.status, 'draft');
  assert.equal(out.caption, 'Fresh today');
  assert.deepEqual(out.platforms, ['instagram']);
  assert.match(out.media_path, new RegExp(`^${TENANT}/[0-9a-f-]{36}\\.mp4$`));
  assert.equal(uploads().length, 1);
  assert.equal(calls.filter((c) => c.path.endsWith('/content_items') && c.method === 'PATCH').length, 0);
  assert.ok(calls.some((c) => c.path.endsWith(`/post-media/${TENANT}/music/${TRACK}`)), 'reads the business\'s own track');
});

const carousel = {
  ...item,
  platforms: ['instagram', 'facebook'],
  extra_media: [2, 3, 4].map((n) => ({ url: `https://x/${n}.jpg`, path: `${TENANT}/${n}.jpg`, type: 'image' })),
};

await t('a carousel stays a carousel, every slide a video with the track, for Instagram only', async () => {
  stub();
  row = carousel;
  const out = await addMusic(TENANT, ITEM, options);
  assert.equal(out.media_type, 'video');
  assert.equal(out.extra_media.length, 3);
  assert.ok(out.extra_media.every((m) => m.type === 'video' && m.path.endsWith('.mp4')));
  assert.equal(new Set([out.media_path, ...out.extra_media.map((m) => m.path)]).size, 4);
  assert.equal(uploads().length, 4);
  assert.deepEqual(out.platforms, ['instagram']);
  assert.equal(out.status, 'draft');
});

await t('when one slide fails, the videos already stored are removed', async () => {
  stub();
  row = carousel;
  const working = globalThis.fetch;
  let stored = 0;
  globalThis.fetch = async (input, init = {}) => {
    const url = String(input instanceof Request ? input.url : input);
    if (init.method === 'POST' && url.includes('/object/post-media/') && ++stored === 3) {
      return new Response(JSON.stringify({ message: 'full' }), { status: 400 });
    }
    return working(input, init);
  };
  await assert.rejects(addMusic(TENANT, ITEM, options), /could not be stored/);
  assert.ok(calls.some((c) => c.method === 'DELETE' && c.path.includes('/object/post-media')));
  assert.equal(calls.filter((c) => c.method === 'POST' && c.path.endsWith('/content_items')).length, 0);
});

await t('another business\'s file and a made-up track name are refused before any work', async () => {
  stub();
  row = { ...carousel, extra_media: [{ url: 'https://x/2.jpg', path: 'someone-else/2.jpg', type: 'image' }] };
  await assert.rejects(addMusic(TENANT, ITEM, options), /no stored file/);
  row = { ...item, media_path: 'someone-else/x.jpg' };
  await assert.rejects(addMusic(TENANT, ITEM, options), /no stored file/);
  await assert.rejects(addMusic(TENANT, ITEM, { ...options, track: '../../other/music/a.mp3' }), /Choose a track/);
  row = null;
  await assert.rejects(addMusic(TENANT, ITEM, options), /could not be found/);
  assert.equal(uploads().length, 0);
});

await t('a video that cannot be saved is removed again', async () => {
  stub();
  insertFails = true;
  await assert.rejects(addMusic(TENANT, ITEM, options), /could not be saved/);
  assert.ok(calls.some((c) => c.method === 'DELETE' && c.path.includes('/object/post-media')));
});

await t('a track is filed under the business, by its title, and only as audio', async () => {
  stub();
  const out = await signTrackUpload(TENANT, '../My Song (final).mp3', 'audio/mpeg');
  assert.match(out.path, new RegExp(`^${TENANT}/music/[0-9a-f-]{36}--My Song final\\.mp3$`));
  assert.equal(trackTitle('???'), 'Track');
  await assert.rejects(signTrackUpload(TENANT, 'x.exe', 'application/octet-stream'), /MP3, M4A or WAV/);
});

rmSync(dir, { recursive: true, force: true });
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
