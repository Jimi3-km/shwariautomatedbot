/**
 * A calendar post going to TikTok: what it needs before it may be approved,
 * and that a post already started is asked after, never started again.
 *
 * TikTok and Supabase are stubbed at fetch, so nothing is sent anywhere.
 *
 * Run with:  npx tsx src/server/services/__tests__/tiktokPost.test.mjs
 */

import assert from 'node:assert';

process.env.SUPABASE_URL = 'https://stub.supabase.co';
process.env.SUPABASE_ANON_KEY = 'stub-anon-key';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'stub-service-key';
process.env.META_TOKEN_ENCRYPTION_KEY = 'a'.repeat(64);
process.env.TIKTOK_CLIENT_KEY = 'ck';
process.env.TIKTOK_CLIENT_SECRET = 'shh';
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

const p = await import('../tiktok/post.ts');
const { encryptToken } = await import('../meta/tokens.ts');
const { approvePosts } = await import('../marketing.ts');

const stored = 'https://x.supabase.co/storage/v1/object/public/post-media/t1/';
const choices = { privacy: 'SELF_ONLY', allowComment: true, allowDuet: true, allowStitch: false, ownBrand: false, paidPartnership: false };

let calls;
let statuses;
let rows;
function stub() {
  calls = [];
  statuses = ['PUBLISH_COMPLETE'];
  globalThis.fetch = async (input, init = {}) => {
    const url = new URL(String(input instanceof Request ? input.url : input));
    const method = init.method ?? (input instanceof Request ? input.method : 'GET');
    const json = (body) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
    calls.push({ method, path: url.pathname, body: typeof init.body === 'string' ? init.body : null });
    if (url.pathname.endsWith('/tiktok_connections')) {
      return json([{
        access_token_encrypted: encryptToken('access-1'), refresh_token_encrypted: encryptToken('refresh-1'),
        access_expires_at: new Date(Date.now() + 3_600_000).toISOString(),
        refresh_expires_at: new Date(Date.now() + 7_200_000).toISOString(),
      }]);
    }
    if (url.pathname.endsWith('/creator_info/query/')) {
      return json({ data: { privacy_level_options: ['SELF_ONLY'], duet_disabled: true }, error: { code: 'ok' } });
    }
    if (url.pathname.endsWith('/init/')) return json({ data: { publish_id: 'pub-1' }, error: { code: 'ok' } });
    if (url.pathname.endsWith('/status/fetch/')) {
      return json({ data: { status: statuses.shift() ?? 'PROCESSING_DOWNLOAD' }, error: { code: 'ok' } });
    }
    if (url.pathname.endsWith('/scheduled_posts')) return json(rows);
    return json([]);
  };
}
const inits = () => calls.filter((c) => c.path.endsWith('/init/'));

const video = {
  tenant_id: 't1', caption: 'Cakes', container_id: null, tiktok_choices: choices,
  media_url: `${stored}a.mp4`, media_type: 'video',
};

await t('no privacy chosen means no choices at all', async () => {
  assert.equal(p.cleanChoices({ allowComment: true }), null);
  assert.match(p.choicesProblem(null), /choose who can view/);
  assert.match(p.choicesProblem({ ...choices, paidPartnership: true }), /branded content/);
});

await t('PNG photos and video carousels are refused', async () => {
  assert.match(p.mediaProblem({ media_url: `${stored}a.png`, media_type: 'image' }), /JPEG/);
  assert.match(p.mediaProblem({ ...video, extra_media: [{ url: `${stored}b.jpg`, type: 'image' }] }), /carousel/);
  assert.equal(p.mediaProblem(video), null);
});

await t('a new video is started once, from our own domain, with what the account switched off left off', async () => {
  stub();
  const out = await p.sendToTikTok(video, 0);
  assert.equal(out.state, 'published');
  const sent = JSON.parse(inits()[0].body);
  assert.match(sent.source_info.video_url, /\/media\/t1\/a\.mp4$/);
  assert.equal(sent.post_info.disable_duet, true);
  assert.equal(sent.post_info.disable_comment, false);
});

await t('a post already started is only asked after', async () => {
  stub();
  const out = await p.sendToTikTok({ ...video, container_id: 'pub-1' }, 0);
  assert.equal(out.state, 'published');
  assert.equal(inits().length, 0);
});

await t('still processing after the wait keeps the publish id', async () => {
  stub();
  statuses = [];
  const out = await p.sendToTikTok(video, 20, 5);
  assert.deepEqual(out, { state: 'processing', publishId: 'pub-1' });
  assert.equal(inits().length, 1);
});

await t('a privacy the account no longer offers stops the post', async () => {
  stub();
  await assert.rejects(p.sendToTikTok({ ...video, tiktok_choices: { ...choices, privacy: 'PUBLIC_TO_EVERYONE' } }, 0), /choose again/);
  assert.equal(inits().length, 0);
});

await t('a TikTok post with no settings cannot be approved', async () => {
  stub();
  const id = '11111111-1111-1111-1111-111111111111';
  rows = [{ id, platform: 'tiktok', status: 'proposed', scheduled_for: new Date(Date.now() + 3_600_000).toISOString(), tiktok_choices: null }];
  const out = await approvePosts('t1', { ids: [id], by: 'u1' });
  assert.equal(out.approved.length, 0);
  assert.match(out.skipped[0].why, /choose who can view/);
  assert.equal(calls.filter((c) => c.method === 'PATCH').length, 0);
});

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
