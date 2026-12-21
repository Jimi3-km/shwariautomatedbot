/**
 * Charging per result: only what stands, once, and never past the cap.
 *
 * Run with:  npx tsx src/server/services/__tests__/resultBilling.test.mjs
 */
import assert from 'node:assert';

process.env.SUPABASE_URL ||= 'http://127.0.0.1:1';
process.env.SUPABASE_SERVICE_ROLE_KEY ||= 'test';
const { judge, noteResult } = await import('../resultBilling.ts');
const { rateFor, currencyForCountry, freeForBetaAccount } = await import('../../../shared/pricing.ts');

let pass = 0;
let fail = 0;
async function t(name, fn) {
  try { await fn(); pass++; console.log(`PASS  ${name}`); }
  catch (e) { fail++; console.log(`FAIL  ${name}\n      ${e.message}`); }
}

const now = new Date('2026-12-16T12:00:00Z');
const base = { currency: 'KES', category: 'Fashion & beauty', chargedThisMonth: 0, repeat: false, now };
const booking = (starts_at, extra = {}) => ({ kind: 'booking', record: { starts_at, status: 'scheduled', ...extra }, ...base });
const order = (created_at, extra = {}) => ({ kind: 'order', record: { created_at, status: 'pending', total: 2000, ...extra }, ...base });

await t('a booking waits until a day after it starts', () => {
  assert.equal(judge(booking('2026-12-16T00:00:00Z')).status, 'pending');
  assert.deepEqual(judge(booking('2026-12-15T10:00:00Z')), { status: 'charged', fee: 150 });
});

await t('cancelled before the start is not charged; cancelled after still is', () => {
  const early = booking('2026-12-14T10:00:00Z', { status: 'cancelled', updated_at: '2026-12-13T10:00:00Z' });
  const late = booking('2026-12-14T10:00:00Z', { status: 'cancelled', updated_at: '2026-12-15T10:00:00Z' });
  assert.equal(judge(early).status, 'void');
  assert.equal(judge(late).status, 'charged');
});

await t('an order waits two days; small ones are free', () => {
  assert.equal(judge(order('2026-12-15T12:00:00Z')).status, 'pending');
  assert.equal(judge(order('2026-12-13T12:00:00Z')).fee, 150);
  assert.equal(judge(order('2026-12-13T12:00:00Z', { total: 100 })).status, 'free');
});

await t('a repeat, a removed record and a clinic are not charged', () => {
  assert.equal(judge({ ...order('2026-12-13T12:00:00Z'), repeat: true }).status, 'free');
  assert.equal(judge({ ...order('2026-12-13T12:00:00Z'), record: null }).status, 'void');
  assert.equal(judge({ ...booking('2026-12-14T10:00:00Z'), category: 'Dental clinic' }).status, 'free');
});

await t('fees stop at the monthly cap', () => {
  assert.equal(judge({ ...order('2026-12-13T12:00:00Z'), chargedThisMonth: 14_900 }).fee, 100);
  assert.equal(judge({ ...order('2026-12-13T12:00:00Z'), chargedThisMonth: 15_000 }).status, 'free');
});

await t('categories and countries map to the right price', () => {
  assert.equal(rateFor('Travel & events').fee.KES, 500);
  assert.equal(rateFor('Health & wellness').fee.KES, 150);
  assert.equal(rateFor(null).id, 'standard');
  assert.equal(currencyForCountry('KE'), 'KES');
  assert.equal(currencyForCountry('GB'), 'GBP');
  assert.equal(currencyForCountry('FR'), 'USD');
});

await t('nothing is noted until the owner has agreed, and a failure never throws', async () => {
  const inserted = [];
  const db = (account) => ({
    from: (table) => ({
      select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: account }) }) }),
      insert: async (row) => { inserted.push([table, row]); return { error: null }; },
    }),
  });
  const input = { tenantId: 't1', kind: 'order', recordId: 'o1', source: 'agent' };
  await noteResult(input, db(null));
  assert.equal(inserted.length, 0);
  await noteResult(input, db({ tenant_id: 't1' }));
  assert.equal(inserted[0][0], 'billing_results');
  await noteResult(input, { from: () => { throw new Error('no table'); } });
});

await t('a beta account gets the first month of paid plans free, a later one does not', () => {
  const paid = '2027-04-01';
  assert.equal(freeForBetaAccount('2027-01-10', '2027-04-30T23:00:00Z', paid), true);
  assert.equal(freeForBetaAccount('2027-01-10', '2027-05-01T00:00:00Z', paid), false);
  assert.equal(freeForBetaAccount('2027-04-02', '2027-04-03T00:00:00Z', paid), false);
  assert.equal(freeForBetaAccount('2027-01-10', '2027-06-01T00:00:00Z', null), true);
});

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
