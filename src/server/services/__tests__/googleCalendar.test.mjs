/**
 * Bookings reach the owner's Google Calendar once, move and disappear with
 * them, and survive Google being down.
 *
 * Supabase and Google are stubbed at fetch, so nothing leaves the machine.
 *
 * Run with:  npx tsx src/server/services/__tests__/googleCalendar.test.mjs
 */

import assert from 'node:assert';

process.env.SUPABASE_URL = 'https://stub.supabase.co';
process.env.SUPABASE_ANON_KEY = 'stub-anon-key';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'stub-service-key';
process.env.META_TOKEN_ENCRYPTION_KEY = 'a'.repeat(64);
process.env.GOOGLE_OAUTH_CLIENT_ID = 'client-id';
process.env.GOOGLE_OAUTH_CLIENT_SECRET = 'client-secret';
delete process.env.BREVO_API_KEY;

let pass = 0;
let fail = 0;
async function t(name, fn) {
  try {
    await fn();
    pass++;
    console.log(`PASS  ${name}`);
  } catch (e) {
    fail++;
    console.log(`FAIL  ${name}\n      ${e.stack}`);
  }
}

// --- a very small database ---------------------------------------------------

const tables = {};
function matches(row, params) {
  for (const [key, raw] of params) {
    if (['select', 'order', 'limit', 'on_conflict', 'columns'].includes(key)) continue;
    const [op, ...rest] = raw.split('.');
    const want = rest.join('.');
    const have = row[key];
    if (op === 'eq' && String(have) !== want) return false;
    if (op === 'is' && want === 'null' && have != null) return false;
    if (op === 'gte' && !(String(have) >= want)) return false;
    if (op === 'lte' && !(String(have) <= want)) return false;
    if (op === 'in' && !want.slice(1, -1).split(',').map((v) => v.replace(/"/g, '')).includes(String(have))) return false;
    if (op === 'ilike' && String(have).toLowerCase() !== want.toLowerCase()) return false;
  }
  return true;
}

const json = (body, status = 200, headers = {}) =>
  new Response(body === null ? null : JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });

function database(url, init) {
  const name = url.pathname.split('/').pop();
  const rows = (tables[name] ??= []);
  const method = init.method ?? 'GET';
  const headers = new Headers(init.headers);
  const one = headers.get('accept')?.includes('vnd.pgrst.object');
  let found = rows.filter((r) => matches(r, url.searchParams));
  if (method === 'POST') {
    found = [JSON.parse(init.body)].flat().map((r) => ({ id: crypto.randomUUID(), ...r }));
    rows.push(...found);
  }
  if (method === 'PATCH') found.forEach((r) => Object.assign(r, JSON.parse(init.body)));
  if (method === 'HEAD') return json(null, 200, { 'content-range': `0-0/${found.length}` });
  if (one) {
    return found.length
      ? json(found[0])
      : json({ code: 'PGRST116', details: 'The result contains 0 rows', message: 'none' }, 406);
  }
  return json(found, method === 'POST' ? 201 : 200);
}

// --- a very small Google -----------------------------------------------------

const events = new Map();
const calls = [];
let down = false;
let busy = [];

function google(url, init) {
  const method = init.method ?? 'GET';
  calls.push(`${method} ${url.pathname}`);
  if (url.hostname === 'oauth2.googleapis.com') return json({ access_token: 'at', expires_in: 3600 });
  if (down) return json({ error: { message: 'Backend Error' } }, 500);
  if (url.pathname.endsWith('/freeBusy')) return json({ calendars: { primary: { busy } } });
  const id = url.pathname.split('/events/')[1];
  const body = init.body ? JSON.parse(init.body) : null;
  const withMeet = (e) => (e.conferenceData ? { ...e, hangoutLink: 'https://meet.google.com/abc-defg-hij' } : e);
  if (method === 'POST') {
    if (events.has(body.id)) return json({ error: { message: 'exists' } }, 409);
    events.set(body.id, withMeet(body));
    return json(events.get(body.id));
  }
  if (!events.has(id)) return json({ error: { message: 'Not Found' } }, 404);
  if (method === 'DELETE') { events.delete(id); return new Response(null, { status: 204 }); }
  if (method === 'PATCH') events.set(id, withMeet({ ...events.get(id), ...body }));
  return json(events.get(id));
}

const realFetch = globalThis.fetch;
globalThis.fetch = async (input, init = {}) => {
  const url = new URL(String(input?.url ?? input));
  if (url.hostname === '127.0.0.1') return realFetch(input, init);
  if (url.hostname.endsWith('googleapis.com')) return google(url, init);
  return database(url, init);
};

const { encryptToken } = await import('../meta/tokens.ts');
const { syncAppointment } = await import('../google/sync.ts');
const { createOAuthState, readOAuthState } = await import('../google/api.ts');

const ID = '0f8fad5b-d9cb-469f-a165-70867728950e';
const EVENT = ID.replace(/-/g, '');
const soon = new Date(Date.now() + 7 * 86_400_000).toISOString();

function reset({ connected = true } = {}) {
  for (const k of Object.keys(tables)) delete tables[k];
  events.clear(); calls.length = 0; down = false; busy = [];
  tables.google_connections = connected
    ? [{ tenant_id: 't1', status: 'active', calendar_id: 'cal1', refresh_token_encrypted: encryptToken('rt') }]
    : [];
  tables.tenants = [{ id: 't1', business_name: 'Glow', timezone: 'Africa/Nairobi', booking_slug: 'glow', booking_site: {} }];
  tables.services = [{ id: 's1', tenant_id: 't1', name: 'Consult', active: true, online_meeting: true, duration_minutes: 30, booking_mode: 'direct' }];
  tables.appointments = [{
    id: ID, tenant_id: 't1', service_id: 's1', service_name: 'Consult', customer_name: 'Jane',
    customer_id: '0700 000000 · jane@example.com', channel_type: 'booking_website', lead_id: null,
    starts_at: soon, duration_minutes: 30, status: 'scheduled', updated_at: 'u1',
  }];
}
const booking = () => tables.appointments[0];

await t('a booking becomes one event with a Meet link and the customer as guest', async () => {
  reset();
  const first = await syncAppointment('t1', ID);
  assert.equal(first.state, 'synced');
  assert.equal(first.meetLink, 'https://meet.google.com/abc-defg-hij');
  assert.equal(booking().meet_link, first.meetLink);
  assert.deepEqual(events.get(EVENT).attendees, [{ email: 'jane@example.com' }]);
  await syncAppointment('t1', ID);
  assert.equal(events.size, 1);
});

await t('a retry after the event was made does not make a second', async () => {
  reset();
  events.set(EVENT, { id: EVENT });
  assert.equal((await syncAppointment('t1', ID)).state, 'synced');
  assert.equal(events.size, 1);
});

await t('moving a booking moves the event and cancelling removes it', async () => {
  reset();
  await syncAppointment('t1', ID);
  const later = new Date(Date.now() + 8 * 86_400_000).toISOString();
  booking().starts_at = later;
  await syncAppointment('t1', ID);
  assert.equal(events.get(EVENT).start.dateTime, later);
  booking().status = 'cancelled';
  await syncAppointment('t1', ID);
  assert.equal(events.size, 0);
  // Cancelling twice is not an error.
  assert.equal((await syncAppointment('t1', ID)).state, 'synced');
});

await t('Google being down leaves the booking and tells the owner once', async () => {
  reset();
  down = true;
  assert.equal((await syncAppointment('t1', ID)).state, 'failed');
  assert.equal(booking().calendar_state, 'failed');
  assert.equal(booking().status, 'scheduled');
  assert.equal(tables.notifications.filter((n) => n.kind === 'delivery_failed').length, 1);
});

await t('with nothing connected, Google is never called', async () => {
  reset({ connected: false });
  assert.equal((await syncAppointment('t1', ID)).state, 'off');
  assert.equal(calls.length, 0);
});

await t('a changed connection state is refused', () => {
  const state = createOAuthState({ tenantId: 't1', userId: 'u1', returnTo: 'https://ai.tryavora.space' });
  assert.equal(readOAuthState(state).tenantId, 't1');
  const forged = Buffer.from(JSON.stringify({ tenantId: 't2', userId: 'u1', issued: Date.now() })).toString('base64url');
  assert.equal(readOAuthState(`${forged}.${state.split('.')[1]}`), null);
});

const { listAppointments } = await import('../../ai/tools/operations.ts');
await t('nothing from the owner calendar is read into the agent diary', async () => {
  reset();
  busy = [{ start: soon, end: new Date(Date.parse(soon) + 3600_000).toISOString() }];
  const out = await listAppointments.run({}, { tenantId: 't1', timezone: 'Africa/Nairobi', agentRole: 'manager', userId: 'u1' });
  assert.ok(!calls.some((c) => c.includes('freeBusy')));
  assert.ok(!('owner_calendar_busy' in out));
});

const { complete } = await import('../../ai/llm.ts');
await t('a Meet link never reaches the model provider', async () => {
  process.env.SHWARI_API_KEY = 'k';
  const stubbed = globalThis.fetch;
  let sent = '';
  globalThis.fetch = async (url, init) => {
    if (!String(url).endsWith('/chat/completions')) return stubbed(url, init);
    sent = String(init.body);
    return json({ choices: [{ message: { content: 'ok' } }] });
  };
  try {
    await complete({ messages: [{ role: 'assistant', content: 'Join: https://meet.google.com/abc-defg-hij' }] });
  } finally {
    globalThis.fetch = stubbed;
  }
  assert.match(sent, /video meeting link, already sent/);
  assert.doesNotMatch(sent, /meet\.google\.com/);
});

const { default: express } = await import('express');
const { publicBookingRouter } = await import('../../routes/bookingWebsite.ts');
const app = express();
app.use(express.json());
app.use('/api', publicBookingRouter);
const server = app.listen(0);
const book = (body) => realFetch(`http://127.0.0.1:${server.address().port}/api/public/booking/glow`, {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ service_id: 's1', customer_name: 'Ann', customer_email: 'ann@example.com', ...body }),
});
const nextYear = new Date().getUTCFullYear() + 1;

