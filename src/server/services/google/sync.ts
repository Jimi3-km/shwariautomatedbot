/**
 * Keeping a business's Google Calendar in step with its bookings.
 *
 * One function, `syncAppointment`, makes the calendar match the row, whatever
 * happened to it. Every write path calls it, and the scheduler calls it again
 * for anything still marked dirty. The event id is derived from the booking id,
 * so a retry lands on the same event instead of making a second one.
 *
 * Nothing here ever fails a booking: the row is saved first, and a problem with
 * Google is recorded on it and told to the owner.
 */
import { serviceClient } from '../../supabase.js';
import { getProvider } from '../../channels/providers/index.js';
import { lastInboundAt, windowIsOpen } from '../../channels/outbound.js';
import { safeTimezone, wallClock } from '../../ai/time.js';
import { encryptToken, decryptToken } from '../meta/tokens.js';
import { notify } from '../notify.js';
import { sendBrevoEmail, esc, isBrevoConfigured } from '../brevo.js';
import { liveChannelId } from '../invoices.js';
import * as google from './api.js';

const CALENDAR_NAME = 'Shwari bookings';

interface Connection {
  tenant_id: string;
  google_email: string | null;
  refresh_token_encrypted: string | null;
  calendar_id: string | null;
  status: 'active' | 'broken' | 'disconnected';
}

export interface SyncResult {
  /** 'off' means there is no working Google connection for this business. */
  state: 'synced' | 'failed' | 'off';
  meetLink: string | null;
  /** The customer was emailed the meeting link by this call. */
  emailed: boolean;
  /** The customer was sent the meeting link in their chat by this call. */
  chatted: boolean;
}

const OFF: SyncResult = { state: 'off', meetLink: null, emailed: false, chatted: false };

export async function connectionFor(tenantId: string): Promise<Connection | null> {
  // An error here is the migration not being applied: nothing is connected.
  const { data, error } = await serviceClient
    .from('google_connections').select('*').eq('tenant_id', tenantId).maybeSingle();
  return error ? null : (data as Connection | null);
}

const live = (c: Connection | null): c is Connection =>
  Boolean(c && c.status === 'active' && c.refresh_token_encrypted && c.calendar_id && google.googleConfigured());

const accessTokens = new Map<string, { value: string; until: number }>();

async function accessToken(conn: Connection): Promise<string> {
  // Keyed on the stored token, so reconnecting never reuses the old account's.
  const key = `${conn.tenant_id}:${conn.refresh_token_encrypted}`;
  const hit = accessTokens.get(key);
  if (hit && hit.until > Date.now()) return hit.value;
  try {
    const t = await google.refreshAccessToken(decryptToken(conn.refresh_token_encrypted!));
    accessTokens.set(key, { value: t.accessToken, until: Date.now() + (t.expiresIn - 60) * 1000 });
    return t.accessToken;
  } catch (e) {
    if (e instanceof google.GoogleError && e.reason === 'invalid_grant') await markBroken(conn.tenant_id);
    throw e;
  }
}

/** The owner removed access, or the token expired. Only they can fix it. */
async function markBroken(tenantId: string): Promise<void> {
  await serviceClient.from('google_connections')
    .update({ status: 'broken', updated_at: new Date().toISOString() }).eq('tenant_id', tenantId);
  await notify({
    tenantId,
    kind: 'channel_down',
    title: 'Google Calendar disconnected',
    body: 'Google stopped accepting the connection. Bookings are still saved in Shwari. Reconnect it under Integrations to put them in your calendar.',
    link: '/integrations',
    refId: `google-${tenantId}-${new Date().toISOString().slice(0, 10)}`,
  });
}

export const eventIdFor = (appointmentId: string) => appointmentId.replace(/-/g, '').toLowerCase();

