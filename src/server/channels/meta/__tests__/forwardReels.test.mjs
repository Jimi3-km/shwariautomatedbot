/**
 * Passing one Instagram account's messages to a personal agent.
 *
 * What matters most is what it must not do: touch any other account, or stop
 * this server handling a delivery when the agent is down.
 *
 * Run with:  npx tsx src/server/channels/meta/__tests__/forwardReels.test.mjs
 */

import assert from 'node:assert';

const { splitReels } = await import('../forwardReels.ts');

let isClient;
/** Split, then wait for delivery, as one step for the tests that need both. */
async function forwardReels(body) {
  const { rest, sending } = await splitReels(body, async () => isClient());
  await sending;
  return rest;
}

let pass = 0;
let fail = 0;
let sent = [];
let warnings = [];
let answer;
console.warn = (...a) => warnings.push(a.join(' '));
globalThis.fetch = async (url, init) => {
  sent.push({ url, body: JSON.parse(init.body) });
  return answer(sent.length);
};
const ok = () => ({ json: async () => ({ ok: true }) });

async function t(name, fn) {
  sent = [];
  warnings = [];
  answer = ok;
  isClient = () => false;
  Object.assign(process.env, {
    REEL_AGENT_IG_ID: 'agent-account',
    REEL_AGENT_URL: 'https://agent.example/private-path',
    REEL_AGENT_SECRET: 'agent-secret',
  });
  try {
    await fn();
    pass++;
    console.log(`PASS  ${name}`);
  } catch (e) {
    fail++;
    console.log(`FAIL  ${name}\n      ${e.message}`);
  }
}

const AGENT = { id: 'agent-account', messaging: [{ message: { mid: 'm1' } }] };
const SHOP = { id: 'shop-account', messaging: [{ message: { mid: 'm2' } }] };
const both = { object: 'instagram', entry: [AGENT, SHOP] };

await t('sends only the chosen account and leaves the rest for this server', async () => {
  assert.deepStrictEqual(await forwardReels(both), { object: 'instagram', entry: [SHOP] });
  assert.deepStrictEqual(sent, [
    { url: 'https://agent.example/private-path', body: { secret: 'agent-secret', event: { entry: [AGENT] } } },
  ]);
});

await t('returns the same object when the account is not in the delivery', async () => {
  const body = { object: 'instagram', entry: [SHOP] };
  assert.strictEqual(await forwardReels(body), body);
  assert.strictEqual(sent.length, 0);
});

for (const name of ['REEL_AGENT_IG_ID', 'REEL_AGENT_URL', 'REEL_AGENT_SECRET']) {
  await t(`is off without ${name}`, async () => {
    delete process.env[name];
    assert.strictEqual(await forwardReels(both), both);
    assert.strictEqual(sent.length, 0);
  });
}

await t('ignores WhatsApp, Pages and odd bodies', async () => {
  for (const body of [
    { object: 'whatsapp_business_account', entry: [AGENT] },
    { object: 'page', entry: [AGENT] },
    { object: 'instagram' },
    { object: 'instagram', entry: [null, SHOP] },
    null,
    'text',
  ]) {
    assert.strictEqual(await forwardReels(body), body);
  }
  assert.strictEqual(sent.length, 0);
});

await t('tries once more after a failure', async () => {
  answer = (n) => {
    if (n === 1) throw new Error('down');
    return ok();
  };
  await forwardReels(both);
  assert.strictEqual(sent.length, 2);
});

await t('an agent that stays down never stops this server', async () => {
  answer = () => {
    throw new Error('failed: https://agent.example/private-path');
  };
  assert.deepStrictEqual(await forwardReels(both), { object: 'instagram', entry: [SHOP] });
  assert.strictEqual(sent.length, 2);
});

await t('a refusal is not repeated', async () => {
  answer = () => ({ json: async () => ({ ok: false }) });
  await forwardReels(both);
  assert.strictEqual(sent.length, 1);
  assert.strictEqual(warnings.length, 1);
});

await t('never logs the address or the secret', async () => {
  answer = () => {
    throw new Error('failed: https://agent.example/private-path agent-secret');
  };
  await forwardReels(both);
  assert.ok(warnings.length > 0);
  assert.ok(!/private-path|agent-secret/.test(warnings.join(' ')));
});

await t('never sends on an account a business has connected', async () => {
  isClient = () => true;
  assert.strictEqual(await forwardReels(both), both);
  assert.strictEqual(sent.length, 0);
});

await t('sends nothing when the account cannot be checked', async () => {
  isClient = () => {
    throw new Error('database down');
  };
  assert.strictEqual(await forwardReels(both), both);
  assert.strictEqual(sent.length, 0);
});

await t('does not make the other accounts wait for the agent', async () => {
  let release;
  answer = () => new Promise((resolve) => (release = () => resolve(ok())));
  const { rest, sending } = await splitReels(both, async () => false);
  assert.deepStrictEqual(rest, { object: 'instagram', entry: [SHOP] });
  release();
  await sending;
});

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
