/**
 * TikTok: a post is started once and then only asked about, and the login
 * calls keep the newest refresh token.
 *
 * TikTok is stubbed at fetch, so nothing is sent anywhere.
 *
 * Run with:  npx tsx src/server/services/__tests__/tiktok.test.mjs
 */

import assert from 'node:assert';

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

const { publishToTikTok, isWorthRetrying } = await import('../tiktok/publish.ts');
const { authorizeUrl, exchangeCode, refreshTokens } = await import('../tiktok/oauth.ts');

let calls;
/** Each answer is [status, body], or an Error to throw, keyed by the end of the path. */
function stub(answers) {
  calls = [];
  globalThis.fetch = async (input, init = {}) => {
    const url = new URL(String(input));
    const body = typeof init.body === 'string' ? JSON.parse(init.body) : Object.fromEntries(init.body ?? []);
    calls.push({ path: url.pathname, body });
    const key = Object.keys(answers).find((k) => url.pathname.endsWith(k));
    const answer = answers[key];
    if (answer instanceof Error) throw answer;
    return new Response(JSON.stringify(answer[1]), { status: answer[0] });
  };
}
const ok = (data) => [200, { data, error: { code: 'ok' } }];
const refused = (code, status = 403) => [status, { error: { code } }];

const choices = {
  privacy: 'SELF_ONLY', allowComment: true, allowDuet: false, allowStitch: false,
  ownBrand: false, paidPartnership: false,
};
const video = { accessToken: 'tok', caption: 'Three cakes', choices, media: { type: 'video', url: 'https://m.test/a.mp4' } };
const photo = { ...video, media: { type: 'photo', urls: ['https://m.test/1.jpg', 'https://m.test/2.jpg'] } };
const inits = () => calls.filter((c) => c.path.endsWith('/init/'));

await t('a video is started with exactly what the owner chose, then reported published', async () => {
  stub({ '/video/init/': ok({ publish_id: 'p1' }), '/status/fetch/': ok({ status: 'PUBLISH_COMPLETE', publicaly_available_post_id: [77] }) });
  assert.deepEqual(await publishToTikTok(video), { state: 'published', publishId: 'p1', postId: '77' });
  assert.deepEqual(calls[0].body.post_info, {
    privacy_level: 'SELF_ONLY', disable_comment: false, brand_organic_toggle: false,
    brand_content_toggle: false, title: 'Three cakes', disable_duet: true, disable_stitch: true,
  });
});

await t('photos go to the content endpoint as one direct post', async () => {
  stub({ '/content/init/': ok({ publish_id: 'p2' }), '/status/fetch/': ok({ status: 'PROCESSING_DOWNLOAD' }) });
  assert.deepEqual(await publishToTikTok(photo), { state: 'processing', publishId: 'p2' });
  assert.equal(calls[0].body.post_mode, 'DIRECT_POST');
  assert.deepEqual(calls[0].body.source_info.photo_images, photo.media.urls);
});

await t('with a publish_id nothing new is started', async () => {
  stub({ '/status/fetch/': ok({ status: 'PUBLISH_COMPLETE' }) });
  const out = await publishToTikTok({ ...video, publishId: 'p1' });
  assert.equal(out.state, 'published');
  assert.equal(out.postId, null);
  assert.equal(inits().length, 0);
});

await t('no answer to the start call is uncertain and not retried', async () => {
  for (const answer of [new Error('timeout'), [502, {}]]) {
    stub({ '/video/init/': answer });
    await assert.rejects(publishToTikTok(video), (e) => e.uncertain === true && e.retry === false);
  }
});

await t('a status check that fails leaves the post processing', async () => {
  stub({ '/status/fetch/': new Error('timeout') });
  assert.deepEqual(await publishToTikTok({ ...video, publishId: 'p1' }), { state: 'processing', publishId: 'p1' });
});

await t('a refusal is certain, and only passing faults are retried', async () => {
  stub({ '/video/init/': refused('rate_limit_exceeded', 429) });
  await assert.rejects(publishToTikTok(video), (e) => e.retry === true && e.uncertain === false);
  stub({ '/status/fetch/': ok({ status: 'FAILED', fail_reason: 'spam_risk' }) });
  await assert.rejects(publishToTikTok({ ...video, publishId: 'p1' }), (e) => e.retry === false && e.reason === 'spam_risk');
  assert.ok(isWorthRetrying('video_pull_failed'));
  assert.ok(!isWorthRetrying('spam_risk_too_many_posts'));
  assert.ok(!isWorthRetrying('auth_removed'));
});

const app = { clientKey: 'ck', clientSecret: 'shh', redirectUri: 'https://app.test/api/tiktok/callback' };

await t('the login address asks to post and carries the state, never the secret', async () => {
  const url = new URL(authorizeUrl(app, 'abc'));
  assert.equal(url.searchParams.get('scope'), 'user.info.basic,video.publish');
  assert.equal(url.searchParams.get('state'), 'abc');
  assert.ok(!url.href.includes('shh'));
});

await t('tokens come back with their expiry times and the new refresh token', async () => {
  const now = new Date('2026-12-30T00:00:00Z');
  stub({ '/oauth/token/': [200, { open_id: 'o1', access_token: 'a2', refresh_token: 'r2', expires_in: 3600, refresh_expires_in: 7200, scope: 'video.publish' }] });
  const out = await refreshTokens(app, 'r1', now);
  assert.equal(out.refreshToken, 'r2');
  assert.equal(out.accessExpiresAt.toISOString(), '2026-12-30T01:00:00.000Z');
  assert.equal(calls[0].body.grant_type, 'refresh_token');
});

await t('a refused code gives an error without the secret in it', async () => {
  stub({ '/oauth/token/': [400, { error: 'invalid_grant' }] });
  await assert.rejects(exchangeCode(app, 'bad'), (e) => /invalid_grant/.test(e.message) && !e.message.includes('shh'));
});

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
