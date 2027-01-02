/**
 * A business's own Google Drive as the home of its photos and videos.
 *
 * The scope is drive.file: Shwari sees only the files it put there itself.
 *
 * A library item kept in Drive has the path `drive:<fileId>.<ext>` and a URL on
 * our own API that streams it. Publishing needs a plain public file, so a copy
 * is put in storage just before a post goes out and removed once it has.
 */
import crypto from 'node:crypto';
import { serviceClient } from '../../supabase.js';
import { encryptToken, decryptToken } from '../meta/tokens.js';
import { notify } from '../notify.js';
import { OFFICIAL_APP_URL } from '../authEmail.js';
import * as google from './api.js';

export const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.file';
const API = 'https://www.googleapis.com/drive/v3';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3';
const FOLDER_MIME = 'application/vnd.google-apps.folder';
const BUCKET = 'post-media';
const STAGE = 'tmp';
const TIMEOUT_MS = 10_000;
const TRANSFER_MS = 60_000;

export const MEDIA_EXT: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'video/mp4': 'mp4' };
const MIME: Record<string, string> = { jpg: 'image/jpeg', png: 'image/png', mp4: 'video/mp4' };

export class DriveError extends Error {
  /** `retry` marks a passing fault: nothing is wrong with the post itself. */
  constructor(message: string, readonly retry = false) {
    super(message);
  }
}

const NOT_CONNECTED = 'Google Drive is not connected. Reconnect it on the Integrations page, then reschedule this post.';

// --- references ---------------------------------------------------------------

export interface DriveRef { tenantId: string; fileId: string; ext: string }

const PATH = /^drive:([A-Za-z0-9_-]{10,200})\.(jpg|png|mp4)$/;
const URL_PATH = /\/api\/drive-media\/([0-9a-f-]{36})\/([A-Za-z0-9_-]{10,200})\.(jpg|png|mp4)\?s=/i;

export const drivePath = (fileId: string, ext: string) => `drive:${fileId}.${ext}`;

export function parseDrivePath(path: string | null | undefined): { fileId: string; ext: string } | null {
  const m = PATH.exec(path ?? '');
  return m ? { fileId: m[1], ext: m[2] } : null;
}

export function parseDriveUrl(url: string | null | undefined): DriveRef | null {
  const m = URL_PATH.exec(url ?? '');
  return m ? { tenantId: m[1], fileId: m[2], ext: m[3] } : null;
}

/** Signs a media address, so a file is only served for the business it was saved for. */
export function mediaSignature(tenantId: string, fileId: string): string {
  const key = (process.env.META_TOKEN_ENCRYPTION_KEY ?? '').trim();
  if (!key) throw new DriveError('Drive is not set up on this server.');
  return crypto.createHmac('sha256', key).update(`drive-media:${tenantId}:${fileId}`).digest('base64url');
}

export const mediaUrl = (tenantId: string, fileId: string, ext: string) =>
  `${OFFICIAL_APP_URL}/api/drive-media/${tenantId}/${fileId}.${ext}?s=${mediaSignature(tenantId, fileId)}`;

// --- the connection -----------------------------------------------------------

export interface DriveConnection {
  tenant_id: string;
  google_email: string | null;
  refresh_token_encrypted: string | null;
  folder_id: string | null;
  posted_folder_id: string | null;
  status: 'active' | 'broken' | 'disconnected';
}

export async function driveConnectionFor(tenantId: string): Promise<DriveConnection | null> {
  // An error here is the migration not being applied: nothing is connected.
  const { data, error } = await serviceClient
    .from('drive_connections').select('*').eq('tenant_id', tenantId).maybeSingle();
  return error ? null : (data as DriveConnection | null);
}

/** The connection, only when it can be used. */
export async function liveDrive(tenantId: string): Promise<DriveConnection | null> {
  const c = await driveConnectionFor(tenantId);
  return c && c.status === 'active' && c.refresh_token_encrypted && c.folder_id && google.googleConfigured() ? c : null;
}

const accessTokens = new Map<string, { value: string; until: number }>();

