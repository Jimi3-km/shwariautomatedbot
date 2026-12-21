/**
 * A keyword or enquiry comment gets one private message, once, and it lands in
 * the Inbox.
 *
 * Supabase, Meta and the model are stubbed at fetch, so nothing is sent anywhere.
 *
 * Run with:  npx tsx src/server/services/__tests__/commentDm.test.mjs
 */

import assert from 'node:assert';

process.env.SUPABASE_URL = 'https://stub.supabase.co';
process.env.SUPABASE_ANON_KEY = 'stub-anon-key';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'stub-service-key';
process.env.META_APP_SECRET = 'test-app-secret';
process.env.META_TOKEN_ENCRYPTION_KEY = 'a'.repeat(64);
process.env.SHWARI_API_KEY = 'stub-model-key';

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
const { handleComment } = await import('../comments.ts');
const { hasKeyword, onlyFromRecords } = await import('../commentDm.ts');

let db;
let model;
let refuse;
let sends;

function reset(tenant = {}) {
  db = {
    tenants: [{
      id: 't1', status: 'active', agents_paused: false, comment_auto_reply: false,
      comment_dm: true, comment_keywords: ['menu'], business_name: 'Asha Cakes', currency: 'KES', ...tenant,
    }],
    products: [{ tenant_id: 't1', name: 'Vanilla cake', price: 1500, currency: 'KES', in_stock: true }],
    services: [], agents: [], post_comments: [], conversations: [], conversation_messages: [], notifications: [],
    meta_tokens: [{ tenant_id: 't1', platform: 'instagram', access_token_encrypted: encryptToken('token'), instagram_user_id: 'ig1', token_expires_at: null }],
  };
  model = { intent: 'enquiry', message: 'The vanilla cake is KES 1,500. Reply to order.' };
  refuse = false;
  sends = [];
}

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

let ids = 0;
globalThis.fetch = async (input, init = {}) => {
  const url = new URL(String(input?.url ?? input));
  const body = init.body ? JSON.parse(init.body) : null;
  if (url.pathname.endsWith('/chat/completions')) {
    return json({ choices: [{ message: { content: JSON.stringify(model) }, finish_reason: 'stop' }] });
  }
  if (url.hostname.startsWith('graph.')) {
    if (url.pathname.endsWith('/messages')) {
      if (refuse) return json({ error: { message: 'Outside the allowed window' } }, 400);
      sends.push(body);
      return json({ recipient_id: 'person-1', message_id: 'm1' });
    }
    return json({});
  }

  const table = url.pathname.split('/').pop();
  const rows = (db[table] ??= []);
  const method = init.method ?? 'GET';
  const wantsOne = String(new Headers(init.headers).get('accept')).includes('pgrst.object');
  const matches = (row) => [...url.searchParams].every(([key, value]) =>
    !value.startsWith('eq.') || String(row[key]) === value.slice(3));

  if (method === 'POST') {
    const added = (Array.isArray(body) ? body : [body]).map((row) => ({ id: `${table}-${++ids}`, ...row }));
    if (table === 'post_comments' && rows.some((r) => r.comment_id === added[0].comment_id)) {
      return json({ code: '23505', message: 'duplicate key' }, 409);
    }
    rows.push(...added);
    return json(wantsOne ? added[0] : added, 201);
  }
  const found = rows.filter(matches);
  if (method === 'PATCH') found.forEach((row) => Object.assign(row, body));
  if (wantsOne) return found.length ? json(found[0]) : json({ code: 'PGRST116', message: 'no rows' }, 406);
  return json(found);
};

const comment = (text, commentId = 'c1') =>
  ({ platform: 'instagram', accountId: 'ig1', commentId, authorName: 'amina', text });
const run = (text, commentId) => handleComment('t1', 'ch1', comment(text, commentId));
const stored = () => db.post_comments[0];

await t('an enquiry is answered privately even with public auto-reply off', async () => {
  reset();
  await run('How much is the cake?');
  assert.equal(sends.length, 1);
  assert.deepEqual(sends[0].recipient, { comment_id: 'c1' });
  assert.equal(stored().dm_status, 'sent');
  assert.equal(db.conversations[0].customer_id, 'person-1');
  assert.deepEqual(db.conversation_messages.map((m) => m.sender), ['system', 'agent']);
});

await t('the same webhook twice sends one message', async () => {
  reset();
  await run('menu please');
  await run('menu please');
  assert.equal(sends.length, 1);
});

await t('a keyword counts even when the model sees no enquiry', async () => {
  reset();
  model = { intent: 'other', message: '' };
  await run('MENU');
  assert.equal(sends.length, 1);
  assert.match(sends[0].message.text, /What would you like to know/);
});

await t('an ordinary comment gets nothing', async () => {
  reset();
  model = { intent: 'other', message: 'Thanks!' };
  await run('lovely picture');
  assert.equal(sends.length, 0);
});

await t('an invented price is never sent', async () => {
  reset();
  model = { intent: 'enquiry', message: 'The vanilla cake is only KES 900.' };
  await run('price?');
  assert.doesNotMatch(sends[0].message.text, /900/);
});

await t('a complaint gets an apology, a pause and an alert', async () => {
  reset();
  await run('How much did you overcharge me?');
  assert.match(sends[0].message.text, /sorry/);
  assert.equal(db.conversations[0].ai_enabled, false);
  assert.ok(db.notifications.some((n) => n.kind === 'needs_human'));
});

await t('nothing is sent while the agents are paused, and it says why', async () => {
  reset({ agents_paused: true });
  await run('price?');
  assert.equal(sends.length, 0);
  assert.equal(stored().dm_status, 'skipped');
  assert.match(stored().dm_error, /paused/);
});

await t('nothing is sent until the owner turns it on', async () => {
  reset({ comment_dm: false });
  await run('price?');
  assert.equal(sends.length, 0);
});

await t('a refusal is recorded and announced', async () => {
  reset();
  refuse = true;
  await run('price?');
  assert.equal(stored().dm_status, 'failed');
  assert.match(stored().dm_error, /allowed window/);
  assert.ok(db.notifications.some((n) => n.kind === 'delivery_failed'));
});

await t('keywords match whole words only', () => {
  assert.equal(hasKeyword('Send the MENU!', ['menu']), true);
  assert.equal(hasKeyword('menus are nice', ['menu']), false);
  assert.equal(hasKeyword('anything', ['']), false);
});

await t('only figures from the records pass', () => {
  const records = { products: [{ price: 1500 }] };
  assert.equal(onlyFromRecords('KES 1,500', records), true);
  assert.equal(onlyFromRecords('KES 1,200', records), false);
  assert.equal(onlyFromRecords('Delivery is free', records), false);
});

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
