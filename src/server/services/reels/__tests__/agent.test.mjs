/**
 * The reel agent's conversation.
 *
 * What matters most: nothing is submitted without a clear yes to answers the
 * person has actually been shown, nothing is submitted twice, and passwords
 * never go through the chat.
 *
 * Run with:  npx tsx src/server/services/reels/__tests__/agent.test.mjs
 */

import assert from 'node:assert';

Object.assign(process.env, {
  REEL_AGENT_IG_ID: 'agent', REEL_AGENT_SECRET: 'a-long-shared-secret', REEL_AGENT_SENDER_ID: 'owner',
  BROWSER_USE_API_KEY: 'key', META_TOKEN_ENCRYPTION_KEY: '0'.repeat(64),
});

const { createReelAgent, pieces } = await import('../agent.ts');
const { readAnswer } = await import('../tasks.ts');
const { browserKey, cloudBrowser, serviceUrl } = await import('../browser.ts');
const { videoIn, withVideos } = await import('../media.ts');
const { openLink, postsOnly, readIncoming, readOpenLink, reelChatOn } = await import('../index.ts');

const ACTIVE = ['offered', 'intro', 'running', 'asking', 'person', 'confirm', 'submitting'];
console.warn = () => {};
console.error = () => {};

let openAfter;
let clock, rows, account, seen, sent, runs, cancelled, sendFails, startFails, passwords, agent, n;

function setup() {
  clock = 1_000_000; rows = []; seen = new Set(); sent = []; runs = []; cancelled = [];
  openAfter = 0;
  sendFails = false; startFails = false; passwords = {}; n = 0;
  account = { accessToken: 'token', profileId: null, about: '' };
  const copy = (r) => (r ? structuredClone(r) : null);
  const store = {
    account: async () => ({ ...account }),
    saveAccount: async (c) => { Object.assign(account, c); },
    firstTime: async (mid) => !seen.has(mid) && Boolean(seen.add(mid)),
    active: async () => copy(rows.find((r) => ACTIVE.includes(r.status))),
    nextWaiting: async () => copy(rows.find((r) => r.status === 'waiting')),
    untold: async () => copy(rows.find((r) => ['submitted', 'failed'].includes(r.status) && r.toldAt === null)),
    add: async ({ sourceKey, title, url, skipped }) => {
      if (rows.some((r) => r.sourceKey === sourceKey)) return false;
      rows.push({
        id: `app-${rows.length + 1}`, sourceKey, title, url, status: skipped ? 'failed' : 'waiting', sessionId: null, runId: null,
        runs: 0, detail: skipped ? { skipped } : {}, toldAt: null, version: 0, updatedAt: clock,
      });
      return true;
    },
    move: async (app, change) => {
      const row = rows.find((r) => r.id === app.id);
      if (row.version !== app.version) return null;
      Object.assign(row, structuredClone(change), { version: row.version + 1, updatedAt: clock });
      return copy(row);
    },
    passwordFor: async (host, fresh) => (passwords[host] ??= fresh),
  };
  const browser = {
    createProfile: async () => 'profile',
    start: async (input) => {
      if (startFails) throw new Error('down');
      runs.push({ input, result: { state: 'working' } });
      return { runId: String(runs.length), sessionId: 'session' };
    },
    result: async (id) => runs[id - 1].result,
    cancel: async (id) => { cancelled.push(id); },
    liveUrl: async () => (openAfter-- > 0 ? null : 'https://live.browser-use.com/?x'),
  };
  agent = createReelAgent({
    store, browser, now: () => clock, wait: async () => {},
    openLink: (id) => `https://open.example/${id}`,
    send: async (_token, text) => { if (sendFails) throw new Error('window closed'); sent.push(text); },
  });
}

