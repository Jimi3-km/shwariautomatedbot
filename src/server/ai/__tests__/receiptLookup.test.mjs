/**
 * A customer asking for a receipt: the payments on record are found, only their
 * own, and with more than one the agent is told to ask which.
 *
 * Supabase is stubbed at fetch, so nothing is sent.
 *
 * Run with:  npx tsx src/server/ai/__tests__/receiptLookup.test.mjs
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

const json = (body) => new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } });

const pay = (id, extra) => ({
  id, tenant_id: 't1', lead_id: 7, customer_id: null, conversation_id: null, verification_status: 'verified',
  amount: 1000, currency: 'KES', transaction_code: id.toUpperCase(), created_at: '2026-12-01T10:00:00Z',
  verified_at: '2026-12-01T11:00:00Z', ...extra,
});

let payments = [];
let db = [];

// Enough of PostgREST to apply the filters, so a wrong filter shows.
globalThis.fetch = async (input, init = {}) => {
  const url = new URL(String(input?.url ?? input));
  const table = url.pathname.split('/').pop();
  const method = init.method ?? 'GET';
  db.push({ method, table, body: init.body ? JSON.parse(init.body) : null });
  const rows = {
    payments,
    conversations: [
      { id: 'c1', tenant_id: 't1', lead_id: 7, customer_id: 'wa-me', customer_name: 'Jane', channel_type: 'webchat' },
      { id: 'c-old', tenant_id: 't1', lead_id: 7, customer_id: 'tg-me', customer_name: 'Jane', channel_type: 'webchat' },
    ],
    tenants: [{ id: 't1', business_name: 'Demo Shop', currency: 'KES' }],
  }[table] ?? [];
  const out = rows.filter((row) => [...url.searchParams].every(([column, filter]) => {
    if (filter === 'is.null') return row[column] === null;
    if (filter.startsWith('eq.') && column in row) return String(row[column]) === filter.slice(3);
    return true;
  }));
  const one = new Headers(init.headers).get('accept')?.includes('vnd.pgrst.object');
  if (method === 'POST') return json(one ? { id: 1 } : [{ id: 1 }]);
  return json(one ? (out[0] ?? null) : out);
};

const { runTool } = await import('../tools/types.js');
const { TOOLS } = await import('../tools/index.js');
const { AGENT_BLUEPRINTS } = await import('../roles.js');

const ctx = () => ({
  tenantId: 't1', userId: null, agentRole: 'orders', conversationId: 'c1', timezone: 'Africa/Nairobi',
  allowedTools: AGENT_BLUEPRINTS.orders.tools, turn: { done: new Map() },
});
const call = async (name, args = {}) => {
  db = [];
  const out = await runTool(TOOLS, name, JSON.stringify(args), ctx());
  assert.equal(out.ok, true, JSON.stringify(out.payload));
  return out.payload;
};
const sentIn = () => db.filter((r) => r.table === 'conversation_messages' && r.method === 'POST').map((r) => r.body);

const OTHERS = [
  pay('theirs', { lead_id: 99 }),
  pay('theirs-in-my-chat', { lead_id: 99, conversation_id: 'c1', customer_id: 'wa-me' }),
  pay('stranger', { lead_id: null, conversation_id: 'c9', customer_id: 'wa-other' }),
];

await t('the history lists this customer\'s payments, including claims not yet checked', async () => {
  payments = [pay('mine'), pay('claimed', { verification_status: 'unverified', verified_at: null }), ...OTHERS];
  const out = await call('get_customer_history');
  assert.deepEqual(out.payments.map((p) => p.reference).sort(), ['CLAIMED', 'MINE']);
  assert.match(out.payments.find((p) => p.reference === 'CLAIMED').status, /awaiting/);
});

await t('one verified payment is sent, in the conversation it was asked in', async () => {
  payments = [pay('mine', { conversation_id: 'c-old' }), ...OTHERS];
  const out = await call('resend_receipt');
  assert.equal(out.resent, true);
  assert.equal(sentIn().length, 1);
  assert.equal(sentIn()[0].conversation_id, 'c1');
});

await t('a payment with no customer record yet is found by its conversation', async () => {
  payments = [pay('early', { lead_id: null, conversation_id: 'c1' }), ...OTHERS];
  const out = await call('resend_receipt');
  assert.equal(out.sent_for.reference, 'EARLY');
});

await t('with several, nothing is sent until they say which', async () => {
  payments = [pay('first'), pay('second', { amount: 2500 }), ...OTHERS];
  const ask = await call('resend_receipt');
  assert.equal(ask.resent, false);
  assert.deepEqual(ask.choose.map((p) => p.reference).sort(), ['FIRST', 'SECOND']);
  assert.equal(sentIn().length, 0);

  const chosen = await call('resend_receipt', { payment: 'second' });
  assert.equal(chosen.sent_for.amount, 2500);
  assert.equal(sentIn()[0].extracted.payment_id, 'second');
});

await t('naming someone else\'s payment or reference sends nothing', async () => {
  payments = [pay('mine'), ...OTHERS];
  for (const payment of ['theirs', 'THEIRS', 'theirs-in-my-chat', 'stranger']) {
    const out = await call('resend_receipt', { payment, lead_id: 99 });
    assert.equal(out.resent, false, payment);
    assert.deepEqual(out.choose.map((p) => p.reference), ['MINE']);
    assert.equal(sentIn().length, 0);
  }
});

console.log(`\n${pass} passed, ${fail} failed`);
process.exitCode = fail ? 1 : 0;
