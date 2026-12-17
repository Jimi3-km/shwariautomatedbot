/**
 * Online payments: the business's share goes to its own sub-account.
 *
 * Run with:  npx tsx src/server/services/__tests__/collect.test.mjs
 */
import assert from 'node:assert';

process.env.SUPABASE_URL ||= 'http://127.0.0.1:1';
process.env.SUPABASE_SERVICE_ROLE_KEY ||= 'test';
process.env.PAYSTACK_SECRET_KEY = 'test-paystack-secret';
const { openCheckout, connectAccount } = await import('../collect.ts');

let pass = 0;
let fail = 0;
async function t(name, fn) {
  try { await fn(); pass++; console.log(`PASS  ${name}`); }
  catch (e) { fail++; console.log(`FAIL  ${name}\n      ${e.message}`); }
}

const ID = '11111111-1111-1111-1111-111111111111';
function world(rows) {
  const sent = [];
  globalThis.fetch = async (url, init) => {
    const body = init?.body ? JSON.parse(init.body) : null;
    sent.push({ url: String(url), body });
    const data = String(url).includes('/bank?')
      ? [{ code: 'MPESA', name: 'M-PESA' }, { code: 'MPPAYBILL', name: 'Paybill' }]
      : { authorization_url: 'https://checkout.test/x', subaccount_code: 'ACCT_1' };
    return new Response(JSON.stringify({ status: true, data }));
  };
  const db = {
    from(table) {
      const q = {
        select: () => q, eq: () => q, limit: async () => ({ data: [] }),
        maybeSingle: async () => ({ data: rows[table] ?? null }),
        insert: async () => ({ error: null }),
        upsert: async () => ({ error: null }),
      };
      return q;
    },
  };
  return { db, sent };
}

const order = { id: ID, tenant_id: 't1', total: 1200, currency: 'KES', status: 'pending', payment_status: 'unpaid' };

await t('checkout sends the money to the sub-account, which pays the fee', async () => {
  const { db, sent } = world({ orders: order, tenants: { currency: 'KES' }, payout_accounts: { subaccount_code: 'ACCT_1' } });
  assert.deepEqual(await openCheckout('order', ID, db), { url: 'https://checkout.test/x' });
  assert.equal(sent[0].body.subaccount, 'ACCT_1');
  assert.equal(sent[0].body.bearer, 'subaccount');
  assert.equal(sent[0].body.amount, 120000);
});

await t('no payout details, no checkout', async () => {
  const { db, sent } = world({ orders: order, tenants: { currency: 'KES' } });
  assert.ok((await openCheckout('order', ID, db)).error);
  assert.equal(sent.length, 0);
});

await t('a bad number or a paybill is refused before anything is created', async () => {
  const { db, sent } = world({});
  const input = { tenantId: 't1', userId: 'u1', businessName: 'Salon', bankCode: 'MPESA', accountNumber: 'abc' };
  await assert.rejects(connectAccount(input, db));
  await assert.rejects(connectAccount({ ...input, accountNumber: '254700000000', bankCode: 'MPPAYBILL' }, db));
  assert.ok(!sent.some((s) => s.url.includes('/subaccount')));
});

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
