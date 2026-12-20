/**
 * A degraded model must not take the agents offline.
 *
 * NVIDIA answers HTTP 400 "DEGRADED function cannot be invoked" when a hosted
 * model is broken on their side. That silenced every agent on 20 Dec 2026: a
 * 400 was neither "retired" nor retryable, so each turn simply failed. The
 * completion layer is expected to answer from another Nemotron model, and to
 * go back to the pinned one once it recovers.
 */
import assert from 'node:assert';

process.env.SHWARI_API_KEY = 'test-key';
delete process.env.SHWARI_ALLOW_MODEL_OVERRIDE;

const { complete, LlmError } = await import('../llm.js');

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

const PINNED = 'nvidia/nemotron-3-ultra-550b-a55b';
const SUPER = 'nvidia/nemotron-3.5-super-vl-120b-a12b';
const LIGHTNING = 'nvidia/nemotron-3.5-lightning-30b-a3b';

/** Models the stub provider reports as degraded, and the ids it was asked for. */
let degraded = new Set();
let asked = [];

globalThis.fetch = async (_url, init) => {
  const model = JSON.parse(init.body).model;
  asked.push(model);
  if (degraded.has(model)) {
    return new Response(
      JSON.stringify({ status: 400, detail: "Function id 'abc': DEGRADED function cannot be invoked" }),
      { status: 400 }
    );
  }
  return new Response(
    JSON.stringify({ choices: [{ message: { role: 'assistant', content: `hello from ${model}` }, finish_reason: 'stop' }] }),
    { status: 200, headers: { 'content-type': 'application/json' } }
  );
};

const messages = [{ role: 'user', content: 'hello' }];
const realNow = Date.now;

await t('every model degraded: fails once per model, with a message saying so', async () => {
  degraded = new Set([PINNED, SUPER, LIGHTNING]);
  asked = [];
  await assert.rejects(
    () => complete({ messages, toolChoice: 'required' }),
    (e) => e instanceof LlmError && /unavailable at the provider/.test(e.message)
  );
  assert.deepEqual(asked, [PINNED, SUPER, LIGHTNING]);
});

await t('the pinned model degraded: another Nemotron answers, even on a forced tool call', async () => {
  degraded = new Set([PINNED]);
  asked = [];
  const result = await complete({ messages, toolChoice: 'required' });
  assert.equal(result.text, `hello from ${SUPER}`);
  assert.deepEqual(asked, [PINNED, SUPER]);
});

await t('the next turn goes straight to the substitute', async () => {
  asked = [];
  await complete({ messages });
  assert.deepEqual(asked, [SUPER]);
});

await t('a degraded substitute is passed over', async () => {
  degraded = new Set([PINNED, SUPER]);
  asked = [];
  const result = await complete({ messages });
  assert.equal(result.text, `hello from ${LIGHTNING}`);
});

await t('the pinned model is tried again once the outage is old', async () => {
  degraded = new Set();
  asked = [];
  Date.now = () => realNow() + 6 * 60_000;
  try {
    await complete({ messages });
  } finally {
    Date.now = realNow;
  }
  assert.deepEqual(asked, [PINNED]);
});

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
