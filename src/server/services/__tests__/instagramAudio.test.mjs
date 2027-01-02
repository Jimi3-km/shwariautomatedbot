/**
 * A song from Instagram's library: found and attached through the Facebook
 * connection, and only for the Instagram account the business posts to.
 *
 * Meta and Supabase are stubbed at fetch, so nothing is sent anywhere.
 *
 * Run with:  npx tsx src/server/services/__tests__/instagramAudio.test.mjs
 */

import assert from 'node:assert';
import { createHmac } from 'node:crypto';

const signed = createHmac('sha256', 'test-app-secret').update('page-token').digest('hex');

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

const { searchAudio, audioAccount, cleanAudio } = await import('../instagramAudio.ts');
const { publishToInstagram } = await import('../meta/instagramPublish.ts');
const { encryptToken } = await import('../meta/tokens.ts');
const { songToPosts } = await import('../marketing.ts');

let calls;
let linked;
let meta;
function reset() {
  calls = [];
  linked = { id: '1789', username: 'Shop.One' };
  meta = (url) => {
    if (url.pathname.endsWith('/ig_audio')) {
      return { data: [
        { audio_id: '55', title: 'Sunny', display_artist: 'A Band', duration_in_ms: 31000, download_url: 'https://cdn.test/a.mp3' },
        { audio_id: 'not-a-number', title: 'Dropped' },
      ] };
    }
    return { instagram_business_account: linked };
  };
  globalThis.fetch = async (input, init = {}) => {
    const url = new URL(String(input instanceof Request ? input.url : input));
    const params = Object.fromEntries(init.body instanceof URLSearchParams ? init.body : url.searchParams);
    const proof = url.searchParams.get('appsecret_proof');
    delete params.appsecret_proof;
    calls.push({ method: init.method ?? 'GET', host: url.host, path: url.pathname, params, proof });
    const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

    if (url.host === 'stub.supabase.co') {
      if (url.pathname.endsWith('/channels')) return json([{ id: 'ch1', channel_account_id: 'page1', display_name: 'Shop', status: 'active' }]);
      if (url.search.includes('instagram_username')) return json([{ instagram_username: 'shop.one' }]);
      return json([{ access_token_encrypted: encryptToken('page-token'), token_expires_at: null, scopes: [] }]);
    }
    if (init.method === 'POST') return json({ id: url.pathname.endsWith('/media_publish') ? 'post1' : 'c1' });
    if (params.fields?.startsWith('status_code')) return json({ status_code: 'FINISHED' });
    const body = meta(url);
    return json(body, body.error ? 400 : 200);
  };
}

await t('songs are searched on the Facebook host, for the Instagram account behind the Page', async () => {
  reset();
  const songs = await searchAudio('t1', ' sun ');
  assert.equal(songs.length, 1);
  assert.deepEqual([songs[0].audio_id, songs[0].title, songs[0].artist, songs[0].seconds], ['55', 'Sunny', 'A Band', 31]);
  const search = calls.find((c) => c.path.endsWith('/ig_audio'));
  assert.equal(search.host, 'graph.facebook.com');
  assert.deepEqual(search.params, { audio_type: 'music', user_id: '1789', search_query: 'sun' });
  assert.ok(calls.filter((c) => c.host === 'graph.facebook.com').every((c) => c.proof === signed), 'signed with the app secret');
});

await t('a Page linked to another Instagram account, or to none, is refused', async () => {
  reset();
  linked = { id: '9', username: 'someone.else' };
  await assert.rejects(audioAccount('t1'), /different Instagram account than @shop\.one/);
  linked = undefined;
  await assert.rejects(audioAccount('t1'), /Link your Instagram account/);
});

await t('a missing Meta permission is said in words the owner can act on', async () => {
  reset();
  meta = () => ({ error: { code: 10, message: 'Application does not have permission' } });
  await assert.rejects(searchAudio('t1', ''), /instagram_basic and instagram_content_publish/);
});

await t('the reel is published with the song, every call on the Facebook host', async () => {
  reset();
  const out = await publishToInstagram({
    accessToken: 'page-token', igUserId: '1789', caption: 'x', mediaType: 'video', mediaUrl: 'https://x.test/v.mp4',
    audioId: '55', graphUrl: 'https://graph.facebook.com/v25.0', pollMs: 1, waitMs: 50,
  });
  assert.equal(out.state, 'published');
  assert.ok(calls.every((c) => c.host === 'graph.facebook.com'));
  assert.ok(calls.every((c) => c.proof === signed), 'every call is signed');
  const made = calls.find((c) => c.method === 'POST' && c.path.endsWith('/media'));
  assert.equal(made.params.media_type, 'REELS');
  assert.deepEqual(JSON.parse(made.params.audio_configuration), { audio_id: '55' });
});

await t('without a song nothing changes: Instagram Login, and no audio', async () => {
  reset();
  await publishToInstagram({ accessToken: 'tok', igUserId: '1', caption: '', mediaType: 'video', mediaUrl: 'https://x.test/v.mp4', pollMs: 1, waitMs: 50 });
  assert.ok(calls.every((c) => c.host === 'graph.instagram.com'));
  assert.ok(calls.every((c) => c.params.audio_configuration === undefined));
  assert.ok(calls.every((c) => c.proof === null), "Instagram Login's calls are left as they were");
});

await t('a chosen song reaches the Instagram posts already on the calendar, and no others', async () => {
  reset();
  const writes = [];
  const stub = globalThis.fetch;
  globalThis.fetch = async (input, init = {}) => {
    const url = new URL(String(input instanceof Request ? input.url : input));
    if (url.pathname.endsWith('/scheduled_posts')) {
      writes.push({ method: init.method, query: decodeURIComponent(url.search), body: JSON.parse(init.body) });
      return new Response('[]', { status: 200, headers: { 'content-type': 'application/json' } });
    }
    return stub(input, init);
  };
  await songToPosts('t1', 'item1', { audio_id: '55', title: 'Sunny', artist: null });
  assert.equal(writes.length, 1);
  assert.equal(writes[0].method, 'PATCH');
  for (const part of ['tenant_id=eq.t1', 'content_item_id=eq.item1', 'platform=eq.instagram']) assert.ok(writes[0].query.includes(part), part);
  assert.ok(!/publish/.test(writes[0].query), 'posts going out or already out are left alone');
  assert.equal(writes[0].body.ig_audio.audio_id, '55');
  assert.equal(writes[0].body.container_id, null);
});

await t('only a real choice from the list is kept', async () => {
  assert.equal(cleanAudio(null), null);
  assert.deepEqual(cleanAudio({ audio_id: '55', title: ' Sunny ', preview: 'x' }), { audio_id: '55', title: 'Sunny', artist: null });
  assert.throws(() => cleanAudio({ audio_id: '5; drop', title: 'x' }), /from the list/);
});

console.log(`\n${pass} passed, ${fail} failed`);
process.exitCode = fail ? 1 : 0;
