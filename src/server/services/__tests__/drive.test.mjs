/**
 * Files kept in a business's Drive: their addresses, the temporary copy made to
 * publish one, and the back-up once it is out.
 *
 * Google and Supabase are stubbed at fetch, so nothing is sent anywhere.
 *
 * Run with:  npx tsx src/server/services/__tests__/drive.test.mjs
 */

import assert from 'node:assert';

process.env.SUPABASE_URL = 'https://stub.supabase.co';
process.env.SUPABASE_ANON_KEY = 'stub-anon-key';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'stub-service-key';
process.env.META_TOKEN_ENCRYPTION_KEY = 'a'.repeat(64);
process.env.GOOGLE_OAUTH_CLIENT_ID = 'cid';
process.env.GOOGLE_OAUTH_CLIENT_SECRET = 'shh';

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

const d = await import('../google/drive.ts');
const { encryptToken } = await import('../meta/tokens.ts');

const TENANT = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';
const FILE = 'drivefile_0123456789';
const url = d.mediaUrl(TENANT, FILE, 'jpg');

let calls;
let waiting;
function stub() {
  calls = [];
  waiting = [];
  globalThis.fetch = async (input, init = {}) => {
    const req = input instanceof Request ? input : null;
    const u = new URL(String(req ? req.url : input));
    const method = (init.method ?? req?.method ?? 'GET').toUpperCase();
    calls.push({ method, u, body: init.body });
    const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
    if (u.pathname.endsWith('/drive_connections')) {
      return json([{ tenant_id: TENANT, refresh_token_encrypted: encryptToken('r'), folder_id: 'root1', posted_folder_id: 'posted1', status: 'active' }]);
    }
    if (u.host === 'oauth2.googleapis.com') return json({ access_token: 'at', expires_in: 3600 });
    if (u.host === 'www.googleapis.com') return method === 'GET' ? new Response('bytes') : json({ id: FILE });
    if (u.pathname.endsWith('/scheduled_posts')) return json(waiting);
    if (method === 'HEAD') return new Response(null, { status: 404 });
    return json({});
  };
}

const post = (extra = {}) => ({ id: 'p1', tenant_id: TENANT, media_url: url, content_item_id: 'c1', caption: 'Hello', ...extra });

await t('a Drive address names its business and file', async () => {
  assert.deepEqual(d.parseDriveUrl(url), { tenantId: TENANT, fileId: FILE, ext: 'jpg' });
  assert.equal(d.parseDriveUrl('https://stub.supabase.co/storage/v1/object/public/post-media/a.jpg'), null);
  assert.notEqual(d.mediaSignature(TENANT, FILE), d.mediaSignature(OTHER, FILE));
});

await t('a post with no Drive file is left alone', async () => {
  stub();
  const plain = post({ media_url: 'https://example.com/a.jpg' });
  assert.equal(await d.stageForPublish(plain), plain);
  assert.equal(calls.length, 0);
});

await t('a Drive file is copied to a temporary public address for posting', async () => {
  stub();
  const staged = await d.stageForPublish(post());
  assert.ok(staged.media_url.endsWith(`/post-media/tmp/${TENANT}/p1/${FILE}.jpg`), staged.media_url);
  assert.ok(calls.some((c) => c.method === 'POST' && c.u.pathname.includes('/storage/v1/object/post-media/tmp/')));
});

await t("another business's file is never posted", async () => {
  stub();
  await assert.rejects(d.stageForPublish(post({ media_url: d.mediaUrl(OTHER, FILE, 'jpg') })), /does not belong/);
});

await t('once posted, the file moves to Posted and the item leaves the library', async () => {
  stub();
  await d.backUpPosted(post());
  const moved = calls.find((c) => c.method === 'PATCH' && c.u.host === 'www.googleapis.com');
  assert.equal(moved.u.searchParams.get('addParents'), 'posted1');
  assert.ok(calls.some((c) => c.method === 'PATCH' && c.u.pathname.endsWith('/content_items')));
});

await t('a file another post is waiting for stays where it is', async () => {
  stub();
  waiting = [{ id: 'p2' }];
  await d.backUpPosted(post());
  assert.ok(!calls.some((c) => c.method === 'PATCH'));
});

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