/** An event spans whole days only when both ends sit on local midnight. */
function eventTimes(a: any, zone: string) {
  const start = new Date(a.starts_at);
  const end = a.ends_at ? new Date(a.ends_at) : new Date(start.getTime() + (a.duration_minutes ?? 30) * 60_000);
  const s = wallClock(start, zone);
  const e = wallClock(end, zone);
  if (a.ends_at && !s.hour && !s.minute && !e.hour && !e.minute) {
    const day = (w: typeof s) => `${w.year}-${String(w.month).padStart(2, '0')}-${String(w.day).padStart(2, '0')}`;
    // `dateTime: null` clears what a timed event had before a move.
    return { start: { date: day(s), dateTime: null }, end: { date: day(e), dateTime: null } };
  }
  return {
    start: { dateTime: start.toISOString(), timeZone: zone, date: null },
    end: { dateTime: end.toISOString(), timeZone: zone, date: null },
  };
}

const EMAIL = /[^\s@·<>()]+@[^\s@·<>()]+\.[^\s@·<>()]+/;

async function customerEmailFor(tenantId: string, a: any): Promise<string | null> {
  if (a.lead_id !== null && a.lead_id !== undefined) {
    const { data } = await serviceClient.from('leads').select('email')
      .eq('tenant_id', tenantId).eq('id', a.lead_id).maybeSingle();
    if (data?.email && EMAIL.test(data.email)) return String(data.email).trim();
  }
  // Website bookings keep "phone · email" here.
  return String(a.customer_id ?? '').match(EMAIL)?.[0] ?? null;
}

async function isOnline(tenantId: string, a: any): Promise<boolean> {
  let q = serviceClient.from('services').select('*').eq('tenant_id', tenantId);
  q = a.service_id ? q.eq('id', a.service_id) : q.eq('name', a.service_name);
  const { data } = await q.limit(1);
  return Boolean(data?.[0]?.online_meeting);
}

const meetOf = (event: any): string | null =>
  event?.hangoutLink ?? event?.conferenceData?.entryPoints?.find((p: any) => p.entryPointType === 'video')?.uri ?? null;

/** Create or update the event, reviving it if it was cancelled earlier. */
async function upsertEvent(token: string, calendarId: string, id: string, body: Record<string, unknown>) {
  try {
    return await google.patchEvent(token, calendarId, id, body);
  } catch (e) {
    if (!(e instanceof google.GoogleError) || e.status !== 404) throw e;
  }
  try {
    return await google.insertEvent(token, calendarId, { id, ...body });
  } catch (e) {
    // Another attempt got there first.
    if (!(e instanceof google.GoogleError) || e.status !== 409) throw e;
    return google.patchEvent(token, calendarId, id, body);
  }
}

async function writeEvent(conn: Connection, a: any, zone: string): Promise<string | null> {
  const token = await accessToken(conn);
  const calendarId = conn.calendar_id!;
  const id = eventIdFor(a.id);

  if (a.status === 'cancelled') {
    try {
      await google.deleteEvent(token, calendarId, id);
    } catch (e) {
      // Already gone, or never written.
      if (!(e instanceof google.GoogleError) || ![404, 410].includes(e.status)) throw e;
    }
    return null;
  }

  const erased = String(a.customer_name ?? '').startsWith('Redacted Customer');
  const email = erased ? null : await customerEmailFor(a.tenant_id, a);
  const wantsMeet = !a.meet_link && (await isOnline(a.tenant_id, a));
  const body: Record<string, unknown> = {
    summary: `${a.service_name}${a.customer_name ? ` - ${a.customer_name}` : ''}`,
    description: [
      !erased && a.customer_id ? `Contact: ${a.customer_id}` : '',
      a.notes ? `Notes: ${a.notes}` : '',
      'Booked through Shwari. Change it in Shwari, not here.',
    ].filter(Boolean).join('\n'),
    status: 'confirmed',
    ...eventTimes(a, zone),
    // A guest can join the call without waiting to be let in.
    ...(email ? { attendees: [{ email }] } : erased ? { attendees: [] } : {}),
    ...(wantsMeet
      ? { conferenceData: { createRequest: { requestId: id, conferenceSolutionKey: { type: 'hangoutsMeet' } } } }
      : {}),
  };

  let event = await upsertEvent(token, calendarId, id, body);
  // Google sometimes finishes making the Meet room a moment later.
  if (wantsMeet && !meetOf(event)) event = await google.getEvent(token, calendarId, id);
  const link = meetOf(event);
  if (wantsMeet && !link) throw new google.GoogleError('The Meet link is not ready yet.', 503);
  return link ?? a.meet_link ?? null;
}

