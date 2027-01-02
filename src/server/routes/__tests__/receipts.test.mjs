/**
 * The Receipt button: looking sends nothing, sending reaches the customer, and
 * a receipt is marked as sent only when it was.
 *
 * Supabase is stubbed at fetch, so nothing is sent.
 *
 * Run with:  npx tsx src/server/routes/__tests__/receipts.test.mjs
 */

import assert from 'node:assert';

process.env.SUPABASE_URL = 'https://stub.supabase.co';
process.env.SUPABASE_ANON_KEY = 'stub-anon-key';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'stub-service-key';
delete process.env.BREVO_API_KEY;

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

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

const PAYMENT = {
  id: 'pay-1', tenant_id: 't1', verification_status: 'verified', conversation_id: 'c1',
  amount: 3200, currency: 'KES', verified_by: 'u1', receipt_sent_at: null,
};
let rows = {};
let db = [];
const reset = (extra = {}) => {
  db = [];
  rows = {
    tenant_users: [{ tenant_id: 't1', role: 'owner' }],
    payments: [PAYMENT],
    tenants: [{ business_name: 'Demo Shop', currency: 'KES' }],
    conversations: [{ id: 'c1', channel_type: 'webchat', customer_id: 'wc-1', customer_name: 'Jane' }],
    conversation_messages: [],
    ...extra,
  };
};

const realFetch = globalThis.fetch;
globalThis.fetch = async (input, init = {}) => {
  const url = new URL(String(input?.url ?? input));
  if (url.hostname === '127.0.0.1') return realFetch(input, init);
  if (url.pathname.endsWith('/auth/v1/user')) {
    return json({ id: 'u1', email: 'owner@example.com', email_confirmed_at: '2026-01-01T00:00:00Z' });
  }
  const table = url.pathname.split('/').pop();
  const method = init.method ?? 'GET';
  db.push({ method, table, body: init.body ? JSON.parse(init.body) : null });
  const out = rows[table] ?? [];
  const one = new Headers(init.headers).get('accept')?.includes('vnd.pgrst.object');
  if (method === 'POST') return json(one ? { id: 1 } : [{ id: 1 }], 201);
  return json(one ? (out[0] ?? null) : out);
};

const { default: express } = await import('express');
const { receiptsRouter } = await import('../receipts.ts');
const app = express();
app.use(express.json());
app.use('/api', receiptsRouter);
const server = app.listen(0, '127.0.0.1');
await new Promise((resolve) => server.once('listening', resolve));

const call = async (method) => {
  const res = await realFetch(`http://127.0.0.1:${server.address().port}/api/payments/pay-1/receipt`, {
    method, headers: { authorization: 'Bearer owner-token' },
  });
  return { status: res.status, body: await res.json() };
};
const writes = () => db.filter((r) => r.method !== 'GET' && r.table !== 'rpc');

await t('looking at a receipt sends and records nothing', async () => {
  reset();
  const res = await call('GET');
  assert.equal(res.status, 200);
  assert.match(res.body.html, /Demo Shop/);
  assert.deepEqual(writes(), []);
});

await t('sending puts the receipt in the chat and marks it sent', async () => {
  reset();
  const res = await call('POST');
  assert.equal(res.status, 200);
  assert.equal(res.body.delivery.sent, true);
  assert.equal(res.body.delivery.in_chat, true);
  const message = db.find((r) => r.table === 'conversation_messages' && r.method === 'POST');
  assert.match(message.body.body, /RECEIPT/);
  assert.ok(db.some((r) => r.table === 'payments' && r.method === 'PATCH' && r.body.receipt_sent_at));
  const log = db.find((r) => r.table === 'receipts' && r.method === 'POST');
  assert.equal(log.body.issued_by, 'u1');
  assert.equal(log.body.sent_in_chat, true);
});

await t('with nobody to send it to, it says why and is not marked sent', async () => {
  reset({ payments: [{ ...PAYMENT, conversation_id: null }], conversations: [] });
  const res = await call('POST');
  assert.equal(res.body.delivery.sent, false);
  assert.match(res.body.delivery.reason, /no conversation/i);
  assert.equal(db.some((r) => r.table === 'payments' && r.method === 'PATCH'), false);
});

await t('an unverified payment gets no receipt', async () => {
  reset({ payments: [{ ...PAYMENT, verification_status: 'unverified' }] });
  assert.equal((await call('GET')).status, 409);
  assert.equal((await call('POST')).status, 409);
  assert.deepEqual(writes(), []);
});

server.closeAllConnections();
server.close();
console.log(`\n${pass} passed, ${fail} failed`);
process.exitCode = fail ? 1 : 0;
