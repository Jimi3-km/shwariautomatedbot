/**
 * A business's TikTok connection: the signed round trip through TikTok, and
 * the stored, encrypted tokens.
 */
import crypto from 'node:crypto';
import { serviceClient } from '../../supabase.js';
import { OFFICIAL_APP_URL } from '../authEmail.js';
import { encryptToken } from '../meta/tokens.js';
import { decryptToken } from '../meta/tokens.js';
import { authorizeUrl, exchangeCode, refreshTokens, type TikTokApp } from './oauth.js';

const STATE_MAX_AGE_MS = 30 * 60_000;
const CREATOR_URL = 'https://open.tiktokapis.com/v2/post/publish/creator_info/query/';

const env = (name: string) => (process.env[name] ?? '').trim();

function app(): TikTokApp {
  return {
    // TIK_ is the name the keys were first saved under on the host.
    clientKey: env('TIKTOK_CLIENT_KEY') || env('TIK_CLIENT_KEY'),
    clientSecret: env('TIKTOK_CLIENT_SECRET') || env('TIK_CLIENT_SECRET'),
    redirectUri: env('TIKTOK_REDIRECT_URI') || `${OFFICIAL_APP_URL}/api/tiktok/callback`,
  };
}

export function tiktokConfigured(): boolean {
  return Boolean(app().clientKey && app().clientSecret && env('META_TOKEN_ENCRYPTION_KEY'));
}

/** The table arrives with migration 0049. */
function missingTable(error: { code?: string } | null): boolean {
  return error?.code === '42P01' || error?.code === 'PGRST205';
}

export class TikTokConnectError extends Error {}

// --- the round trip through TikTok ------------------------------------------

export interface TikTokState { tenantId: string; userId: string; returnTo: string; issued: number }

const sign = (payload: string) =>
  crypto.createHmac('sha256', app().clientSecret).update(payload).digest('base64url');

export function createState(input: Omit<TikTokState, 'issued'>): string {
  const payload = Buffer.from(JSON.stringify({ ...input, issued: Date.now() })).toString('base64url');
  return `${payload}.${sign(payload)}`;
}

export function readState(state: string): TikTokState | null {
  if (!app().clientSecret) return null;
  const [payload, mac] = String(state ?? '').split('.');
  if (!payload || !mac) return null;
  const a = Buffer.from(mac);
  const b = Buffer.from(sign(payload));
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString()) as TikTokState;
    return Date.now() - parsed.issued <= STATE_MAX_AGE_MS ? parsed : null;
  } catch {
    return null;
  }
}

export const connectUrl = (state: string) => authorizeUrl(app(), state);

// --- the stored connection ---------------------------------------------------

export async function connectionStatus(tenantId: string) {
  const { data, error } = await serviceClient.from('tiktok_connections')
    .select('nickname, refresh_expires_at').eq('tenant_id', tenantId).limit(1);
  if (error) {
    if (missingTable(error)) return { available: false, connected: false, expired: false, nickname: null };
    throw new Error('Could not read the TikTok connection');
  }
  const row = data?.[0];
  const expired = Boolean(row) && Date.parse(row!.refresh_expires_at) <= Date.now();
  return {
    available: tiktokConfigured(),
    connected: Boolean(row) && !expired,
    expired,
    nickname: (row?.nickname as string | null) ?? null,
  };
}

/** The account's display name. Connecting still works if TikTok will not say. */
async function nicknameOf(accessToken: string): Promise<string | null> {
  try {
    const res = await fetch(CREATOR_URL, {
      method: 'POST',
      headers: { authorization: `Bearer ${accessToken}`, 'content-type': 'application/json; charset=UTF-8' },
      signal: AbortSignal.timeout(8_000),
    });
    const body = (await res.json()) as { data?: { creator_nickname?: string } };
    return body.data?.creator_nickname ?? null;
  } catch {
    return null;
  }
}

