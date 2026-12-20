import { createCipheriv, createECDH, createPrivateKey, hkdfSync, randomBytes, sign } from 'node:crypto';
import { serviceClient } from '../supabase.js';
import { encryptToken, decryptToken } from './meta/tokens.js';

/**
 * Pop-ups that reach a phone or computer with the app closed (Web Push).
 *
 * The message is encrypted for the one browser that asked (RFC 8291) and signed
 * with this server's own key (VAPID, RFC 8292), so no third-party library or
 * account is needed. The key pair is made on first use and stored in
 * `push_keys`, the private half encrypted: there is no secret to set by hand.
 */

export interface PushSubscriptionInput {
  endpoint: string;
  keys: { p256dh: string; auth: string };
}

export interface PushMessage {
  title: string;
  body: string;
  link: string;
  /** A second push with the same tag replaces the first. */
  tag: string;
}

/**
 * The browsers' own push services. The address comes from the client, so
 * anything else would let a member point this server at a host of their choice.
 */
const PUSH_HOSTS = [
  /^fcm\.googleapis\.com$/, /(^|\.)push\.apple\.com$/,
  /^updates\.push\.services\.mozilla\.com$/, /\.notify\.windows\.com$/,
];

export function parseSubscription(input: unknown): PushSubscriptionInput | null {
  const s = input as Partial<PushSubscriptionInput> | null;
  const endpoint = typeof s?.endpoint === 'string' ? s.endpoint : '';
  const p256dh = typeof s?.keys?.p256dh === 'string' ? s.keys.p256dh : '';
  const auth = typeof s?.keys?.auth === 'string' ? s.keys.auth : '';
  if (endpoint.length > 1000) return null;
  try {
    const url = new URL(endpoint);
    if (url.protocol !== 'https:' || url.port || !PUSH_HOSTS.some((h) => h.test(url.hostname))) return null;
  } catch {
    return null;
  }
  const point = Buffer.from(p256dh, 'base64url');
  if (point.length !== 65 || point[0] !== 4 || Buffer.from(auth, 'base64url').length !== 16) return null;
  return { endpoint, keys: { p256dh, auth } };
}

/** RFC 8291 `aes128gcm`: the body only the subscribing browser can read. */
export function encryptPayload(sub: PushSubscriptionInput, payload: string): Buffer {
  const browserKey = Buffer.from(sub.keys.p256dh, 'base64url');
  const auth = Buffer.from(sub.keys.auth, 'base64url');
  const ecdh = createECDH('prime256v1');
  const serverKey = ecdh.generateKeys();
  const secret = ecdh.computeSecret(browserKey);
  const salt = randomBytes(16);
  const info = Buffer.concat([Buffer.from('WebPush: info\0'), browserKey, serverKey]);
  const ikm = Buffer.from(hkdfSync('sha256', secret, auth, info, 32));
  const key = Buffer.from(hkdfSync('sha256', ikm, salt, 'Content-Encoding: aes128gcm\0', 16));
  const nonce = Buffer.from(hkdfSync('sha256', ikm, salt, 'Content-Encoding: nonce\0', 12));
  const cipher = createCipheriv('aes-128-gcm', key, nonce);
  // 0x02 marks the last (here the only) record.
  const sealed = Buffer.concat([cipher.update(Buffer.from(payload)), cipher.update(Buffer.from([2])), cipher.final(), cipher.getAuthTag()]);
  const header = Buffer.alloc(21);
  salt.copy(header, 0);
  header.writeUInt32BE(4096, 16);
  header.writeUInt8(serverKey.length, 20);
  return Buffer.concat([header, serverKey, sealed]);
}

interface VapidKeys { publicKey: string; privateKey: string }

let cached: VapidKeys | null = null;

