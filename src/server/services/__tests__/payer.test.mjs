/**
 * A receipt needs an address: website contacts are read out of one line of text.
 *
 * Run with:  npx tsx src/server/services/__tests__/payer.test.mjs
 */
import assert from 'node:assert';

process.env.SUPABASE_URL ||= 'http://127.0.0.1:1';
process.env.SUPABASE_SERVICE_ROLE_KEY ||= 'test';
const { contactIn } = await import('../collect.ts');

assert.deepEqual(contactIn('Jane Doe (0712 345 678 · jane@example.com)'), { email: 'jane@example.com', phone: '0712 345 678' });
assert.deepEqual(contactIn('jane@example.com'), { email: 'jane@example.com', phone: null });
assert.deepEqual(contactIn('+254712345678'), { email: null, phone: '+254712345678' });
assert.deepEqual(contactIn(null), { email: null, phone: null });
console.log('4 passed, 0 failed');
process.exit(0);