/** Send the link once for each link and time, in the chat and by email. */
async function deliverLink(a: any, link: string, zone: string): Promise<{ emailed: boolean; chatted: boolean }> {
  const none = { emailed: false, chatted: false };
  const key = `${link}|${new Date(a.starts_at).toISOString()}`;
  if (a.meet_link_sent === key || new Date(a.starts_at).getTime() < Date.now()) return none;

  // Claimed before sending, so two runs at once cannot both send.
  let claim = serviceClient.from('appointments').update({ meet_link_sent: key })
    .eq('tenant_id', a.tenant_id).eq('id', a.id);
  claim = a.meet_link_sent ? claim.eq('meet_link_sent', a.meet_link_sent) : claim.is('meet_link_sent', null);
  const { data: claimed } = await claim.select('id');
  if (!claimed?.length) return none;

  const { data: business } = await serviceClient.from('tenants')
    .select('business_name').eq('id', a.tenant_id).maybeSingle();
  const name = business?.business_name || 'us';
  const when = new Date(a.starts_at).toLocaleString('en-GB', {
    weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit', timeZone: zone,
  });
  const moved = Boolean(a.meet_link_sent);
  const text = `${moved ? 'New time for your' : 'Your'} ${a.service_name} with ${name}: ${when}.\nJoin on Google Meet: ${link}`;

  const chatted = await sendToChat(a, text).catch(() => false);

  let emailed = false;
  const email = await customerEmailFor(a.tenant_id, a);
  if (email && isBrevoConfigured()) {
    const r = await sendBrevoEmail({
      to: [{ email, name: a.customer_name || undefined }],
      subject: `${moved ? 'New time' : 'Confirmed'}: ${a.service_name} with ${name}`,
      htmlContent: `<div style="font-family:Arial,sans-serif;font-size:14px;line-height:1.6;color:#111827">
        <p>Hello${a.customer_name ? ` ${esc(a.customer_name)}` : ''},</p>
        <p>${moved ? 'The new time for your' : 'Your'} ${esc(a.service_name)} with ${esc(name)} is <strong>${esc(when)}</strong> (${esc(zone)}).</p>
        <p><a href="${esc(link)}" style="display:inline-block;background:#111827;color:#fff;text-decoration:none;padding:12px 22px;border-radius:8px">Join on Google Meet</a></p>
        <p>${esc(link)}</p></div>`,
      textContent: text,
      senderName: business?.business_name || undefined,
      tenantId: a.tenant_id,
      tags: ['meeting-link'],
    }).catch(() => ({ success: false }));
    emailed = r.success;
  }

  if (!chatted && !emailed) {
    await notify({
      tenantId: a.tenant_id,
      kind: 'delivery_failed',
      title: 'Send a meeting link yourself',
      body: `${a.customer_name || 'A customer'} could not be sent the Meet link for ${a.service_name} on ${when}. Open the booking to copy it.`,
      link: '/appointments',
      refId: `meet-${a.id}`,
    });
  }
  return { emailed, chatted };
}

