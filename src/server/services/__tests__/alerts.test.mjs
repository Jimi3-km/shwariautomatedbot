/**
 * Alerts report "delivered" only when WhatsApp's delivery receipt says so.
 *
 * Supabase and Meta are stubbed at fetch, so nothing is sent anywhere.
 *
 * Run with:  npx tsx src/server/services/__tests__/alerts.test.mjs
 */

import assert from 'node:assert';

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
    console.log(`FAIL  ${name}\n      ${e.message}`);
  }
}

const { encryptToken } = await import('../meta/tokens.ts');
const { deliverAlert, recordAlertReceipts } = await import('../alerts.ts');
const { parseWhatsAppReceipts } = await import('../../channels/meta/parsers.ts');

const PHONE = '254700000001';
let row;
/** What Meta does after accepting: nothing, or a receipt. */
let receipt = null;
let refuse = null;

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

globalThis.fetch = async (input, init = {}) => {
  const url = new URL(String(input?.url ?? input));
  if (url.hostname === 'graph.facebook.com') {
    if (url.pathname.endsWith('/messages')) {
      if (refuse) return json({ error: { message: 'refused', code: refuse } }, 400);
      if (receipt) setTimeout(() => recordAlertReceipts('t1', [receipt]), 5);
      return json({ messages: [{ id: 'wamid.1' }] });
    }
    return json({});
  }
  const table = url.pathname.split('/').pop();
  if (table === 'notification_recipients') {
    if (init.method === 'PATCH') {
      Object.assign(row, JSON.parse(init.body));
      return json([]);
    }
    return json([{ ...row }]);
  }
  if (table === 'meta_tokens') {
    return json([{
      access_token_encrypted: encryptToken('token'), access_token: encryptToken('token'),
      phone_number_id: '111', whatsapp_business_account_id: '222', platform: 'whatsapp', tenant_id: 't1',
    }]);
  }
  // No conversation row read fails open, which sends an ordinary message.
  if (table === 'conversations') return json({ message: 'unavailable' }, 500);
  return json([]);
};

const send = async (waitMs = 60) => {
  row = { id: 'r1', channel: 'whatsapp', address: PHONE, label: null, active: true, last_sent_at: null, last_error: null };
  const results = await deliverAlert('t1', 'test', { title: 'Test alert' }, { force: true, confirmMs: waitMs });
  return results[0];
};

await t('accepted with no receipt is not reported as delivered', async () => {
  receipt = null; refuse = null;
  const r = await send();
  assert.equal(r.ok, false);
  assert.equal(r.pending, true);
  assert.equal(row.last_sent_at, null);
});

await t('a delivered receipt confirms it', async () => {
  receipt = { recipient: PHONE, status: 'delivered' };
  const r = await send(500);
  assert.equal(r.ok, true);
  assert.equal(r.pending, false);
  assert.ok(row.last_sent_at);
});

await t('a failed receipt gives the reason and what to do', async () => {
  receipt = { recipient: PHONE, status: 'failed', code: '131042' };
  const r = await send(500);
  assert.equal(r.ok, false);
  assert.equal(r.pending, false);
  assert.match(r.reason, /payment method/);
  assert.match(row.last_error, /payment method/);
});

await t('a refusal at send time is explained', async () => {
  receipt = null; refuse = 131047;
  const r = await send();
  assert.equal(r.ok, false);
  assert.match(r.reason, /last 24 hours/);
});

await t('receipts are read from the webhook body', () => {
  const [out] = parseWhatsAppReceipts({
    object: 'whatsapp_business_account',
    entry: [{ changes: [{ value: {
      metadata: { phone_number_id: '111' },
      statuses: [{ recipient_id: PHONE, status: 'failed', errors: [{ code: 131026, title: 'Undeliverable' }] }],
    } }] }],
  });
  assert.equal(out.accountId, '111');
  assert.deepEqual(out.receipts[0], { recipient: PHONE, status: 'failed', code: '131026', detail: 'Undeliverable' });
});

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
