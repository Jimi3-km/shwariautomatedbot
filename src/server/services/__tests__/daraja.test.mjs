/**
 * M-Pesa prompts: a phone is never pestered, and numbers are read one way.
 *
 * Run with:  npx tsx src/server/services/__tests__/daraja.test.mjs
 */
import assert from 'node:assert';

process.env.SUPABASE_URL ||= 'http://127.0.0.1:1';
process.env.SUPABASE_SERVICE_ROLE_KEY ||= 'test';
const { mayPrompt, msisdn, outcomeOf } = await import('../daraja.ts');

let pass = 0;
let fail = 0;
function t(name, fn) {
  try { fn(); pass++; console.log(`PASS  ${name}`); }
  catch (e) { fail++; console.log(`FAIL  ${name}\n      ${e.message}`); }
}

const now = new Date('2026-12-19T12:00:00Z');
const ago = (seconds, status) => ({ created_at: new Date(now - seconds * 1000).toISOString(), status });

t('a first prompt is sent', () => assert.equal(mayPrompt([], now), null));
t('not while one is still on the phone', () => assert.ok(mayPrompt([ago(30, 'pending')], now)));
t('a retry after a wrong PIN is allowed', () => assert.equal(mayPrompt([ago(30, 'failed')], now), null));
t('three unpaid prompts stop the day', () =>
  assert.ok(mayPrompt([ago(200, 'failed'), ago(400, 'pending'), ago(600, 'failed')], now)));
t('a regular who pays is not blocked until ten', () => {
  assert.equal(mayPrompt(Array(9).fill(ago(600, 'paid')), now), null);
  assert.ok(mayPrompt(Array(10).fill(ago(600, 'paid')), now));
});
t('local and international numbers are the same phone', () => {
  for (const n of ['0712 345 678', '+254712345678', '254712345678', '712345678']) assert.equal(msisdn(n), '254712345678');
  assert.equal(msisdn('12345'), null);
});

t('still processing is not a failure', () => {
  assert.equal(outcomeOf('4999'), 'pending');
  assert.equal(outcomeOf(undefined), 'pending');
  assert.equal(outcomeOf('0'), 'paid');
  assert.equal(outcomeOf(1032), 'failed');
});

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
