/**
 * The reel agent's own Instagram login.
 *
 * It must turn on messages for the one named account only, and must leave
 * every business's Instagram connection alone.
 *
 * Run with:  npx tsx src/server/routes/__tests__/reelLogin.test.mjs
 */

import assert from 'node:assert';
import express from 'express';

Object.assign(process.env, {
  META_APP_SECRET: 'app-secret',
  INSTAGRAM_CLIENT_ID: 'ig-client',
  INSTAGRAM_CLIENT_SECRET: 'ig-secret',
  INSTAGRAM_CONNECT_REDIRECT_URI: 'https://shop.example/api/channels/oauth/instagram/callback',
  INSTAGRAM_COMMENTS: 'true',
});

const { reelLoginRouter } = await import('../reelLogin.ts');
const { createOAuthState } = await import('../../services/meta/oauthState.ts');

const app = express();
app.use('/api', reelLoginRouter);
app.get('/api/channels/oauth/instagram/callback', (_req, res) => res.send('business callback'));
const server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
const base = `http://127.0.0.1:${server.address().port}/api`;

const realFetch = globalThis.fetch;
let calls = [];
let profile;
let subscribeOk;
console.error = () => {};
globalThis.fetch = async (url, init) => {
  const u = new URL(String(url));
  calls.push({ path: u.pathname, query: u.searchParams });
  const reply = (body, status = 200) => new Response(JSON.stringify(body), { status });
  if (u.pathname === '/oauth/access_token') return reply({ data: [{ access_token: 'short-token', user_id: 'app-scoped' }] });
  if (u.pathname === '/access_token') return reply({ access_token: 'long-token', expires_in: 5184000 });
  if (u.pathname === '/me') return reply(profile);
  if (u.pathname === '/me/subscribed_apps' && init?.method === 'POST') {
    return subscribeOk ? reply({ success: true }) : reply({ error: { message: 'refused', code: 10 } }, 400);
  }
  throw new Error(`unexpected call: ${u.pathname}`);
};

const get = (path) => realFetch(`${base}${path}`, { redirect: 'manual' });
const callback = (provider, extra = '&code=abc') =>
  get(`/channels/oauth/instagram/callback?state=${encodeURIComponent(createOAuthState({ provider, tenantId: 'none', userId: 'none' }))}${extra}`);
const subscribed = () => calls.filter((c) => c.path === '/me/subscribed_apps');

let pass = 0;
let fail = 0;
async function t(name, fn) {
  calls = [];
  subscribeOk = true;
  profile = { id: 'app-scoped', user_id: '17840000000000001', username: 'reel_agent', account_type: 'BUSINESS' };
  process.env.REEL_AGENT_USERNAME = '@Reel_Agent';
  try { await fn(); pass++; console.log(`PASS  ${name}`); }
  catch (e) { fail++; console.log(`FAIL  ${name}\n      ${e.message}`); }
}

await t('is off without a username', async () => {
  delete process.env.REEL_AGENT_USERNAME;
  assert.equal((await get('/reels/connect')).status, 404);
  assert.equal((await callback('reels')).status, 404);
  assert.equal(calls.length, 0);
});

await t('asks Instagram for the account and its messages only', async () => {
  const res = await get('/reels/connect');
  assert.equal(res.status, 302);
  const to = new URL(res.headers.get('location'));
  assert.equal(to.hostname, 'www.instagram.com');
  assert.equal(to.searchParams.get('scope'), 'instagram_business_basic,instagram_business_manage_messages');
  assert.equal(to.searchParams.get('redirect_uri'), process.env.INSTAGRAM_CONNECT_REDIRECT_URI);
});

await t('turns on messages and shows the professional account id', async () => {
  const res = await callback('reels');
  const html = await res.text();
  assert.equal(res.status, 200);
  assert.ok(html.includes('17840000000000001'));
  assert.ok(!/app-scoped|short-token|long-token/.test(html));
  assert.equal(subscribed().length, 1);
  assert.equal(subscribed()[0].query.get('subscribed_fields'), 'messages');
});

await t('refuses any other account and turns nothing on', async () => {
  profile.username = 'some_shop';
  const res = await callback('reels');
  assert.equal(res.status, 403);
  assert.ok(!(await res.text()).includes('17840000000000001'));
  assert.equal(subscribed().length, 0);
});

await t('does not show an id that would never match a message', async () => {
  delete profile.user_id;
  assert.equal((await callback('reels')).status, 502);
  assert.equal(subscribed().length, 0);
});

await t('says so when messages could not be turned on', async () => {
  subscribeOk = false;
  assert.equal((await callback('reels')).status, 502);
});

await t('a cancelled sign-in calls nothing', async () => {
  assert.equal((await callback('reels', '&error=access_denied')).status, 400);
  assert.equal(calls.length, 0);
});

await t('leaves business connections and bad states to the business callback', async () => {
  for (const res of [
    await callback('instagram'),
    await get('/channels/oauth/instagram/callback?code=abc'),
    await get('/channels/oauth/instagram/callback?code=abc&state=forged.state'),
  ]) assert.equal(await res.text(), 'business callback');
  assert.equal(calls.length, 0);
});

server.closeAllConnections();
server.close();
console.log(`\n${pass} passed, ${fail} failed`);
// Let Node finish on its own: process.exit() right after local requests can
// crash it on Windows (a libuv assertion while handles are still closing).
process.exitCode = fail ? 1 : 0;
