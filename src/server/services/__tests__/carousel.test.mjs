/**
 * A carousel is one post: a container per slide, then one that lists them, on
 * Instagram; unpublished photos and then one post, on a Facebook Page.
 *
 * Meta is stubbed at fetch, so nothing is sent anywhere.
 *
 * Run with:  npx tsx src/server/services/__tests__/carousel.test.mjs
 */

import assert from 'node:assert';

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

const { publishToInstagram } = await import('../meta/instagramPublish.ts');
const { publishToFacebookPage } = await import('../meta/facebookPublish.ts');

let calls;
let status;
function reset() {
  calls = [];
  status = () => 'FINISHED';
  let made = 0;
  globalThis.fetch = async (input, init = {}) => {
    const url = new URL(String(input));
    const params = Object.fromEntries(init.body ?? url.searchParams);
    const path = url.pathname;
    calls.push({ method: init.method, path, params });
    const json = (body) => new Response(JSON.stringify(body), { status: 200 });
    if (init.method === 'POST') {
      if (path.endsWith('/media_publish') || path.endsWith('/feed')) return json({ id: 'post-1' });
      made++;
      return json({ id: `c${made}` });
    }
    if (params.fields?.startsWith('status_code')) return json({ status_code: status(path.split('/').pop()) });
    return json({ permalink: 'https://example.com/p/1', permalink_url: 'https://example.com/p/1' });
  };
}

const ig = {
  accessToken: 'tok', igUserId: 'ig1', caption: 'Three cakes', pollMs: 1, waitMs: 50,
  mediaUrl: 'https://x.test/1.jpg', mediaType: 'image',
  extra: [{ url: 'https://x.test/2.jpg', type: 'image' }, { url: 'https://x.test/3.mp4', type: 'video' }],
};
const posts = (suffix) => calls.filter((c) => c.method === 'POST' && c.path.endsWith(suffix));

await t('Instagram: one container per slide in order, then the carousel, published once', async () => {
  reset();
  const out = await publishToInstagram(ig);
  assert.equal(out.state, 'published');
  const made = posts('/media').map((c) => c.params);
  assert.equal(made.length, 4);
  assert.deepEqual(made[0], { is_carousel_item: 'true', image_url: 'https://x.test/1.jpg' });
  assert.equal(made[2].media_type, 'VIDEO');
  assert.equal(made[3].media_type, 'CAROUSEL');
  assert.equal(made[3].children, 'c1,c2,c3');
  assert.equal(made[3].caption, 'Three cakes');
  assert.equal(posts('/media_publish').length, 1);
  assert.equal(posts('/media_publish')[0].params.creation_id, 'c4');
});

await t('Instagram: a slide still processing is resumed, not uploaded again', async () => {
  reset();
  status = (id) => (id === 'c3' ? 'IN_PROGRESS' : 'FINISHED');
  const first = await publishToInstagram(ig);
  assert.deepEqual(first, { state: 'processing', containerId: 'slides:c1,c2,c3' });
  assert.equal(posts('/media_publish').length, 0);

  reset();
  const second = await publishToInstagram({ ...ig, containerId: first.containerId });
  assert.equal(second.state, 'published');
  assert.equal(posts('/media').length, 1);
  assert.equal(posts('/media')[0].params.children, 'c1,c2,c3');
});

// What Meta answers when a container it called FINISHED cannot be used yet.
const notReady = () => new Response(JSON.stringify({ error: {
  message: 'The media is not ready for publishing, please wait for a moment', code: 9007, error_subcode: 2207027,
} }), { status: 400 });
const refuseOnce = (matches) => {
  const meta = globalThis.fetch;
  let refused = false;
  globalThis.fetch = async (input, init = {}) => {
    if (!refused && matches(new URL(String(input)).pathname, Object.fromEntries(init.body ?? []))) {
      refused = true;
      return notReady();
    }
    return meta(input, init);
  };
};

await t('Instagram: "not ready" at publish keeps the container and publishes it next run', async () => {
  reset();
  refuseOnce((path) => path.endsWith('/media_publish'));
  const first = await publishToInstagram(ig);
  assert.deepEqual(first, { state: 'processing', containerId: 'c4' });

  reset();
  const second = await publishToInstagram({ ...ig, containerId: first.containerId });
  assert.equal(second.state, 'published');
  assert.equal(posts('/media').length, 0);
  assert.equal(posts('/media_publish')[0].params.creation_id, 'c4');
});

await t('Instagram: "not ready" when putting the carousel together keeps the slides', async () => {
  reset();
  refuseOnce((path, params) => params.media_type === 'CAROUSEL');
  assert.deepEqual(await publishToInstagram(ig), { state: 'processing', containerId: 'slides:c1,c2,c3' });
  assert.equal(posts('/media_publish').length, 0);
});

const fb = {
  accessToken: 'tok', pageId: 'page1', caption: 'Two cakes',
  mediaUrl: 'https://x.test/1.jpg', mediaType: 'image',
  extra: [{ url: 'https://x.test/2.jpg', type: 'image' }],
};

await t('Facebook: photos are uploaded unpublished, then posted together once', async () => {
  reset();
  const out = await publishToFacebookPage(fb);
  assert.equal(out.postId, 'post-1');
  assert.deepEqual(posts('/photos').map((c) => c.params.published), ['false', 'false']);
  const [feed] = posts('/feed');
  assert.equal(feed.params.message, 'Two cakes');
  assert.equal(feed.params['attached_media[0]'], '{"media_fbid":"c1"}');
  assert.equal(feed.params['attached_media[1]'], '{"media_fbid":"c2"}');
});

await t('Facebook: a failed photo upload says nothing was posted', async () => {
  reset();
  globalThis.fetch = async () => { throw new Error('timeout'); };
  await assert.rejects(publishToFacebookPage(fb), (e) => e.uncertain === false && /Nothing was posted/.test(e.userMessage));
});

await t('Facebook: a video among several items is refused before anything is sent', async () => {
  reset();
  await assert.rejects(publishToFacebookPage({ ...fb, extra: [{ url: 'https://x.test/v.mp4', type: 'video' }] }));
  assert.equal(calls.length, 0);
});

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