async function sendToChat(a: any, text: string): Promise<boolean> {
  let q = serviceClient.from('conversations')
    .select('id, channel_type, channel_id, customer_id').eq('tenant_id', a.tenant_id);
  if (a.lead_id !== null && a.lead_id !== undefined) q = q.eq('lead_id', a.lead_id);
  else if (a.customer_id && a.channel_type) q = q.eq('customer_id', a.customer_id).eq('channel_type', a.channel_type);
  else return false;
  const { data } = await q.order('last_message_at', { ascending: false, nullsFirst: false }).limit(1);
  const conv = data?.[0];
  if (!conv || conv.channel_type === 'email') return false;

  // Web chat reads the transcript; everything else has to be sent, and Meta
  // drops free text to someone who has been quiet for a day.
  if (conv.channel_type !== 'webchat') {
    if (conv.channel_type !== 'telegram'
      && !windowIsOpen(await lastInboundAt(a.tenant_id, conv.channel_type, conv.customer_id))) return false;
    const provider = getProvider(conv.channel_type);
    const channelId = await liveChannelId(a.tenant_id, conv.channel_type, conv.channel_id);
    if (!provider || !channelId) return false;
    await provider.sendMessage(channelId, conv.customer_id, text, { tenantId: a.tenant_id, userId: '' });
  }
  const { error } = await serviceClient.from('conversation_messages').insert({
    tenant_id: a.tenant_id, conversation_id: conv.id, sender: 'agent', body: text,
    extracted: { agent: 'shwari', meeting_link: true },
  });
  await serviceClient.from('conversations')
    .update({ last_message_at: new Date().toISOString(), last_message_preview: 'Meeting link' })
    .eq('id', conv.id).eq('tenant_id', a.tenant_id);
  // For web chat the row is the delivery.
  return conv.channel_type !== 'webchat' || !error;
}

export async function syncAppointment(tenantId: string, appointmentId: string): Promise<SyncResult> {
  try {
    const conn = await connectionFor(tenantId);
    if (!live(conn)) return OFF;

    const { data: a } = await serviceClient.from('appointments').select('*')
      .eq('tenant_id', tenantId).eq('id', appointmentId).maybeSingle();
    if (!a) return OFF;
    const { data: business } = await serviceClient.from('tenants')
      .select('timezone').eq('id', tenantId).maybeSingle();
    const zone = safeTimezone(business?.timezone);
    const now = new Date().toISOString();

    // Only settle the row we actually wrote: if it changed meanwhile it stays dirty.
    const record = (fields: Record<string, unknown>) =>
      serviceClient.from('appointments').update(fields)
        .eq('tenant_id', tenantId).eq('id', a.id).eq('updated_at', a.updated_at);

    let link: string | null;
    try {
      link = await writeEvent(conn, a, zone);
    } catch (e) {
      const why = e instanceof Error ? e.message : 'unknown error';
      console.warn('[google] could not write a booking to the calendar:', why);
      await record({ calendar_state: 'failed', calendar_error: why.slice(0, 200), calendar_tried_at: now });
      await notify({
        tenantId,
        kind: 'delivery_failed',
        title: 'A booking is not in your Google Calendar yet',
        body: `${a.service_name} for ${a.customer_name || 'a customer'} is saved in Shwari. We will keep trying to add it to your calendar.`,
        link: '/appointments',
        refId: `calendar-${a.id}`,
      });
      return { ...OFF, state: 'failed' };
    }

    await record({ calendar_dirty: false, calendar_state: 'synced', calendar_error: null, calendar_tried_at: now, meet_link: link });
    const sent = link && a.status === 'scheduled'
      ? await deliverLink(a, link, zone)
      : { emailed: false, chatted: false };
    return { state: 'synced', meetLink: link, ...sent };
  } catch (e) {
    console.warn('[google] sync failed:', e instanceof Error ? e.message : e);
    return { ...OFF, state: 'failed' };
  }
}

/** Anything still behind: retries, erasures, and the bookings copied on connect. */
export async function syncDirtyAppointments(
  opts: { tenantId?: string; limit?: number; budgetMs?: number } = {},
): Promise<number> {
  const stopAt = Date.now() + (opts.budgetMs ?? 15_000);
  let q = serviceClient.from('google_connections').select('tenant_id').eq('status', 'active');
  if (opts.tenantId) q = q.eq('tenant_id', opts.tenantId);
  const { data: connected, error } = await q;
  if (error || !connected?.length) return 0;

  const { data: rows } = await serviceClient.from('appointments').select('id, tenant_id')
    .in('tenant_id', connected.map((c) => c.tenant_id))
    .eq('calendar_dirty', true)
    .gte('starts_at', new Date(Date.now() - 86_400_000).toISOString())
    // Never tried first, then the longest ago, so one stuck row cannot block the rest.
    .order('calendar_tried_at', { ascending: true, nullsFirst: true })
    .limit(opts.limit ?? 20);

  let done = 0;
  for (const row of rows ?? []) {
    if (Date.now() > stopAt) break;
    if ((await syncAppointment(row.tenant_id, row.id)).state === 'synced') done++;
  }
  return done;
}