export async function completeConnection(input: { tenantId: string; userId: string; code: string }) {
  const tokens = await exchangeCode(app(), input.code);
  if (!tokens.scopes.includes('video.publish')) {
    throw new TikTokConnectError('TikTok did not allow posting. Press Connect again and allow it.');
  }
  const nickname = await nicknameOf(tokens.accessToken);
  const { error } = await serviceClient.from('tiktok_connections').upsert({
    tenant_id: input.tenantId,
    open_id: tokens.openId,
    nickname,
    access_token_encrypted: encryptToken(tokens.accessToken),
    refresh_token_encrypted: encryptToken(tokens.refreshToken),
    access_expires_at: tokens.accessExpiresAt.toISOString(),
    refresh_expires_at: tokens.refreshExpiresAt.toISOString(),
    scopes: tokens.scopes,
    connected_by: input.userId,
    updated_at: new Date().toISOString(),
  }, { onConflict: 'tenant_id' });
  if (error) throw new Error(`Could not store the TikTok connection (${error.code})`);
  return { nickname };
}

/** True when a connection is stored. Any failure reads as not connected. */
export async function tiktokConnected(tenantId: string): Promise<boolean> {
  try {
    const { data, error } = await serviceClient.from('tiktok_connections')
      .select('tenant_id').eq('tenant_id', tenantId).limit(1);
    return !error && Array.isArray(data) && data.length > 0;
  } catch {
    return false;
  }
}

/**
 * A usable access token, or null when the business has to connect again.
 * TikTok replaces the refresh token on every use, so the new pair is saved
 * before it is handed out.
 */
export async function accessTokenFor(tenantId: string): Promise<string | null> {
  const read = async () => {
    const { data, error } = await serviceClient.from('tiktok_connections')
      .select('access_token_encrypted, refresh_token_encrypted, access_expires_at, refresh_expires_at')
      .eq('tenant_id', tenantId).limit(1);
    return error ? null : data?.[0] ?? null;
  };
  const fresh = (row: { access_expires_at: string }) => Date.parse(row.access_expires_at) > Date.now() + 5 * 60_000;

  const row = await read();
  if (!row) return null;
  if (fresh(row)) return decryptToken(row.access_token_encrypted);
  if (Date.parse(row.refresh_expires_at) <= Date.now()) return null;

  try {
    const tokens = await refreshTokens(app(), decryptToken(row.refresh_token_encrypted));
    const { error } = await serviceClient.from('tiktok_connections').update({
      access_token_encrypted: encryptToken(tokens.accessToken),
      refresh_token_encrypted: encryptToken(tokens.refreshToken),
      access_expires_at: tokens.accessExpiresAt.toISOString(),
      refresh_expires_at: tokens.refreshExpiresAt.toISOString(),
      updated_at: new Date().toISOString(),
    }).eq('tenant_id', tenantId);
    if (error) console.error('[tiktok] could not save the new tokens:', error.code);
    return tokens.accessToken;
  } catch (e) {
    console.warn('[tiktok] refresh failed:', e instanceof Error ? e.message : e);
    // Another run may have refreshed a moment ago.
    const again = await read();
    return again && fresh(again) ? decryptToken(again.access_token_encrypted) : null;
  }
}

export interface CreatorInfo {
  nickname: string | null;
  username: string | null;
  privacyOptions: string[];
  commentDisabled: boolean;
  duetDisabled: boolean;
  stitchDisabled: boolean;
  maxVideoSeconds: number | null;
}

/** What TikTok says this account may do right now, or null when it will not say. */
export async function creatorInfo(accessToken: string): Promise<CreatorInfo | null> {
  try {
    const res = await fetch(CREATOR_URL, {
      method: 'POST',
      headers: { authorization: `Bearer ${accessToken}`, 'content-type': 'application/json; charset=UTF-8' },
      signal: AbortSignal.timeout(8_000),
    });
    const body = (await res.json()) as { data?: Record<string, unknown>; error?: { code?: string } };
    const d = body.data;
    if (body.error?.code !== 'ok' || !d) return null;
    return {
      nickname: typeof d.creator_nickname === 'string' ? d.creator_nickname : null,
      username: typeof d.creator_username === 'string' ? d.creator_username : null,
      privacyOptions: Array.isArray(d.privacy_level_options) ? d.privacy_level_options.map(String) : [],
      commentDisabled: d.comment_disabled === true,
      duetDisabled: d.duet_disabled === true,
      stitchDisabled: d.stitch_disabled === true,
      maxVideoSeconds: Number(d.max_video_post_duration_sec) || null,
    };
  } catch {
    return null;
  }
}

export async function disconnect(tenantId: string): Promise<void> {
  const { error } = await serviceClient.from('tiktok_connections').delete().eq('tenant_id', tenantId);
  if (error && !missingTable(error)) throw new Error('Could not disconnect TikTok');
}
