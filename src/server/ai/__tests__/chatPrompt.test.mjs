import assert from 'node:assert/strict';

process.env.SUPABASE_URL ||= 'http://localhost:54321';
process.env.SUPABASE_SERVICE_ROLE_KEY ||= 'test';
const { chatNumber } = await import('../tools/chatPrompt.ts');

let failed = 0;
const t = (name, fn) => {
  try { fn(); console.log(`ok  ${name}`); }
  catch (e) { failed++; console.log(`FAIL ${name}\n${e.message}`); }
};

t('a WhatsApp chat gives the number to prompt', () => {
  assert.equal(chatNumber({ channelType: 'whatsapp', customerId: '254712345678' }), '254712345678');
});

t('other channels never do, even with a number-like id', () => {
  for (const channelType of ['telegram', 'instagram', 'facebook', 'webchat', null]) {
    assert.equal(chatNumber({ channelType, customerId: '254712345678' }), null);
  }
});

t('a WhatsApp number outside Kenya is not prompted', () => {
  assert.equal(chatNumber({ channelType: 'whatsapp', customerId: '447700900123' }), null);
});

process.exit(failed ? 1 : 0);