async function accessToken(conn: DriveConnection): Promise<string> {
  const key = `${conn.tenant_id}:${conn.refresh_token_encrypted}`;
  const hit = accessTokens.get(key);
  if (hit && hit.until > Date.now()) return hit.value;
  try {
    const t = await google.refreshAccessToken(decryptToken(conn.refresh_token_encrypted!));
    accessTokens.set(key, { value: t.accessToken, until: Date.now() + (t.expiresIn - 60) * 1000 });
    return t.accessToken;
  } catch (e) {
    if (e instanceof google.GoogleError && e.reason === 'invalid_grant') {
      await serviceClient.from('drive_connections')
        .update({ status: 'broken', updated_at: new Date().toISOString() }).eq('tenant_id', conn.tenant_id);
      await notify({
        tenantId: conn.tenant_id,
        kind: 'channel_down',
        title: 'Google Drive needs reconnecting',
        body: 'Shwari can no longer reach your files, so posts that use them cannot go out.',
        link: '/integrations',
        refId: `drive:${conn.refresh_token_encrypted!.slice(-12)}`,
      });
      throw new DriveError(NOT_CONNECTED);
    }
    throw new DriveError('Google Drive could not be reached.', true);
  }
}

async function request(token: string, url: string, init: RequestInit = {}, timeout = TIMEOUT_MS): Promise<Response> {
  let res: Response;
  try {
    res = await fetch(url, {
      ...init,
      headers: { authorization: `Bearer ${token}`, ...(init.headers as Record<string, string> | undefined) },
      signal: AbortSignal.timeout(timeout),
    });
  } catch {
    throw new DriveError('Google Drive could not be reached.', true);
  }
  if (res.ok) return res;
  const body: any = await res.json().catch(() => ({}));
  const reason = String(body?.error?.errors?.[0]?.reason ?? '');
  if (reason === 'storageQuotaExceeded') throw new DriveError('Your Google Drive is full. Free some space in it and try again.');
  if (res.status === 404) throw new DriveError('That file is no longer in your Google Drive.');
  throw new DriveError(`Google Drive refused the request (${res.status}).`, res.status === 429 || res.status >= 500);
}

async function createFolder(token: string, name: string, parent?: string): Promise<string> {
  const res = await request(token, `${API}/files?fields=id`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name, mimeType: FOLDER_MIME, ...(parent ? { parents: [parent] } : {}) }),
  });
  return String(((await res.json()) as { id: string }).id);
}

async function folderExists(token: string, id: string): Promise<boolean> {
  try {
    const res = await request(token, `${API}/files/${id}?fields=trashed`);
    return !((await res.json()) as { trashed?: boolean }).trashed;
  } catch {
    return false;
  }
}

export async function completeDriveConnection(input: { tenantId: string; userId: string; code: string }): Promise<{ email: string }> {
  const tokens = await google.exchangeCode(input.code);
  if (!tokens.scopes.includes(DRIVE_SCOPE)) {
    throw new google.GoogleError('The Google Drive box needs to be ticked on the Google screen.', 400, 'scopes');
  }
  if (!tokens.refreshToken) throw new google.GoogleError('Google did not give lasting access. Try again.', 400);

  const previous = await driveConnectionFor(input.tenantId);
  let folder = previous?.folder_id ?? null;
  let posted = previous?.posted_folder_id ?? null;
  if (folder && !(await folderExists(tokens.accessToken, folder))) folder = null;
  if (posted && (!folder || !(await folderExists(tokens.accessToken, posted)))) posted = null;
  folder ??= await createFolder(tokens.accessToken, 'Shwari posts');
  posted ??= await createFolder(tokens.accessToken, 'Posted', folder);

  const now = new Date().toISOString();
  const { error } = await serviceClient.from('drive_connections').upsert({
    tenant_id: input.tenantId,
    google_email: tokens.email || null,
    refresh_token_encrypted: encryptToken(tokens.refreshToken),
    folder_id: folder,
    posted_folder_id: posted,
    status: 'active',
    connected_by: input.userId,
    connected_at: now,
    updated_at: now,
  }, { onConflict: 'tenant_id' });
  if (error) throw new Error(error.message);
  return { email: tokens.email };
}

/**
 * Forget the token. It is not revoked: Google would take the business's
 * calendar connection away with it, as both belong to one grant.
 */