const app = () => rows[0];
const last = () => sent.at(-1);
async function write(text, extra = {}) {
  clock += 1000;
  await agent.hear({ mid: `m${++n}`, text, at: clock, hasPost: false, ...extra });
}
async function ends(answer) {
  runs.at(-1).result = {
    state: 'done', output: { message: '', questions: [], account_host: '', review: [], ...answer },
  };
  clock += 1000;
  await agent.tick();
}
const FOUND = { key: 'r1', title: 'Green Grant', url: 'https://grant.example/apply', why: '', open: true };
const ME = 'I am Ada Example, ada@example.com, +100 000, Nairobi, Kenya. I study design.';
const REVIEW = [{ field: 'Name', value: 'Ada Example' }];
async function toConfirm() {
  account.about = ME;
  await agent.found(FOUND);
  await ends({ outcome: 'ready_to_submit', review: REVIEW });
  assert.equal(app().status, 'confirm');
}
const submissions = () => runs.filter((r) => r.input.task.includes('Send this one application now'));

let pass = 0;
let fail = 0;
async function t(name, fn) {
  setup();
  try { await fn(); pass++; console.log(`PASS  ${name}`); }
  catch (e) { fail++; console.log(`FAIL  ${name}\n      ${e.message}`); }
}

await t('a whole application, from reel to confirmation', async () => {
  await agent.found(FOUND);
  assert.equal(runs.length, 0);
  assert.equal(app().status, 'intro');
  assert.match(last(), /Green Grant[\s\S]*tell me about yourself/);
  await write(ME);
  assert.equal(app().status, 'running');
  assert.ok(runs[0].input.task.includes('ada@example.com'));
  await ends({ outcome: 'needs_info', questions: ['Why this grant?', 'What year did you start?'] });
  await write('To build a studio');
  assert.match(last(), /What year/);
  await write('2024');
  assert.equal(runs.length, 2);
  assert.ok(account.about.includes('To build a studio') && account.about.includes('2024'));
  await ends({ outcome: 'ready_to_submit', review: REVIEW });
  assert.match(last(), /Name: Ada Example/);
  assert.equal(submissions().length, 0);
  await write('YES');
  assert.equal(submissions().length, 1);
  await ends({ outcome: 'submitted', message: 'Reference 123.' });
  assert.equal(app().status, 'submitted');
  assert.match(last(), /Reference 123/);
});

for (const text of ['ok', 'no', 'yes but change my name', 'status', 'looks good', 'maybe']) {
  await t(`"${text}" does not submit`, async () => {
    await toConfirm();
    await write(text);
    assert.equal(submissions().length, 0);
  });
}

await t('a yes sent before the answers were shown does not submit', async () => {
  await toConfirm();
  await agent.hear({ mid: 'early', text: 'yes', at: app().toldAt - 1, hasPost: false });
  assert.equal(submissions().length, 0);
  assert.equal(app().status, 'confirm');
});

await t('a yes does not submit when the answers never arrived', async () => {
  account.about = ME;
  await agent.found(FOUND);
  sendFails = true;
  await ends({ outcome: 'ready_to_submit', review: REVIEW });
  sendFails = false;
  await write('yes');
  assert.equal(submissions().length, 0);
  assert.match(last(), /Name: Ada Example/);
  await write('yes');
  assert.equal(submissions().length, 1);
});

await t('a repeated message submits once', async () => {
  await toConfirm();
  clock += 1000;
  const message = { mid: 'same', text: 'yes', at: clock, hasPost: false };
  await agent.hear(message);
  await agent.hear(message);
  assert.equal(submissions().length, 1);
});

await t('two different yes messages at once submit once', async () => {
  await toConfirm();
  clock += 1000;
  await Promise.all(['a', 'b'].map((mid) => agent.hear({ mid, text: 'yes', at: clock, hasPost: false })));
  assert.equal(submissions().length, 1);
});

await t('changed answers need a new yes', async () => {
  await toConfirm();
  await write('yes');
  await ends({ outcome: 'ready_to_submit', review: [{ field: 'Name', value: 'Other' }] });
  assert.equal(app().status, 'confirm');
  assert.equal(submissions().length, 1);
});