/**
 * When the owner is busy in their own calendar. Null when that is not known:
 * not connected, or Google could not be asked.
 */
export async function ownerBusy(
  tenantId: string, from: string, to: string,
): Promise<Array<{ start: string; end: string }> | null> {
  const conn = await connectionFor(tenantId);
  if (!live(conn)) return null;
  try {
    return await google.queryBusy(await accessToken(conn), from, to);
  } catch (e) {
    console.warn('[google] could not read busy times:', e instanceof Error ? e.message : e);
    await notify({
      tenantId,
      kind: 'delivery_failed',
      title: 'Your Google Calendar could not be checked',
      body: 'A time was offered or booked without checking your Google Calendar. Look over today\'s bookings.',
      link: '/appointments',
      refId: `busy-${tenantId}-${new Date().toISOString().slice(0, 10)}`,
    });
    return null;
  }
}

/** Finish connecting: keep the token, make the calendar, queue what is coming up. */
export async function completeConnection(input: { tenantId: string; userId: string; code: string }): Promise<{ email: string }> {
  const tokens = await google.exchangeCode(input.code);
  if (!google.CALENDAR_SCOPES.every((s) => tokens.scopes.includes(s))) {
    await google.revokeToken(tokens.refreshToken || tokens.accessToken);
    throw new google.GoogleError('Both calendar boxes need to be ticked on the Google screen.', 400, 'scopes');
  }
  if (!tokens.refreshToken) throw new google.GoogleError('Google did not give lasting access. Try again.', 400);

  const { data: business } = await serviceClient.from('tenants')
    .select('timezone').eq('id', input.tenantId).maybeSingle();
  const previous = await connectionFor(input.tenantId);

  let calendarId = previous?.calendar_id ?? null;
  if (calendarId) {
    // Another account, or the owner deleted it: make a new one.
    await google.getCalendar(tokens.accessToken, calendarId).catch(() => { calendarId = null; });
  }
  const newCalendar = !calendarId;
  calendarId ??= (await google.createCalendar(tokens.accessToken, CALENDAR_NAME, safeTimezone(business?.timezone))).id;

  const { error } = await serviceClient.from('google_connections').upsert({
    tenant_id: input.tenantId,
    google_email: tokens.email || null,
    refresh_token_encrypted: encryptToken(tokens.refreshToken),
    calendar_id: calendarId,
    status: 'active',
    connected_by: input.userId,
    connected_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  }, { onConflict: 'tenant_id' });
  if (error) throw new Error(error.message);

  // A link belongs to an event in the old calendar, so a new calendar starts clean.
  await serviceClient.from('appointments')
    .update({ calendar_dirty: true, calendar_tried_at: null, ...(newCalendar ? { meet_link: null } : {}) })
    .eq('tenant_id', input.tenantId)
    .eq('status', 'scheduled')
    .gte('starts_at', new Date().toISOString());

  return { email: tokens.email };
}

export async function disconnect(tenantId: string): Promise<void> {
  const conn = await connectionFor(tenantId);
  if (!conn) return;
  if (conn.refresh_token_encrypted) {
    let token = '';
    try { token = decryptToken(conn.refresh_token_encrypted); } catch { /* nothing to revoke */ }
    // Revoking would end the Drive connection too: both belong to one grant.
    const { data: drive } = await serviceClient
      .from('drive_connections').select('status').eq('tenant_id', tenantId).maybeSingle();
    if (token && drive?.status !== 'active') await google.revokeToken(token);
  }
  const { error } = await serviceClient.from('google_connections')
    .update({ refresh_token_encrypted: null, status: 'disconnected', updated_at: new Date().toISOString() })
    .eq('tenant_id', tenantId);
  if (error) throw new Error(error.message);
}
