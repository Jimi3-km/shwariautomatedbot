/**
 * Connecting TikTok: the signed state, and what gets stored.
 *
 * TikTok and Supabase are stubbed at fetch, so nothing is sent anywhere.
 *
 * Run with:  npx tsx src/server/services/__tests__/tiktokConnect.test.mjs
 */

import assert from 'node:assert';

process.env.SUPABASE_URL = 'https://stub.supabase.co';
process.env.SUPABASE_ANON_KEY = 'stub-anon-key';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'stub-service-key';
process.env.META_TOKEN_ENCRYPTION_KEY = 'a'.repeat(64);
process.env.TIKTOK_CLIENT_KEY = 'ck';
process.env.TIKTOK_CLIENT_SECRET = 'shh';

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

const c = await import('../tiktok/connection.ts');

let saved;
function stub(scope) {
  saved = null;
  globalThis.fetch = async (input, init = {}) => {
    const url = new URL(String(input instanceof Request ? input.url : input));
    const json = (body) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
    if (url.pathname.endsWith('/oauth/token/')) {
      return json({ open_id: 'o1', access_token: 'access-1', refresh_token: 'refresh-1', expires_in: 3600, refresh_expires_in: 7200, scope });
    }
    if (url.pathname.endsWith('/creator_info/query/')) return json({ data: { creator_nickname: 'Cake Shop' }, error: { code: 'ok' } });
    saved = JSON.parse(init.body);
    return json([]);
  };
}

await t('a state comes back only if it is untouched', async () => {
  const state = c.createState({ tenantId: 't1', userId: 'u1', returnTo: 'https://app.test' });
  assert.equal(c.readState(state).tenantId, 't1');
  const [payload, mac] = state.split('.');
  const forged = Buffer.from(JSON.stringify({ tenantId: 't2', userId: 'u1', issued: Date.now() })).toString('base64url');
  assert.equal(c.readState(`${forged}.${mac}`), null);
  assert.equal(c.readState(payload), null);
});

await t('tokens are stored encrypted, with the account name', async () => {
  stub('user.info.basic,video.publish');
  assert.deepEqual(await c.completeConnection({ tenantId: 't1', userId: 'u1', code: 'x' }), { nickname: 'Cake Shop' });
  const text = JSON.stringify(saved);
  assert.ok(!text.includes('access-1') && !text.includes('refresh-1'));
  assert.ok(text.includes('"tenant_id":"t1"'));
});

await t('nothing is stored when posting was not allowed', async () => {
  stub('user.info.basic');
  await assert.rejects(c.completeConnection({ tenantId: 't1', userId: 'u1', code: 'x' }), /did not allow posting/);
  assert.equal(saved, null);
});

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