export async function disconnectDrive(tenantId: string): Promise<void> {
  const { error } = await serviceClient.from('drive_connections')
    .update({ refresh_token_encrypted: null, status: 'disconnected', updated_at: new Date().toISOString() })
    .eq('tenant_id', tenantId);
  if (error) throw new Error(error.message);
}

// --- files --------------------------------------------------------------------

/**
 * An address the browser can put one file into, straight to Google. `origin`
 * is the page that will do it; Google only allows that one.
 */
export async function createUploadSession(conn: DriveConnection, mime: string, origin: string): Promise<string> {
  const token = await accessToken(conn);
  const res = await request(token, `${UPLOAD}/files?uploadType=resumable&fields=id`, {
    method: 'POST',
    headers: { 'content-type': 'application/json; charset=UTF-8', 'x-upload-content-type': mime, origin },
    body: JSON.stringify({ name: `${crypto.randomUUID()}.${MEDIA_EXT[mime]}`, mimeType: mime, parents: [conn.folder_id] }),
  });
  const url = res.headers.get('location');
  if (!url) throw new DriveError('The upload could not be started. Please try again.', true);
  return url;
}

/** Save a file the server holds, such as a video it has just made. */
export async function uploadBuffer(conn: DriveConnection, buffer: Buffer, mime: string): Promise<string> {
  const session = await createUploadSession(conn, mime, OFFICIAL_APP_URL);
  const res = await request(await accessToken(conn), session, {
    method: 'PUT', headers: { 'content-type': mime }, body: new Uint8Array(buffer),
  }, TRANSFER_MS);
  return String(((await res.json()) as { id: string }).id);
}

export interface DriveFile { mime: string; size: number; parents: string[]; head: Buffer }

/** What Drive itself says about a file, and its first bytes. */
export async function inspectFile(conn: DriveConnection, fileId: string): Promise<DriveFile> {
  const token = await accessToken(conn);
  const meta = (await (await request(token, `${API}/files/${fileId}?fields=mimeType,size,parents,trashed`)).json()) as
    { mimeType?: string; size?: string; parents?: string[]; trashed?: boolean };
  if (meta.trashed) throw new DriveError('That file is no longer in your Google Drive.');
  const first = await request(token, `${API}/files/${fileId}?alt=media`, { headers: { range: 'bytes=0-15' } });
  return {
    mime: meta.mimeType ?? '',
    size: Number(meta.size ?? 0),
    parents: meta.parents ?? [],
    head: Buffer.from(await first.arrayBuffer()),
  };
}

/** The file as Drive sends it, for passing on to a browser. `range` is the browser's own header. */
export async function openFile(conn: DriveConnection, fileId: string, range?: string): Promise<Response> {
  const token = await accessToken(conn);
  return request(token, `${API}/files/${fileId}?alt=media`, range ? { headers: { range } } : {}, TRANSFER_MS);
}

export async function downloadFile(conn: DriveConnection, fileId: string): Promise<Buffer> {
  return Buffer.from(await (await openFile(conn, fileId)).arrayBuffer());
}

// --- publishing ---------------------------------------------------------------

interface Postable {
  id: string;
  tenant_id: string;
  media_url: string;
  extra_media?: Array<{ url: string; type: 'image' | 'video'; path?: string }> | null;
}

const stagePath = (post: { id: string; tenant_id: string }, ref: DriveRef) =>
  `${STAGE}/${post.tenant_id}/${post.id}/${ref.fileId}.${ref.ext}`;

/**
 * The post with each Drive file swapped for a temporary public copy. A post with
 * no Drive file comes back as it is. A copy already there is reused, so a video
 * Instagram is still processing keeps the address it was given.
 */