await t('the website stores the time on the business clock', async () => {
  reset();
  tables.appointments = [];
  const res = await book({ appointment_date: `${nextYear}-03-10T10:00` });
  assert.equal(res.status, 201);
  assert.equal(booking().starts_at, `${nextYear}-03-10T07:00:00.000Z`);
});

await t('the website refuses a time the owner is busy', async () => {
  reset();
  tables.appointments = [];
  busy = [{ start: `${nextYear}-03-10T07:00:00Z`, end: `${nextYear}-03-10T08:00:00Z` }];
  assert.equal((await book({ appointment_date: `${nextYear}-03-10T10:00` })).status, 409);
  assert.equal(tables.appointments.length, 0);
});

await t('an online service needs an email address', async () => {
  reset();
  const res = await book({ customer_email: '', customer_phone: '0700000000', appointment_date: `${nextYear}-03-10T10:00` });
  assert.equal(res.status, 400);
});

/** Book on the website with email switched on, and return what was mailed. */
async function mailedBy(body, { online }) {
  reset();
  tables.appointments = [];
  tables.services[0].online_meeting = online;
  process.env.BREVO_API_KEY = 'brevo-key';
  const stubbed = globalThis.fetch;
  const mail = [];
  globalThis.fetch = async (input, init = {}) => {
    if (!String(input?.url ?? input).includes('api.brevo.com')) return stubbed(input, init);
    if (String(input?.url ?? input).endsWith('/smtp/email')) mail.push(JSON.parse(init.body));
    return json({ messageId: 'm1', senders: [{ email: 'hi@example.com', name: 'Shwari', active: true }] }, 201);
  };
  try {
    assert.equal((await book(body)).status, 201);
  } finally {
    globalThis.fetch = stubbed;
    delete process.env.BREVO_API_KEY;
  }
  return mail.filter((m) => m.to?.[0]?.email === body.customer_email);
}

await t('an online booking emails the customer once, with the Meet link', async () => {
  const mail = await mailedBy({ customer_email: 'bo@example.com', appointment_date: `${nextYear}-03-11T10:00` }, { online: true });
  assert.equal(mail.length, 1);
  assert.match(mail[0].htmlContent, /meet\.google\.com\/abc-defg-hij/);
});

await t('any other booking still emails the customer a confirmation', async () => {
  const mail = await mailedBy({ customer_email: 'cy@example.com', appointment_date: `${nextYear}-03-12T10:00` }, { online: false });
  assert.equal(mail.length, 1);
  assert.match(mail[0].subject, /^Confirmed: Consult with Glow/);
});

server.closeAllConnections();
server.close();
console.log(`\n${pass} passed, ${fail} failed`);
// Let Node finish on its own: process.exit() right after local requests can
// crash it on Windows (a libuv assertion while handles are still closing).
process.exitCode = fail ? 1 : 0;
