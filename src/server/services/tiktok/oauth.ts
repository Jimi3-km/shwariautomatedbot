/**
 * TikTok Login Kit (web): the address an owner is sent to, and the two token
 * calls.
 *
 * TikTok replaces the refresh token every time it is used, and the old one
 * stops working. Whoever calls `refreshTokens` must save the whole result
 * before doing anything else with it.
 */

const AUTHORIZE_URL = 'https://www.tiktok.com/v2/auth/authorize/';
const TOKEN_URL = 'https://open.tiktokapis.com/v2/oauth/token/';
const TIMEOUT_MS = 20_000;

export const TIKTOK_SCOPES = ['user.info.basic', 'video.publish'];

export interface TikTokApp {
  clientKey: string;
  clientSecret: string;
  redirectUri: string;
}

export interface TikTokTokens {
  openId: string;
  accessToken: string;
  refreshToken: string;
  accessExpiresAt: Date;
  refreshExpiresAt: Date;
  scopes: string[];
}

export function authorizeUrl(app: TikTokApp, state: string): string {
  const query = new URLSearchParams({
    client_key: app.clientKey,
    scope: TIKTOK_SCOPES.join(','),
    response_type: 'code',
    redirect_uri: app.redirectUri,
    state,
  });
  return `${AUTHORIZE_URL}?${query}`;
}

async function token(params: Record<string, string>, now: Date): Promise<TikTokTokens> {
  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(params),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const body = (await res.json().catch(() => null)) as Record<string, unknown> | null;
  if (!res.ok || !body?.access_token || !body.refresh_token) {
    // Only TikTok's short error name: the body of a token call can hold secrets.
    throw new Error(`TikTok did not give a token (${String(body?.error ?? res.status)})`);
  }
  const after = (seconds: unknown) => new Date(now.getTime() + Number(seconds) * 1000);
  return {
    openId: String(body.open_id),
    accessToken: String(body.access_token),
    refreshToken: String(body.refresh_token),
    accessExpiresAt: after(body.expires_in),
    refreshExpiresAt: after(body.refresh_expires_in),
    scopes: String(body.scope ?? '').split(',').filter(Boolean),
  };
}

export const exchangeCode = (app: TikTokApp, code: string, now = new Date()) =>
  token({
    client_key: app.clientKey,
    client_secret: app.clientSecret,
    code,
    grant_type: 'authorization_code',
    redirect_uri: app.redirectUri,
  }, now);

export const refreshTokens = (app: TikTokApp, refreshToken: string, now = new Date()) =>
  token({
    client_key: app.clientKey,
    client_secret: app.clientSecret,
    grant_type: 'refresh_token',
    refresh_token: refreshToken,
  }, now);