export async function stageForPublish<T extends Postable>(post: T): Promise<T> {
  const urls = [post.media_url, ...(post.extra_media ?? []).map((m) => m.url)];
  if (!urls.some((u) => parseDriveUrl(u))) return post;

  const conn = await liveDrive(post.tenant_id);
  if (!conn) throw new DriveError(NOT_CONNECTED);
  const storage = serviceClient.storage.from(BUCKET);

  const stage = async (url: string): Promise<string> => {
    const ref = parseDriveUrl(url);
    if (!ref) return url;
    if (ref.tenantId !== post.tenant_id) throw new DriveError('That file does not belong to this business.');
    const path = stagePath(post, ref);
    const publicUrl = storage.getPublicUrl(path).data.publicUrl;
    const there = await fetch(publicUrl, { method: 'HEAD', signal: AbortSignal.timeout(TIMEOUT_MS) })
      .then((r) => r.ok).catch(() => false);
    if (!there) {
      const { error } = await storage.upload(path, await downloadFile(conn, ref.fileId), {
        contentType: MIME[ref.ext], upsert: true,
      });
      if (error) throw new DriveError('The file could not be made ready to post.', true);
    }
    return publicUrl;
  };

  const staged: string[] = [];
  for (const url of urls) staged.push(await stage(url));
  const [first, ...rest] = staged;
  return {
    ...post,
    media_url: first,
    ...(post.extra_media?.length ? { extra_media: post.extra_media.map((m, i) => ({ ...m, url: rest[i] })) } : {}),
  };
}

/** Remove a post's temporary copies. Never throws. */
export async function unstage(post: { id: string; tenant_id: string }): Promise<void> {
  try {
    const storage = serviceClient.storage.from(BUCKET);
    const folder = `${STAGE}/${post.tenant_id}/${post.id}`;
    const { data } = await storage.list(folder, { limit: 100 });
    if (data?.length) await storage.remove(data.map((f) => `${folder}/${f.name}`));
  } catch (e) {
    console.warn('[drive] could not remove temporary copies:', e instanceof Error ? e.message : e);
  }
}

/**
 * After a post has gone out: once nothing else is waiting to use the item, take
 * it out of the library and move its files to "Posted" in Drive, with the
 * caption as their description. Never throws: the post is already public.
 */
export async function backUpPosted(post: Postable & { content_item_id: string | null; caption: string | null }): Promise<void> {
  try {
    const refs = [post.media_url, ...(post.extra_media ?? []).map((m) => m.url)]
      .map(parseDriveUrl)
      .filter((r): r is DriveRef => r !== null && r.tenantId === post.tenant_id);
    if (!refs.length) return;

    if (post.content_item_id) {
      const { data: waiting, error } = await serviceClient
        .from('scheduled_posts').select('id')
        .eq('tenant_id', post.tenant_id).eq('content_item_id', post.content_item_id)
        .in('status', ['proposed', 'approved', 'publishing']).neq('id', post.id).limit(1);
      if (error || waiting?.length) return;
      await serviceClient.from('content_items')
        .update({ status: 'archived', updated_at: new Date().toISOString() })
        .eq('tenant_id', post.tenant_id).eq('id', post.content_item_id);
    }

    const conn = await liveDrive(post.tenant_id);
    if (!conn?.posted_folder_id) return;
    const token = await accessToken(conn);
    for (const ref of refs) {
      const query = new URLSearchParams({ addParents: conn.posted_folder_id, removeParents: conn.folder_id!, fields: 'id' });
      await request(token, `${API}/files/${ref.fileId}?${query}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ description: (post.caption ?? '').slice(0, 2200) }),
      });
    }
  } catch (e) {
    console.warn('[drive] could not back up a posted file:', e instanceof Error ? e.message : e);
  }
}

/** Remove temporary copies left by posts that are no longer waiting to go out. */
export async function sweepStaged(): Promise<number> {
  const storage = serviceClient.storage.from(BUCKET);
  let removed = 0;
  const { data: tenants } = await storage.list(STAGE, { limit: 100 });
  for (const tenant of tenants ?? []) {
    const { data: folders } = await storage.list(`${STAGE}/${tenant.name}`, { limit: 100 });
    for (const folder of folders ?? []) {
      const { data: rows, error } = await serviceClient.from('scheduled_posts')
        .select('status').eq('tenant_id', tenant.name).eq('id', folder.name).limit(1);
      if (error || ['approved', 'publishing'].includes(rows?.[0]?.status)) continue;
      await unstage({ tenant_id: tenant.name, id: folder.name });
      removed++;
    }
  }
  return removed;
}
