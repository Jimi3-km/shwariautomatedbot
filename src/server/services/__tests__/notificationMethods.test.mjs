/**
 * Every method is tried on its own, a push can be read by its browser, and an
 * opened "I have paid" link records nothing until the button is pressed.
 *
 * Supabase and the push service are stubbed at fetch, so nothing is sent.
 *
 * Run with:  npx tsx src/server/services/__tests__/notificationMethods.test.mjs
 */

import assert from 'node:assert';
import { createDecipheriv, createECDH, hkdfSync, randomBytes } from 'node:crypto';

process.env.SUPABASE_URL = 'https://stub.supabase.co';
process.env.SUPABASE_ANON_KEY = 'stub-anon-key';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'stub-service-key';
process.env.META_APP_SECRET = 'test-app-secret';
process.env.META_TOKEN_ENCRYPTION_KEY = 'a'.repeat(64);

let pass = 0;
let fail = 0;
async function t(name, fn) {
  try {
    await fn();
    pass++;
    console.log(`PASS  ${name}`);
  } catch (e) {
    fail++;
    console.log(`FAIL  ${name}\n      ${e.stack}`);
  }
}

const browser = createECDH('prime256v1');
const browserKey = browser.generateKeys();
const auth = randomBytes(16);
const sub = {
  endpoint: 'https://fcm.googleapis.com/fcm/send/abc',
  keys: { p256dh: browserKey.toString('base64url'), auth: auth.toString('base64url') },
};

function decrypt(body) {
  const salt = body.subarray(0, 16);
  const serverKey = body.subarray(21, 21 + body[20]);
  const sealed = body.subarray(21 + body[20]);
  const info = Buffer.concat([Buffer.from('WebPush: info\0'), browserKey, serverKey]);
  const ikm = Buffer.from(hkdfSync('sha256', browser.computeSecret(serverKey), auth, info, 32));
  const key = Buffer.from(hkdfSync('sha256', ikm, salt, 'Content-Encoding: aes128gcm\0', 16));
  const nonce = Buffer.from(hkdfSync('sha256', ikm, salt, 'Content-Encoding: nonce\0', 12));
  const d = createDecipheriv('aes-128-gcm', key, nonce);
  d.setAuthTag(sealed.subarray(sealed.length - 16));
  const plain = Buffer.concat([d.update(sealed.subarray(0, sealed.length - 16)), d.final()]);
  return plain.subarray(0, plain.length - 1).toString();
}

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

const tables = {
  tenants: [{ alert_kinds: null, alert_telegram: true }],
  push_subscriptions: [{ id: 's1', user_id: 'u1', endpoint: sub.endpoint, p256dh: sub.keys.p256dh, auth: sub.keys.auth }],
  tenant_users: [{ user_id: 'u1' }],
  push_keys: [],
  orders: [{ id: '11111111-1111-1111-1111-111111111111', tenant_id: 't1', order_ref: 'ORD-1', total: 500, currency: 'KES', customer_id: 'Jane' }],
  payments: [],
};
const inserted = { payments: [], notifications: [] };
const pushed = [];
let breakRecipients = false;

const realFetch = globalThis.fetch;
globalThis.fetch = async (input, init = {}) => {
  const url = new URL(String(input?.url ?? input));
  if (url.hostname === '127.0.0.1') return realFetch(input, init);
  if (url.hostname === 'fcm.googleapis.com') {
    pushed.push({ headers: init.headers, body: Buffer.from(init.body) });
    return new Response(null, { status: 201 });
  }
  const table = url.pathname.split('/').pop();
  if (table === 'notification_recipients' && breakRecipients) throw new Error('database down');
  const method = init.method ?? 'GET';
  const one = new Headers(init.headers).get('accept')?.includes('vnd.pgrst.object');
  if (method === 'POST') {
    const row = JSON.parse(init.body);
    (inserted[table] ??= []).push(row);
    (tables[table] ??= []).push(row);
    return json([], 201);
  }
  const rows = tables[table] ?? [];
  if (one) return rows.length ? json(rows[0]) : json({ code: 'PGRST116', details: 'The result contains 0 rows', message: 'none' }, 406);
  return json(rows);
};

const { encryptPayload, parseSubscription } = await import('../webPush.ts');
const { deliverAlert } = await import('../alerts.ts');

await t('a push can be decrypted by the browser it was made for', () => {
  assert.equal(decrypt(encryptPayload(sub, 'hello')), 'hello');
});

await t('a subscription pointing anywhere but a push service is refused', () => {
  assert.ok(parseSubscription(sub));
  assert.equal(parseSubscription({ ...sub, endpoint: 'https://evil.example.com/x' }), null);
  assert.equal(parseSubscription({ ...sub, endpoint: 'http://fcm.googleapis.com/x' }), null);
});

await t('one method failing does not stop the push', async () => {
  breakRecipients = true;
  const results = await deliverAlert('t1', 'new_booking', { title: 'New booking', body: 'Jane, 10:00', link: '/appointments' });
  breakRecipients = false;
  assert.equal(results.filter((r) => r.channel === 'push' && r.ok).length, 1);
  assert.match(pushed[0].headers.authorization, /^vapid t=[\w-]+\.[\w-]+\.[\w-]+, k=[\w-]+$/);
  assert.equal(JSON.parse(decrypt(pushed[0].body)).link, '/appointments');
});

const { default: express } = await import('express');
const { publicBookingRouter } = await import('../../routes/bookingWebsite.ts');
const app = express();
app.use('/api', publicBookingRouter);
const server = app.listen(0);
const link = `http://127.0.0.1:${server.address().port}/api/public/booking/shop/confirm-payment?order_id=11111111-1111-1111-1111-111111111111`;

await t('opening the "I have paid" link records nothing', async () => {
  const res = await realFetch(link);
  assert.equal(res.status, 200);
  assert.match(await res.text(), /method="post"/);
  assert.equal(inserted.payments.length, 0);
});

await t('pressing the button records one unverified claim, even twice', async () => {
  assert.equal((await realFetch(link, { method: 'POST' })).status, 200);
  assert.equal((await realFetch(link, { method: 'POST' })).status, 200);
  assert.equal(inserted.payments.length, 1);
  assert.equal('status' in inserted.payments[0], false);
  assert.equal('verification_status' in inserted.payments[0], false);
});

server.closeAllConnections();
server.close();
console.log(`\n${pass} passed, ${fail} failed`);
// Let Node finish on its own: process.exit() right after local requests can
// crash it on Windows (a libuv assertion while handles are still closing).
process.exitCode = fail ? 1 : 0;