await t('an unclear submission is never repeated', async () => {
  await toConfirm();
  startFails = true;
  await write('yes');
  assert.equal(app().status, 'failed');
  assert.match(last(), /can't tell whether it was sent/);
  await agent.tick();
  assert.equal(submissions().length, 0);
});

await t('makes an account with a password the chat never shows', async () => {
  account.about = ME;
  await agent.found(FOUND);
  await ends({ outcome: 'needs_account', account_host: 'https://Portal.Example.com/login' });
  const { secret, task } = runs[1].input;
  assert.equal(secret.host, 'portal.example.com');
  assert.ok(secret.value.length >= 20);
  assert.ok(!task.includes(secret.value));
  assert.ok(!sent.join('\n').includes(secret.value));
});

const LIVE = 'https://live.browser-use.com/?x';
async function toPerson() {
  account.about = ME;
  await agent.found(FOUND);
  await ends({ outcome: 'needs_person', message: 'Log in with Google.', page_url: 'https://grant.example/login' });
  assert.equal(app().status, 'person');
}

await t('the person does their step in the agent\'s own browser, and DONE carries on from there', async () => {
  await toPerson();
  assert.match(last(), /Log in with Google[\s\S]*open\.example\/app-1/);
  assert.equal(runs.length, 1);
  openAfter = 3;
  assert.equal(await agent.livePage('app-1'), LIVE);
  assert.equal(runs[1].input.sessionId, 'session');
  assert.match(runs[1].input.task, /Log in with Google\.[\s\S]*grant\.example\/login[\s\S]*hands off/);
  assert.equal(app().status, 'person');
  await write('Done ✅');
  assert.deepEqual(cancelled, ['2']);
  assert.equal(runs.length, 3);
  assert.equal(runs[2].input.sessionId, 'session');
  assert.match(runs[2].input.task, /carry on from exactly there/);
  assert.equal(app().status, 'running');
  assert.equal(await agent.livePage('app-1'), null);
});

await t('pressing the link again, or twice at once, uses the same page', async () => {
  await toPerson();
  assert.deepEqual(await Promise.all([agent.livePage('app-1'), agent.livePage('app-1')]), [LIVE, LIVE]);
  assert.equal(await agent.livePage('app-1'), LIVE);
  assert.equal(runs.length, 2);
  assert.equal(await agent.livePage('app-2'), null);
});

await t('when the wait runs out nobody is messaged, and the link and DONE still work', async () => {
  await toPerson();
  await agent.livePage('app-1');
  const before = sent.length;
  await ends({ outcome: 'needs_person', message: 'Nobody came.' });
  assert.equal(sent.length, before);
  assert.equal(app().status, 'person');
  clock += 120_000;
  assert.equal(await agent.livePage('app-1'), LIVE);
  assert.equal(runs.length, 3);
  assert.match(runs[2].input.task, /Log in with Google/);
  runs[2].result = { state: 'failed' };
  await agent.tick();
  assert.equal(app().status, 'person');
  await write('done');
  assert.equal(app().status, 'running');
});

await t('a browser that will not open is reported and can be tried again', async () => {
  await toPerson();
  startFails = true;
  await assert.rejects(agent.livePage('app-1'));
  assert.equal(app().status, 'person');
  startFails = false;
  assert.equal(await agent.livePage('app-1'), LIVE);
  await write('open');
  assert.match(last(), /open\.example\/app-1/);
  await write('stop');
  assert.equal(app().status, 'stopped');
  assert.equal(cancelled.length, 1);
});

await t('other reels wait quietly while an application is going on', async () => {
  await toPerson();
  await agent.livePage('app-1');
  const before = { ...app() };
  const count = sent.length;
  await agent.found({ ...FOUND, key: 'r2', title: 'Second' });
  await agent.found({ ...FOUND, key: 'r3', title: 'Third', open: false, why: 'it closed' });
  await agent.foundSeveral(['One', 'Two']);
  assert.equal(sent.length, count);
  await write('', { hasPost: true });
  assert.match(last(), /staying on Green Grant/);
  await write('https://other.example/apply');
  assert.match(last(), /Added to the queue/);
  assert.deepEqual({ ...app() }, before);
  await write('done');
  assert.equal(app().status, 'running');
  await ends({ outcome: 'cannot_apply', message: 'Closed.' });
  assert.ok(sent.some((m) => /Third[\s\S]*it closed/.test(m)));
  assert.equal(sent.filter((m) => /Third/.test(m)).length, 1);
  assert.equal(rows[1].status, 'running');
  assert.match(last(), /Second/);
});

await t('asks the service for the session\'s browser, waits for a busy session, and gives out only its own address', async () => {
  const realFetch = globalThis.fetch;
  const asked = [];
  let liveUrl = 'https://live.browser-use.com?wss=abc';
  let busy = 1;
  globalThis.fetch = async (url, init = {}) => {
    asked.push({ url: String(url), body: init.body && JSON.parse(init.body) });
    if (init.method === 'POST') {
      return busy-- > 0 ? new Response('busy', { status: 409 }) : Response.json({ id: 'r', sessionId: 's' });
    }
    return Response.json({ items: [{ liveUrl }] });
  };
  try {
    assert.equal(await cloudBrowser.liveUrl('s'), liveUrl);
    assert.match(asked[0].url, /agentSessionId=s&filterBy=active/);
    liveUrl = 'https://evil.example/?browser-use.com';
    assert.equal(await cloudBrowser.liveUrl('s'), null);
    const input = { task: 't', outputSchema: {}, profileId: 'p', sessionId: 's' };
    assert.deepEqual(await cloudBrowser.start(input), { runId: 'r', sessionId: 's' });
    assert.equal(asked.length, 4);
    assert.equal(asked[3].body.sessionId, 's');
    globalThis.fetch = async () => { asked.push({}); return new Response('no', { status: 402 }); };
    await assert.rejects(cloudBrowser.start(input));
    assert.equal(asked.length, 5);
  } finally {
    globalThis.fetch = realFetch;
  }
  assert.equal(serviceUrl('http://live.browser-use.com/'), null);
  assert.equal(serviceUrl('https://live.browser-use.com.evil.example/'), null);
});

await t('never asks for a password or ID number in the chat', async () => {
  account.about = ME;
  await agent.found(FOUND);
  await ends({ outcome: 'needs_info', questions: ['What is your national ID number?'] });
  assert.equal(app().status, 'person');
});

await t('stop cancels the work', async () => {
  account.about = ME;
  await agent.found(FOUND);
  await write('stop');
  assert.deepEqual(cancelled, ['1']);
  assert.equal(app().status, 'stopped');
});

await t('starts by itself once it knows the person, and sends nothing', async () => {
  account.about = ME;
  await agent.found(FOUND);
  assert.equal(app().status, 'running');
  assert.equal(runs.length, 1);
  assert.equal(submissions().length, 0);
  assert.match(last(), /Green Grant[\s\S]*STOP/);
});

await t('asks before going on when the online browser does not start', async () => {
  account.about = ME;
  await agent.found(FOUND);
  await agent.found({ ...FOUND, key: 'r2', title: 'Second' });
  await agent.found({ ...FOUND, key: 'r3', title: 'Third' });
  startFails = true;
  await ends({ outcome: 'cannot_apply', message: 'Closed.' });
  assert.deepEqual(rows.map((r) => r.status), ['failed', 'failed', 'offered']);
  assert.match(last(), /Third[\s\S]*YES or NO/);
  startFails = false;
  await write('yes');
  assert.equal(rows[2].status, 'running');
});

await t('names every opportunity in a list, and asks for a recording when it saw only the caption', async () => {
  await agent.foundSeveral(['One', 'Two']);
  assert.match(last(), /2 opportunities:\n\S One\n\S Two/);
  await agent.found({ ...FOUND, open: false, why: 'a tip', unwatched: true });
  assert.match(last(), /screen recording/);
  await agent.found({ ...FOUND, open: false, why: 'a tip', unwatched: false });
  assert.ok(!/screen recording/.test(last()));
});

await t('looks up the video of a reel that came as a page, and keeps the login out of the logs', async () => {
  const video = 'https://lookaside.fbsbx.com/ig_messaging_cdn/?asset_id=1';
  const reel = (url) => [{ id: 'agent', messaging: [{ message: { mid: 'a/b', attachments: [{ type: 'ig_reel', payload: { title: 'T', url } }] } }] }];
  const urlOf = (entries) => entries[0].messaging[0].message.attachments[0].payload.url;
  const page = 'https://www.instagram.com/reel/X/';
  const realFetch = globalThis.fetch;
  const realLog = console.log;
  const asked = [];
  const logged = [];
  let reply = () => Response.json({ shares: { data: [{ link: video }] } });
  globalThis.fetch = async (url) => { asked.push(String(url)); return reply(); };
  console.log = (...a) => logged.push(a.join(' '));
  console.warn = (...a) => logged.push(a.join(' '));
  try {
    const token = async () => 'login-token';
    const given = reel(page);
    assert.equal(urlOf(await withVideos(given, token)), video);
    assert.equal(urlOf(given), page);
    assert.match(asked[0], /\/a%2Fb\?/);
    assert.equal(urlOf(await withVideos(reel(video), token)), video);
    assert.equal(asked.length, 1);
    reply = () => Response.json({ shares: { data: [{ link: page }] } });
    assert.equal(urlOf(await withVideos(reel(page), token)), page);
    reply = () => new Response('no', { status: 400 });
    assert.equal(urlOf(await withVideos(reel(page), token)), page);
    reply = () => { throw new Error('login-token'); };
    assert.equal(urlOf(await withVideos(reel(page), token)), page);
    assert.equal(urlOf(await withVideos(reel(page), async () => null)), page);
    assert.ok(!logged.join('\n').includes('login-token'));
  } finally {
    globalThis.fetch = realFetch;
    console.log = realLog;
    console.warn = () => {};
  }
  assert.equal(videoIn({ attachments: { data: [{ image_data: { url: video } }, { video_data: { url: video } }] } }), video);
  assert.equal(videoIn({ shares: { data: [{ link: 'https://fbcdn.net.example.com/x' }] } }), null);
});

await t('takes one at a time and then the next', async () => {
  await agent.found(FOUND);
  await agent.found({ ...FOUND, key: 'r2', title: 'Second' });
  await agent.found({ ...FOUND, key: 'r2', title: 'Second' });
  assert.equal(rows.length, 2);
  assert.equal(rows[1].status, 'waiting');
  await write('stop');
  assert.equal(rows[0].status, 'stopped');
  assert.equal(rows[1].status, 'intro');
});

await t('explains a reel it will not apply for', async () => {
  await agent.found({ ...FOUND, open: false, why: 'closed on 1 January' });
  assert.equal(rows.length, 0);
  assert.match(last(), /closed on 1 January/);
});

await t('only the owner is heard, and the script gets posts only', async () => {
  const entry = { id: 'agent', messaging: [
    { sender: { id: 'owner' }, timestamp: 5, message: { mid: '1', text: 'yes' } },
    { sender: { id: 'stranger' }, timestamp: 5, message: { mid: '2', text: 'yes' } },
    { sender: { id: 'agent' }, timestamp: 5, message: { mid: '3', text: 'yes', is_echo: true } },
    { sender: { id: 'owner' }, timestamp: 5, message: { mid: '4', attachments: [{ type: 'ig_reel' }] } },
  ] };
  assert.deepEqual(readIncoming([entry]).map((m) => m.mid), ['1', '4']);
  assert.deepEqual(postsOnly([entry])[0].messaging.map((m) => m.message.mid), ['4']);
  assert.deepEqual(postsOnly([{ id: 'agent', messaging: [entry.messaging[0]] }]), []);
});

await t('takes the browser key under either name and is off without one', async () => {
  delete process.env.BROWSER_USE_API_KEY;
  try {
    assert.equal(reelChatOn(), false);
    process.env.USE_API_KEY = ' other ';
    assert.equal(reelChatOn(), true);
    assert.equal(browserKey(), 'other');
  } finally {
    delete process.env.USE_API_KEY;
    process.env.BROWSER_USE_API_KEY = 'key';
  }
  assert.equal(browserKey(), 'key');
});

await t('a live-browser link cannot be forged or used late', async () => {
  const token = openLink('app-1', 0).split('/').pop();
  assert.equal(readOpenLink(token, 1000), 'app-1');
  assert.equal(readOpenLink(token.replace('app-1', 'app-2'), 1000), null);
  assert.equal(readOpenLink(token, 25 * 3600_000), null);
});

await t('splits long messages and refuses odd answers', async () => {
  const long = 'é'.repeat(2000);
  assert.ok(pieces(long).every((p) => Buffer.byteLength(p) <= 1000));
  assert.equal(pieces(long).join(''), long);
  assert.equal(readAnswer({ outcome: 'pay_now' }), null);
  assert.equal(readAnswer(null), null);
});

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
