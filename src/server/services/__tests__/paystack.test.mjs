/**
 * Prepaid credit: money is added once, only for what Paystack itself confirms.
 *
 * Run with:  npx tsx src/server/services/__tests__/paystack.test.mjs
 */
import assert from 'node:assert';
import crypto from 'node:crypto';

process.env.PAYSTACK_SECRET_KEY = 'test-paystack-secret';
const { settleTopup, validSignature, billingCurrency } = await import('../paystack.ts');

let pass = 0;
let fail = 0;
async function t(name, fn) {
  try { await fn(); pass++; console.log(`PASS  ${name}`); }
  catch (e) { fail++; console.log(`FAIL  ${name}\n      ${e.message}`); }
}

/** The two tables, and Paystack answering whatever `tx` says. */
function world(tx) {
  const topups = [{ reference: 'r1', tenant_id: 't1', amount: 2000, currency: 'KES', status: 'pending' }];
  const ledger = [];
  globalThis.fetch = async () => new Response(JSON.stringify({ status: true, data: tx }));
  const db = {
    from(table) {
      const filters = [];
      let patch = null;
      const match = () => topups.filter((r) => filters.every(([k, v]) => r[k] === v));
      const q = {
        select: () => q,
        eq: (k, v) => { filters.push([k, v]); return q; },
        maybeSingle: async () => ({ data: match()[0] ? { ...match()[0] } : null, error: null }),
        update: (p) => { patch = p; return q; },
        insert: async (row) => {
          assert.equal(table, 'billing_ledger');
          if (ledger.some((r) => r.reference === row.reference)) return { error: { code: '23505', message: 'duplicate' } };
          ledger.push(row);
          return { error: null };
        },
        then: (done) => { for (const r of match()) Object.assign(r, patch); done({ error: null }); },
      };
      return q;
    },
  };
  return { db, topups, ledger };
}

const good = { status: 'success', amount: 200000, currency: 'KES' };

await t('a confirmed payment is credited once, however often it is reported', async () => {
  const w = world(good);
  assert.equal(await settleTopup(w.db, 'r1'), 'paid');
  assert.equal(await settleTopup(w.db, 'r1'), 'paid');
  assert.equal(w.ledger.length, 1);
  assert.equal(w.ledger[0].amount, 2000);
});

await t('a retry after the credit was written but not the status does not add twice', async () => {
  const w = world(good);
  await settleTopup(w.db, 'r1');
  w.topups[0].status = 'pending';
  assert.equal(await settleTopup(w.db, 'r1'), 'paid');
  assert.equal(w.ledger.length, 1);
});

await t('a different amount is held for a person, not credited', async () => {
  const w = world({ ...good, amount: 100 });
  assert.equal(await settleTopup(w.db, 'r1'), 'review');
  assert.equal(w.ledger.length, 0);
});

await t('a different currency is held too', async () => {
  const w = world({ ...good, currency: 'USD' });
  assert.equal(await settleTopup(w.db, 'r1'), 'review');
  assert.equal(w.ledger.length, 0);
});

await t('an unfinished payment stays pending', async () => {
  const w = world({ status: 'abandoned' });
  assert.equal(await settleTopup(w.db, 'r1'), 'pending');
  assert.equal(w.ledger.length, 0);
});

await t("another business cannot settle or probe this one's reference", async () => {
  const w = world(good);
  assert.equal(await settleTopup(w.db, 'r1', 't2'), 'unknown');
  assert.equal(w.ledger.length, 0);
});

await t('only a body signed with our key is accepted', async () => {
  const raw = Buffer.from('{"event":"charge.success"}');
  const sig = crypto.createHmac('sha512', 'test-paystack-secret').update(raw).digest('hex');
  assert.equal(validSignature(raw, sig), true);
  assert.equal(validSignature(Buffer.from('{}'), sig), false);
  assert.equal(validSignature(raw, undefined), false);
});

await t('shillings stay shillings, everyone else pays in dollars', () => {
  assert.equal(billingCurrency('KES'), 'KES');
  assert.equal(billingCurrency('GBP'), 'USD');
});

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
