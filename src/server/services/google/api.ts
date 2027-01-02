/**
 * The few Google endpoints Shwari calls, and nothing else.
 *
 * No token or client secret is ever logged or put in an error message.
 */
import crypto from 'node:crypto';
import { OFFICIAL_APP_URL } from '../authEmail.js';

export const CALENDAR_SCOPES = [
  // Create "Shwari bookings" and manage the events in it, and nothing else.
  'https://www.googleapis.com/auth/calendar.app.created',
  // When the owner is busy: times only, never what the event is.
  'https://www.googleapis.com/auth/calendar.freebusy',
];
const SCOPES = ['openid', 'email', ...CALENDAR_SCOPES];

const API = 'https://www.googleapis.com/calendar/v3';
const TIMEOUT_MS = 8_000;
const STATE_MAX_AGE_MS = 15 * 60_000;

const env = (name: string) => (process.env[name] ?? '').trim();
// Production holds these two under the short names.
const clientId = () => env('GOOGLE_OAUTH_CLIENT_ID') || env('CLIENT_ID');
const clientSecret = () => env('GOOGLE_OAUTH_CLIENT_SECRET') || env('CLIENT_SECRET');

export function googleConfigured(): boolean {
  return Boolean(clientId() && clientSecret() && env('META_TOKEN_ENCRYPTION_KEY'));
}

export function redirectUri(): string {
  return env('GOOGLE_OAUTH_REDIRECT_URI') || `${OFFICIAL_APP_URL}/api/auth/google/callback`;
}

export class GoogleError extends Error {
  constructor(message: string, readonly status: number, readonly reason = '') {
    super(message);
  }
}

// --- the round trip through Google ------------------------------------------

export interface OAuthState { tenantId: string; userId: string; returnTo: string; issued: number; purpose?: 'drive' }

const sign = (payload: string) =>
  crypto.createHmac('sha256', clientSecret()).update(payload).digest('base64url');

export function createOAuthState(input: Omit<OAuthState, 'issued'>): string {
  const payload = Buffer.from(JSON.stringify({ ...input, issued: Date.now() })).toString('base64url');
  return `${payload}.${sign(payload)}`;
}

export function readOAuthState(state: string): OAuthState | null {
  if (!clientSecret()) return null;
  const [payload, mac] = String(state ?? '').split('.');
  if (!payload || !mac) return null;
  const a = Buffer.from(mac);
  const b = Buffer.from(sign(payload));
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString()) as OAuthState;
    return Date.now() - parsed.issued <= STATE_MAX_AGE_MS ? parsed : null;
  } catch {
    return null;
  }
}

export function authorizeUrl(state: string, scopes: string[] = SCOPES): string {
  const q = new URLSearchParams({
    client_id: clientId(),
    redirect_uri: redirectUri(),
    response_type: 'code',
    scope: scopes.join(' '),
    // A refresh token is only returned with both of these.
    access_type: 'offline',
    prompt: 'consent',
    state,
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${q}`;
}

// --- tokens -----------------------------------------------------------------

async function tokenRequest(params: Record<string, string>): Promise<any> {
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: clientId(),
      client_secret: clientSecret(),
      ...params,
    }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const data: any = await res.json().catch(() => ({}));
  if (!res.ok) throw new GoogleError('Google refused the sign-in.', res.status, String(data.error ?? ''));
  return data;
}

export async function exchangeCode(code: string): Promise<{ accessToken: string; refreshToken: string; email: string; scopes: string[] }> {
  const data = await tokenRequest({ grant_type: 'authorization_code', code, redirect_uri: redirectUri() });
  let email = '';
  try {
    // Received straight from Google over TLS, so it is read, not verified.
    email = String(JSON.parse(Buffer.from(String(data.id_token).split('.')[1], 'base64url').toString()).email ?? '');
  } catch { /* the address is only shown to the owner */ }
  return {
    accessToken: String(data.access_token ?? ''),
    refreshToken: String(data.refresh_token ?? ''),
    email,
    scopes: String(data.scope ?? '').split(' '),
  };
}

export async function refreshAccessToken(refreshToken: string): Promise<{ accessToken: string; expiresIn: number }> {
  const data = await tokenRequest({ grant_type: 'refresh_token', refresh_token: refreshToken });
  return { accessToken: String(data.access_token), expiresIn: Number(data.expires_in) || 3600 };
}

export async function revokeToken(token: string): Promise<void> {
  await fetch('https://oauth2.googleapis.com/revoke', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ token }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  }).catch(() => undefined);
}

// --- calendar ---------------------------------------------------------------

async function call(accessToken: string, method: string, path: string, body?: unknown): Promise<any> {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: { authorization: `Bearer ${accessToken}`, ...(body ? { 'content-type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const data: any = res.status === 204 ? {} : await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new GoogleError(
      String(data?.error?.message ?? `Google answered ${res.status}.`).slice(0, 200),
      res.status,
      String(data?.error?.errors?.[0]?.reason ?? ''),
    );
  }
  return data;
}

const events = (calendarId: string) => `/calendars/${encodeURIComponent(calendarId)}/events`;
/** Never let Google email anyone: Shwari sends the link itself. */
const QUIET = 'sendUpdates=none&conferenceDataVersion=1';

export const createCalendar = (token: string, summary: string, timeZone: string) =>
  call(token, 'POST', '/calendars', { summary, timeZone }) as Promise<{ id: string }>;

export const getCalendar = (token: string, calendarId: string) =>
  call(token, 'GET', `/calendars/${encodeURIComponent(calendarId)}`) as Promise<{ id: string }>;

export const getEvent = (token: string, calendarId: string, eventId: string) =>
  call(token, 'GET', `${events(calendarId)}/${eventId}`);

export const insertEvent = (token: string, calendarId: string, body: unknown) =>
  call(token, 'POST', `${events(calendarId)}?${QUIET}`, body);

export const patchEvent = (token: string, calendarId: string, eventId: string, body: unknown) =>
  call(token, 'PATCH', `${events(calendarId)}/${eventId}?${QUIET}`, body);

export const deleteEvent = (token: string, calendarId: string, eventId: string) =>
  call(token, 'DELETE', `${events(calendarId)}/${eventId}?sendUpdates=none`);

export async function queryBusy(token: string, from: string, to: string): Promise<Array<{ start: string; end: string }>> {
  const data = await call(token, 'POST', '/freeBusy', { timeMin: from, timeMax: to, items: [{ id: 'primary' }] });
  const primary = data?.calendars?.primary;
  if (primary?.errors?.length) throw new GoogleError('Google could not read the busy times.', 502);
  return primary?.busy ?? [];
}