/** The server's key pair, made once. Null until migration 0045 is applied. */
export async function vapidKeys(): Promise<VapidKeys | null> {
  if (cached) return cached;
  const read = () => serviceClient.from('push_keys').select('public_key, private_key_encrypted').eq('id', 1).maybeSingle();
  let { data, error } = await read();
  if (error) return null;
  if (!data) {
    const ecdh = createECDH('prime256v1');
    const publicKey = ecdh.generateKeys().toString('base64url');
    const made = await serviceClient.from('push_keys').insert({
      id: 1, public_key: publicKey, private_key_encrypted: encryptToken(ecdh.getPrivateKey().toString('base64url')),
    });
    // 23505: another instance made it first; theirs is the one.
    if (made.error && made.error.code !== '23505') return null;
    ({ data } = await read());
  }
  const row = data as { public_key: string; private_key_encrypted: string } | null;
  if (!row) return null;
  cached = { publicKey: row.public_key, privateKey: decryptToken(row.private_key_encrypted) };
  return cached;
}

function vapidHeader(endpoint: string, keys: VapidKeys): string {
  const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const unsigned = `${b64({ typ: 'JWT', alg: 'ES256' })}.${b64({
    aud: new URL(endpoint).origin,
    exp: Math.floor(Date.now() / 1000) + 12 * 3600,
    sub: 'mailto:alerts@tryavora.space',
  })}`;
  const point = Buffer.from(keys.publicKey, 'base64url');
  const key = createPrivateKey({
    format: 'jwk',
    key: {
      kty: 'EC', crv: 'P-256', d: keys.privateKey,
      x: point.subarray(1, 33).toString('base64url'), y: point.subarray(33, 65).toString('base64url'),
    },
  });
  const signature = sign('sha256', Buffer.from(unsigned), { key, dsaEncoding: 'ieee-p1363' }).toString('base64url');
  return `vapid t=${unsigned}.${signature}, k=${keys.publicKey}`;
}

export async function saveSubscription(tenantId: string, userId: string, sub: PushSubscriptionInput): Promise<boolean> {
  const { error } = await serviceClient.from('push_subscriptions').upsert(
    { tenant_id: tenantId, user_id: userId, endpoint: sub.endpoint, p256dh: sub.keys.p256dh, auth: sub.keys.auth },
    { onConflict: 'tenant_id,endpoint' }
  );
  if (error) console.warn('[push] could not save a subscription:', error.message);
  return !error;
}

/** This device stops hearing about every business it was signed up for. */
export async function removeSubscription(userId: string, endpoint: string): Promise<void> {
  await serviceClient.from('push_subscriptions').delete().eq('user_id', userId).eq('endpoint', endpoint);
}

export interface PushResult { ok: boolean; reason?: string }

/** Push to every device of everyone still on the team. Missing tables mean none. */
export async function sendPush(tenantId: string, message: PushMessage): Promise<PushResult[]> {
  const { data: subs, error } = await serviceClient
    .from('push_subscriptions').select('id, user_id, endpoint, p256dh, auth').eq('tenant_id', tenantId).limit(100);
  if (error || !subs?.length) return [];
  const [{ data: members }, keys] = await Promise.all([
    serviceClient.from('tenant_users').select('user_id').eq('tenant_id', tenantId),
    vapidKeys(),
  ]);
  if (!keys) return [];
  const team = new Set((members ?? []).map((m: any) => m.user_id));
  const payload = JSON.stringify({ ...message, body: message.body.slice(0, 500) });

  return Promise.all(subs.filter((s: any) => team.has(s.user_id)).map(async (s: any): Promise<PushResult> => {
    try {
      const sub = parseSubscription({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } });
      if (!sub) return { ok: false, reason: 'That device sent an address we cannot use.' };
      const res = await fetch(sub.endpoint, {
        method: 'POST',
        headers: {
          authorization: vapidHeader(sub.endpoint, keys),
          'content-encoding': 'aes128gcm',
          'content-type': 'application/octet-stream',
          ttl: '86400',
          urgency: 'high',
        },
        body: new Uint8Array(encryptPayload(sub, payload)),
        signal: AbortSignal.timeout(10_000),
      });
      if (res.ok) return { ok: true };
      // The browser has forgotten this subscription: so do we.
      if (res.status === 404 || res.status === 410) {
        await serviceClient.from('push_subscriptions').delete().eq('id', s.id);
      }
      return { ok: false, reason: `The device's push service refused it (${res.status}).` };
    } catch (e) {
      console.warn('[push] could not send:', e instanceof Error ? e.message : e);
      return { ok: false, reason: 'The push service could not be reached.' };
    }
  }));
}
