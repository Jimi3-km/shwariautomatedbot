import crypto from 'node:crypto';
import { Router } from 'express';
import type { NextFunction, Request, Response } from 'express';
import multer from 'multer';
import { requireAuth, requireWrite, requireAdmin, handler } from '../auth.js';
import { serviceClient } from '../supabase.js';
import { parseInTimezone } from '../ai/time.js';
import {
  MarketingError, NOT_SET_UP, missingTable, isUuid,
  getSettings, saveSettings, instagramStatus, facebookStatus, postingPlatforms, isPlatform, PLATFORMS, platformName,
  loadGrounding, checkCaption, extraMedia, MAX_SLIDES,
  planWeek, approvePosts, updatePost, schedulePost, publishNow, songToPosts,
  type ContentItem, type MediaPart, type PostPatch, type Platform,
} from '../services/marketing.js';
import { mediaProblem } from '../services/tiktok/post.js';
import { tiktokConnected } from '../services/tiktok/connection.js';
import { sendReply } from '../services/comments.js';
import { dmSettings } from '../services/commentDm.js';
import { addMusic, deleteTrack, listTracks, signTrackUpload } from '../services/music.js';
import { logAuditEvent } from '../security/audit.js';
import { AudioError, cleanAudio, searchAudio } from '../services/instagramAudio.js';

export const marketingRouter = Router();

/**
 * Marketing: the content library, the posting calendar and its settings.
 *
 * Reads go through the caller's own session, so row level security decides
 * what they see. Every write goes through the service role, pinned to the
 * tenant the session resolved - never to an id in the body. Anything that
 * decides what the public sees (approving, publishing, the schedule) needs an
 * owner or admin.
 */

import {
  DriveError, createUploadSession, drivePath, inspectFile, liveDrive, mediaUrl, parseDrivePath, uploadBuffer,
} from '../services/google/drive.js';
import { safeReturnOrigin, requestOrigin } from '../config/origins.js';
import { OFFICIAL_APP_URL } from '../services/authEmail.js';

const BUCKET = 'post-media';
const IMAGE_LIMIT = 8 * 1024 * 1024;
const VIDEO_LIMIT = 100 * 1024 * 1024;

const TYPES: Record<string, { ext: string; kind: 'image' | 'video' }> = {
  'image/jpeg': { ext: 'jpg', kind: 'image' },
  'image/png': { ext: 'png', kind: 'image' },
  'video/mp4': { ext: 'mp4', kind: 'video' },
};

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: VIDEO_LIMIT, files: 1, fields: 12 },
  fileFilter: (_req, file, cb) => {
    if (TYPES[file.mimetype]) return cb(null, true);
    cb(new MarketingError('Upload a JPEG or PNG photo, or an MP4 video.', 415));
  },
});

/** multer, with its errors turned into the JSON the dashboard expects. */
function receiveFile(req: Request, res: Response, next: NextFunction) {
  upload.single('file')(req, res, (err: unknown) => {
    if (!err) return next();
    if (err instanceof MarketingError) return res.status(err.status).json({ error: err.message });
    if (err instanceof multer.MulterError) {
      return res.status(err.code === 'LIMIT_FILE_SIZE' ? 413 : 400).json({
        error: err.code === 'LIMIT_FILE_SIZE' ? 'That file is too large. Videos can be up to 100 MB.' : 'That upload was not valid.',
      });
    }
    console.error('[marketing] upload failed:', err);
    res.status(400).json({ error: 'That upload was not valid.' });
  });
}

/** Do the first bytes match what the file claims to be? */
function looksLike(buffer: Buffer, mime: string): boolean {
  if (mime === 'image/jpeg') return buffer.length > 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  if (mime === 'image/png') return buffer.length > 8 && buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  if (mime === 'video/mp4') return buffer.length > 12 && buffer.subarray(4, 8).toString('latin1') === 'ftyp';
  return false;
}

const CAROUSELS_NOT_SET_UP = 'Carousels are not set up on this workspace yet (a database update is pending).';
const VIDEO_ON_PAGE =
  'A post with several items can only include a video on Instagram. Untick Facebook Page, or use photos only.';

function refuseVideoCarouselOnPage(media: Array<{ type: 'image' | 'video'; url?: string }>, platforms: Platform[]): void {
  if (platforms.includes('tiktok') && media.length) {
    const [first, ...rest] = media.map((m) => ({ url: m.url ?? '', type: m.type }));
    const problem = mediaProblem({ media_url: first.url, media_type: first.type, extra_media: rest });
    if (problem) throw new MarketingError(problem);
  }
  if (media.length > 1 && platforms.includes('facebook') && media.some((m) => m.type === 'video')) {
    throw new MarketingError(VIDEO_ON_PAGE);
  }
}

/**
 * Check a file the browser put straight into storage. Its first bytes and its
 * size are read from storage itself, not taken from the browser's word.
 */
async function storedMedia(tenantId: string, path: string): Promise<MediaPart> {
  const inDrive = parseDrivePath(path);
  if (inDrive) return driveMedia(tenantId, inDrive.fileId, inDrive.ext);
  const match = /^([0-9a-f-]{36})\/[0-9a-f-]{36}\.(jpg|png|mp4)$/i.exec(path);
  if (!match || match[1] !== tenantId) throw new MarketingError('That upload was not valid.');
  const mime = match[2] === 'jpg' ? 'image/jpeg' : match[2] === 'png' ? 'image/png' : 'video/mp4';
  const url = serviceClient.storage.from(BUCKET).getPublicUrl(path).data.publicUrl;

  const res = await fetch(url, { headers: { range: 'bytes=0-15' }, signal: AbortSignal.timeout(10_000) });
  if (!res.ok) throw new MarketingError('A file did not finish uploading. Please try again.');
  const head = Buffer.from(await res.arrayBuffer());
  if (!looksLike(head, mime)) {
    throw new MarketingError('That file is not a JPEG or PNG photo or an MP4 video.', 415);
  }
  const { kind } = TYPES[mime];
  const size = Number(/\/(\d+)$/.exec(res.headers.get('content-range') ?? '')?.[1] ?? res.headers.get('content-length'));
  if (!(size <= (kind === 'image' ? IMAGE_LIMIT : VIDEO_LIMIT))) {
    throw new MarketingError('A file is too large. Photos can be up to 8 MB and videos up to 100 MB.', 413);
  }
  return { url, path, type: kind };
}

/** The same checks for a file the browser put into the business's Drive. */
async function driveMedia(tenantId: string, fileId: string, ext: string): Promise<MediaPart> {
  const drive = await liveDrive(tenantId);
  if (!drive) throw new MarketingError('Google Drive is not connected. Reconnect it on the Integrations page.', 409);
  const file = await inspectFile(drive, fileId);
  const type = TYPES[file.mime];
  if (!type || type.ext !== ext || !file.parents.includes(drive.folder_id!) || !looksLike(file.head, file.mime)) {
    throw new MarketingError('That file is not a JPEG or PNG photo or an MP4 video.', 415);
  }
  if (!(file.size <= (type.kind === 'image' ? IMAGE_LIMIT : VIDEO_LIMIT))) {
    throw new MarketingError('A file is too large. Photos can be up to 8 MB and videos up to 100 MB.', 413);
  }
  return { url: mediaUrl(tenantId, fileId, ext), path: drivePath(fileId, ext), type: type.kind };
}

// --- comments on posts -------------------------------------------------------

function registerCommentRoutes() {
  marketingRouter.get('/comments', requireAuth, route(async (req, res) => {
    const ctx = req.ctx!;
    const settings = await dmSettings(ctx.tenantId);
    const columns = 'id, platform, author_name, body, reply, status, error, created_at, replied_at';
    const [{ data, error }, { data: tenant }] = await Promise.all([
      ctx.db.from('post_comments')
        // Before migration 0046 the private-message columns do not exist.
        .select(settings ? `${columns}, dm_status, dm_text, dm_error` : columns)
        .eq('tenant_id', ctx.tenantId).order('created_at', { ascending: false }).limit(100),
      serviceClient.from('tenants').select('comment_auto_reply').eq('id', ctx.tenantId).maybeSingle(),
    ]);
    // Before migration 0043 there is nothing to list, which is not a fault.
    res.json({
      comments: error ? [] : data ?? [],
      available: !error,
      auto_reply: tenant?.comment_auto_reply === true,
      dm: settings,
    });
  }));

  marketingRouter.put('/comments/settings', requireAuth, requireAdmin, route(async (req, res) => {
    const patch: Record<string, unknown> = {};
    const { auto_reply, dm, keywords } = req.body ?? {};
    if (typeof auto_reply === 'boolean') patch.comment_auto_reply = auto_reply;
    if (typeof dm === 'boolean') patch.comment_dm = dm;
    if (Array.isArray(keywords)) {
      patch.comment_keywords = [...new Set(keywords.map((k) => text(k, 40).toLowerCase()).filter(Boolean))].slice(0, 30);
    }
    if (!Object.keys(patch).length) throw new MarketingError('There is nothing to save.', 400);
    const { error } = await serviceClient.from('tenants').update(patch).eq('id', req.ctx!.tenantId);
    if (error) throw new MarketingError('Comment replies are not set up yet (a database update is pending).', 503);
    res.json({ saved: true });
  }));

  // What goes out is public, so only an owner or admin sends it.
  marketingRouter.post('/comments/:id/reply', requireAuth, requireAdmin, route(async (req, res) => {
    const message = text(req.body?.message, 500);
    if (!message) throw new MarketingError('Write a reply first.', 400);
    if (!isUuid(req.params.id)) throw new MarketingError('That comment was not found.', 404);
    await sendReply(req.ctx!.tenantId, req.params.id, message);
    res.json({ sent: true });
  }));

  marketingRouter.post('/comments/:id/ignore', requireAuth, requireAdmin, route(async (req, res) => {
    if (!isUuid(req.params.id)) throw new MarketingError('That comment was not found.', 404);
    await serviceClient.from('post_comments').update({ status: 'ignored' })
      .eq('tenant_id', req.ctx!.tenantId).eq('id', req.params.id).eq('status', 'waiting');
    res.json({ ignored: true });
  }));
}
registerCommentRoutes();

/** Run a handler, answering a MarketingError with its own status and words. */
function route(fn: (req: Request, res: Response) => Promise<unknown>) {
  return handler(async (req, res) => {
    try {
      await fn(req, res);
    } catch (e) {
      if (e instanceof MarketingError) return res.status(e.status).json({ error: e.message });
      if (e instanceof DriveError) return res.status(502).json({ error: e.message });
      throw e;
    }
  });
}

const isAdmin = (req: Request) => req.ctx!.role === 'owner' || req.ctx!.role === 'admin';

function text(value: unknown, max: number): string {
  return typeof value === 'string' ? value.trim().slice(0, max) : '';
}

function parseWhen(value: unknown, timezone: string | null): Date | null {
  if (typeof value !== 'string' || !value.trim()) return null;
  return parseInTimezone(value.trim().slice(0, 40), timezone);
}

async function tenantTimezone(tenantId: string): Promise<string | null> {
  const { data } = await serviceClient.from('tenants').select('timezone').eq('id', tenantId).limit(1);
  return Array.isArray(data) && data[0] ? data[0].timezone ?? null : null;
}

/** What a library item is about: a product, a service, or a free label. */
async function resolveAbout(
  tenantId: string,
  body: Record<string, unknown>
): Promise<{ product_id: string | null; service_id: string | null; about: string | null }> {
  const productId = text(body.product_id, 60);
  const serviceId = text(body.service_id, 60);
  const about = text(body.about, 120) || null;

  if (productId) {
    if (!isUuid(productId)) throw new MarketingError('That product could not be found.');
    const { data } = await serviceClient.from('products').select('id, name').eq('tenant_id', tenantId).eq('id', productId).limit(1);
    const row = Array.isArray(data) ? data[0] : null;
    if (!row) throw new MarketingError('That product could not be found.');
    return { product_id: row.id, service_id: null, about: about || row.name };
  }
  if (serviceId) {
    if (!isUuid(serviceId)) throw new MarketingError('That service could not be found.');
    const { data } = await serviceClient.from('services').select('id, name').eq('tenant_id', tenantId).eq('id', serviceId).limit(1);
    const row = Array.isArray(data) ? data[0] : null;
    if (!row) throw new MarketingError('That service could not be found.');
    return { product_id: null, service_id: row.id, about: about || row.name };
  }
  return { product_id: null, service_id: null, about };
}

/**
 * Where a library item may be posted. Accepts a list, or the comma-separated
 * text a file upload form sends. Null when nothing was said.
 */
function platformList(value: unknown): Platform[] | null {
  if (value === undefined || value === null || value === '') return null;
  const raw = Array.isArray(value) ? value : String(value).split(',');
  const wanted = raw.map((v) => String(v).trim().toLowerCase()).filter(Boolean);
  if (!wanted.length || !wanted.every(isPlatform)) {
    throw new MarketingError('Choose where this may be posted: Instagram, Facebook or TikTok.');
  }
  return PLATFORMS.filter((p) => wanted.includes(p));
}

function maxUses(value: unknown): number | null {
  if (value === undefined || value === null || value === '') return null;
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1 || n > 1000) throw new MarketingError('The reuse limit must be a whole number of at least 1, or left empty.');
  return n;
}

// ---------------------------------------------------------------------------
// The content library
// ---------------------------------------------------------------------------

marketingRouter.get(
  '/content',
  requireAuth,
  route(async (req, res) => {
    const ctx = req.ctx!;
    const { data, error } = await ctx.db
      .from('content_items')
      .select('*')
      .eq('tenant_id', ctx.tenantId)
      .order('created_at', { ascending: false })
      .limit(500);
    // The table arrives with migration 0024. Until then the library is empty.
    if (error) return res.json({ items: [], available: !missingTable(error) });

    const items = (data ?? []) as ContentItem[];
    // Each caption is checked against the catalogue as it stands today, so a
    // price that has since changed shows up here before it is posted.
    const grounding = items.length ? await loadGrounding(ctx.tenantId) : null;
    res.json({
      available: true,
      items: items.map((item) => ({
        ...item,
        review_reason: grounding ? checkCaption(grounding, item.caption ?? '', item).reason : null,
      })),
    });
  })
);

/**
 * One-time addresses the browser uploads to directly. A function request body
 * stops at 4.5 MB, far below a video or a carousel of photos.
 */
marketingRouter.post(
  '/content/upload-urls',
  requireAuth,
  requireWrite,
  route(async (req, res) => {
    const files: unknown[] = Array.isArray(req.body?.files) ? req.body.files : [];
    if (!files.length || files.length > MAX_SLIDES) {
      throw new MarketingError(`Choose between 1 and ${MAX_SLIDES} photos or videos.`);
    }
    const storage = serviceClient.storage.from(BUCKET);
    // A business with Drive connected uploads straight into its own Drive.
    const drive = await liveDrive(req.ctx!.tenantId);
    const origin = safeReturnOrigin(requestOrigin(req)) ?? OFFICIAL_APP_URL;
    const uploads = await Promise.all(files.map(async (file) => {
      const type = TYPES[String((file as { type?: unknown } | null)?.type)];
      if (!type) throw new MarketingError('Upload JPEG or PNG photos, or MP4 videos.', 415);
      const mime = String((file as { type?: unknown }).type);
      if (drive) return { drive_url: await createUploadSession(drive, mime, origin) };
      const path = `${req.ctx!.tenantId}/${crypto.randomUUID()}.${type.ext}`;
      const { data, error } = await storage.createSignedUploadUrl(path);
      if (error || !data) {
        console.error('[marketing] could not sign an upload:', error?.message);
        throw new MarketingError(
          /bucket/i.test(error?.message ?? '') ? NOT_SET_UP : 'The upload could not be started. Please try again.', 502);
      }
      return { path, token: data.token };
    }));
    res.json({ uploads });
  })
);

marketingRouter.post(
  '/content',
  requireAuth,
  requireWrite,
  receiveFile,
  route(async (req, res) => {
    const ctx = req.ctx!;
    const file = (req as Request & { file?: Express.Multer.File }).file;
    const body = (req.body ?? {}) as Record<string, unknown>;
    const paths = !file && Array.isArray(body.media) ? body.media.map(String) : [];
    if (!file && !paths.length) throw new MarketingError('Choose a photo or video to upload.');
    if (paths.length > MAX_SLIDES) throw new MarketingError(`A post can hold up to ${MAX_SLIDES} photos or videos.`);
    if (new Set(paths).size !== paths.length) throw new MarketingError('That upload was not valid.');

    const type = file ? TYPES[file.mimetype] : null;
    if (file) {
      if (!type || !looksLike(file.buffer, file.mimetype)) {
        throw new MarketingError('That file is not a JPEG or PNG photo or an MP4 video.', 415);
      }
      if (type.kind === 'image' && file.size > IMAGE_LIMIT) {
        throw new MarketingError('That photo is too large. Photos can be up to 8 MB.', 413);
      }
    }

    const about = await resolveAbout(ctx.tenantId, body);
    // Instagram unless the owner said otherwise, as it has always been.
    const platforms = platformList(body.platforms) ?? ['instagram'];
    const wantsApproved = text(body.status, 20) === 'approved';
    if (wantsApproved && !isAdmin(req)) {
      throw new MarketingError('Only an owner or admin can approve content for posting. Save it as a draft instead.', 403);
    }
    const uses = maxUses(body.max_uses);

    const storage = serviceClient.storage.from(BUCKET);
    const media: MediaPart[] = [];
    // Only files under this business's own folder are ever removed.
    const mine = paths.filter((p) => p.startsWith(`${ctx.tenantId}/`));
    const discard = async () => {
      // A file that reached Drive stays there: it is the owner's own copy.
      const stored = file ? media.map((m) => String(m.path)).filter((p) => !parseDrivePath(p)) : mine;
      if (stored.length) await storage.remove(stored).catch(() => undefined);
    };

    let row: ContentItem | undefined;
    try {
      const drive = file ? await liveDrive(ctx.tenantId) : null;
      if (file && type && drive) {
        const id = await uploadBuffer(drive, file.buffer, file.mimetype);
        media.push({ url: mediaUrl(ctx.tenantId, id, type.ext), path: drivePath(id, type.ext), type: type.kind });
      } else if (file && type) {
        const path = `${ctx.tenantId}/${crypto.randomUUID()}.${type.ext}`;
        const { error: upErr } = await storage.upload(path, file.buffer, {
          contentType: file.mimetype,
          cacheControl: '31536000',
          upsert: false,
        });
        if (upErr) {
          console.error('[marketing] storage upload failed:', upErr.message);
          throw new MarketingError(
            /bucket/i.test(upErr.message) ? NOT_SET_UP : 'The file could not be stored. Please try again.',
            502
          );
        }
        media.push({ url: storage.getPublicUrl(path).data.publicUrl, path, type: type.kind });
      } else {
        media.push(...await Promise.all(paths.map((p) => storedMedia(ctx.tenantId, p))));
      }
      refuseVideoCarouselOnPage(media, platforms);

      const [first, ...rest] = media;
      const { data, error } = await serviceClient
        .from('content_items')
        .insert({
          tenant_id: ctx.tenantId,
          media_url: first.url,
          media_path: first.path,
          media_type: first.type,
          // Left out for a single item, so it saves before migration 0047 too.
          ...(rest.length ? { extra_media: rest } : {}),
          caption: text(body.caption, 2200),
          ...about,
          platforms,
          status: wantsApproved ? 'approved' : 'draft',
          max_uses: uses,
          created_by: ctx.userId,
        })
        .select('*');

      row = !error && Array.isArray(data) ? (data[0] as ContentItem | undefined) : undefined;
      if (!row) {
        if (rest.length && /extra_media/.test(error?.message ?? '')) throw new MarketingError(CAROUSELS_NOT_SET_UP, 503);
        if (missingTable(error)) throw new MarketingError(NOT_SET_UP, 503);
        console.error('[marketing] could not save the library item:', error?.message);
        throw new MarketingError('The item could not be saved. Please try again.', 500);
      }
    } catch (e) {
      // Do not leave a file behind that no row points at.
      await discard();
      throw e;
    }

    const check = checkCaption(await loadGrounding(ctx.tenantId), row.caption ?? '', row);
    res.status(201).json({
      ...row,
      review_reason: check.reason,
      // Instagram's publishing API documents JPEG as its only photo format.
      note: media.some((m) => m.path?.endsWith('.png')) && platforms.includes('instagram')
        ? 'Saved. Instagram officially accepts JPEG photos only, so this PNG may be refused when it is posted. A JPEG copy is safer.'
        : undefined,
    });
  })
);

marketingRouter.patch(
  '/content/:id',
  requireAuth,
  requireWrite,
  route(async (req, res) => {
    const ctx = req.ctx!;
    const id = String(req.params.id);
    if (!isUuid(id)) throw new MarketingError('That item could not be found.', 404);
    const body = (req.body ?? {}) as Record<string, unknown>;
    const change: Record<string, unknown> = { updated_at: new Date().toISOString() };

    if (body.caption !== undefined) change.caption = text(body.caption, 2200);
    if (body.product_id !== undefined || body.service_id !== undefined || body.about !== undefined) {
      Object.assign(change, await resolveAbout(ctx.tenantId, body));
    }
    if (body.max_uses !== undefined) change.max_uses = maxUses(body.max_uses);
    if (body.platforms !== undefined) {
      const platforms = platformList(body.platforms);
      if (!platforms) throw new MarketingError('Choose where this may be posted: Instagram, Facebook or TikTok.');
      change.platforms = platforms;
      if (platforms.includes('facebook') || platforms.includes('tiktok')) {
        const { data: current } = await serviceClient
          .from('content_items').select('*').eq('tenant_id', ctx.tenantId).eq('id', id).limit(1);
        const item = Array.isArray(current) ? (current[0] as ContentItem | undefined) : undefined;
        if (item) refuseVideoCarouselOnPage([{ type: item.media_type, url: item.media_url }, ...extraMedia(item)], platforms);
      }
    }
    if (body.status !== undefined) {
      const status = text(body.status, 20);
      if (status !== 'draft' && status !== 'approved' && status !== 'archived') {
        throw new MarketingError('The status must be draft, approved or archived.');
      }
      if (status === 'approved' && !isAdmin(req)) {
        throw new MarketingError('Only an owner or admin can approve content for posting.', 403);
      }
      change.status = status;
    }

    const { data, error } = await serviceClient
      .from('content_items').update(change)
      .eq('tenant_id', ctx.tenantId).eq('id', id)
      .select('*');
    if (error) {
      if (missingTable(error)) throw new MarketingError(NOT_SET_UP, 503);
      throw new Error(error.message);
    }
    const row = Array.isArray(data) ? (data[0] as ContentItem | undefined) : undefined;
    if (!row) throw new MarketingError('That item could not be found.', 404);
    const check = checkCaption(await loadGrounding(ctx.tenantId), row.caption ?? '', row);
    res.json({ ...row, review_reason: check.reason });
  })
);

marketingRouter.delete(
  '/content/:id',
  requireAuth,
  requireAdmin,
  route(async (req, res) => {
    const ctx = req.ctx!;
    const id = String(req.params.id);
    if (!isUuid(id)) throw new MarketingError('That item could not be found.', 404);

    const { data: found, error: readErr } = await serviceClient
      .from('content_items').select('*').eq('tenant_id', ctx.tenantId).eq('id', id).limit(1);
    if (readErr) {
      if (missingTable(readErr)) throw new MarketingError(NOT_SET_UP, 503);
      throw new Error(readErr.message);
    }
    const item = Array.isArray(found) ? found[0] : null;
    if (!item) throw new MarketingError('That item could not be found.', 404);

    const { data: posts } = await serviceClient
      .from('scheduled_posts').select('id, status').eq('tenant_id', ctx.tenantId).eq('content_item_id', id).limit(200);
    const used = Array.isArray(posts) ? posts : [];
    if (used.some((p) => ['proposed', 'approved', 'publishing'].includes(p.status))) {
      throw new MarketingError('This item is on the calendar. Reject or cancel those posts first.', 409);
    }

    // Something that was posted keeps its picture on the calendar, so the item
    // is archived rather than removed.
    if (used.length) {
      await serviceClient.from('content_items')
        .update({ status: 'archived', updated_at: new Date().toISOString() })
        .eq('tenant_id', ctx.tenantId).eq('id', id);
      return res.json({ deleted: false, archived: true });
    }

    const { error } = await serviceClient.from('content_items').delete().eq('tenant_id', ctx.tenantId).eq('id', id);
    if (error) throw new Error(error.message);
    const paths = [item.media_path, ...extraMedia(item as ContentItem).map((m) => m.path)]
      .filter((p): p is string => typeof p === 'string' && p.startsWith(`${ctx.tenantId}/`));
    if (paths.length) await serviceClient.storage.from(BUCKET).remove(paths).catch(() => undefined);
    res.json({ deleted: true, archived: false });
  })
);

// ---------------------------------------------------------------------------
// Music: the business's own tracks, and "with music" copies of library items
// ---------------------------------------------------------------------------

/** Songs in Instagram's own library: the words searched for, or what is trending. */
marketingRouter.get(
  '/instagram-audio',
  requireAuth,
  requireWrite,
  route(async (req, res) => {
    try {
      res.json({ songs: await searchAudio(req.ctx!.tenantId, String(req.query.q ?? '')) });
    } catch (e) {
      if (e instanceof AudioError) return res.status(e.status).json({ error: e.message });
      throw e;
    }
  })
);

/** Choose, or with a null clear, the Instagram song a reel goes out with. */
marketingRouter.put(
  '/content/:id/song',
  requireAuth,
  requireWrite,
  route(async (req, res) => {
    const ctx = req.ctx!;
    const id = String(req.params.id);
    if (!isUuid(id)) throw new MarketingError('That item could not be found.', 404);
    let song;
    try {
      song = cleanAudio(req.body?.song);
    } catch (e) {
      if (e instanceof AudioError) throw new MarketingError(e.message, e.status);
      throw e;
    }

    const { data: found } = await serviceClient
      .from('content_items').select('*').eq('tenant_id', ctx.tenantId).eq('id', id).limit(1);
    const item = Array.isArray(found) ? (found[0] as ContentItem | undefined) : undefined;
    if (!item) throw new MarketingError('That item could not be found.', 404);
    if (song && (item.media_type !== 'video' || extraMedia(item).length)) {
      throw new MarketingError('Instagram songs can only be added to a single video, which posts as a reel.');
    }
    if (item.status === 'approved' && !isAdmin(req)) {
      throw new MarketingError('Only an owner or admin can change approved content.', 403);
    }

    const { data, error } = await serviceClient
      .from('content_items').update({ ig_audio: song, updated_at: new Date().toISOString() })
      .eq('tenant_id', ctx.tenantId).eq('id', id)
      .select('*');
    if (error) {
      if (/ig_audio/.test(error.message ?? '')) throw new MarketingError('Instagram songs are not set up on this system yet.', 503);
      throw new Error(error.message);
    }
    const row = Array.isArray(data) ? (data[0] as ContentItem | undefined) : undefined;
    if (!row) throw new MarketingError('That item could not be found.', 404);
    await songToPosts(ctx.tenantId, id, song);
    res.json(row);
  })
);

marketingRouter.get(
  '/music',
  requireAuth,
  route(async (req, res) => {
    res.json({ tracks: await listTracks(req.ctx!.tenantId) });
  })
);

marketingRouter.post(
  '/music/upload-url',
  requireAuth,
  requireAdmin,
  route(async (req, res) => {
    const ctx = req.ctx!;
    if (req.body?.rights !== true) {
      throw new MarketingError('Confirm that you own this music or have a licence to use it in your posts.');
    }
    const upload = await signTrackUpload(ctx.tenantId, req.body?.name, req.body?.type);
    // Who said the business may use it, and when.
    await logAuditEvent({
      tenantId: ctx.tenantId, actorId: ctx.userId, actorType: 'user',
      action: 'music.rights_confirmed', resourceType: 'music_track', details: { file: upload.path },
    });
    res.json(upload);
  })
);

marketingRouter.delete(
  '/music/:id',
  requireAuth,
  requireAdmin,
  route(async (req, res) => {
    await deleteTrack(req.ctx!.tenantId, String(req.params.id));
    res.json({ deleted: true });
  })
);

marketingRouter.post(
  '/content/:id/music',
  requireAuth,
  requireWrite,
  route(async (req, res) => {
    const ctx = req.ctx!;
    const row = await addMusic(ctx.tenantId, String(req.params.id), {
      track: req.body?.track,
      seconds: req.body?.seconds,
      keepSound: req.body?.keep_sound,
      userId: ctx.userId,
    });
    const check = checkCaption(await loadGrounding(ctx.tenantId), row.caption ?? '', row);
    res.status(201).json({ ...row, review_reason: check.reason });
  })
);

// ---------------------------------------------------------------------------
// The calendar
// ---------------------------------------------------------------------------

marketingRouter.get(
  '/posts',
  requireAuth,
  route(async (req, res) => {
    const ctx = req.ctx!;
    // A time without an offset is wall-clock time in the business's timezone,
    // so the calendar shows the same days on any device.
    const timezone = await tenantTimezone(ctx.tenantId);
    const from = parseWhen(req.query.from, timezone);
    const to = parseWhen(req.query.to, timezone);

    let q = ctx.db.from('scheduled_posts').select('*').eq('tenant_id', ctx.tenantId);
    if (from && !Number.isNaN(from.getTime())) q = q.gte('scheduled_for', from.toISOString());
    if (to && !Number.isNaN(to.getTime())) q = q.lt('scheduled_for', to.toISOString());
    const { data, error } = await q.order('scheduled_for', { ascending: true }).limit(300);
    if (error) return res.json({ posts: [], available: !missingTable(error) });
    res.json({ posts: data ?? [], available: true });
  })
);

/** Put one library item on the calendar at a chosen time, as a proposal. */
marketingRouter.post(
  '/posts',
  requireAuth,
  requireAdmin,
  route(async (req, res) => {
    const ctx = req.ctx!;
    const when = parseWhen(req.body?.scheduled_for, await tenantTimezone(ctx.tenantId));
    if (!when) throw new MarketingError('Choose a date and time for the post.');
    const platform = req.body?.platform;
    if (platform !== undefined && platform !== null && platform !== '' && !isPlatform(platform)) {
      throw new MarketingError('The platform must be instagram, facebook or tiktok.');
    }
    const post = await schedulePost(ctx.tenantId, {
      contentItemId: String(req.body?.content_item_id ?? ''),
      scheduledFor: when,
      platform: isPlatform(platform) ? platform : null,
    });
    res.status(201).json(post);
  })
);

marketingRouter.post(
  '/posts/plan-week',
  requireAuth,
  requireAdmin,
  route(async (req, res) => {
    const ctx = req.ctx!;
    const from = parseWhen(req.body?.from, await tenantTimezone(ctx.tenantId));
    const plan = await planWeek(ctx.tenantId, { from });
    if (!plan.available) throw new MarketingError(NOT_SET_UP, 503);
    res.json(plan);
  })
);

marketingRouter.post(
  '/posts/approve',
  requireAuth,
  requireAdmin,
  route(async (req, res) => {
    const ctx = req.ctx!;
    const ids = Array.isArray(req.body?.ids) ? req.body.ids.map(String).slice(0, 100) : null;
    const weekStart = typeof req.body?.week_start === 'string' ? req.body.week_start.trim() : null;
    const result = await approvePosts(ctx.tenantId, { ids, weekStart, by: ctx.userId });
    res.json({ ...result, approved_count: result.approved.length });
  })
);

marketingRouter.patch(
  '/posts/:id',
  requireAuth,
  requireAdmin,
  route(async (req, res) => {
    const ctx = req.ctx!;
    const body = (req.body ?? {}) as Record<string, unknown>;
    const patch: PostPatch = {};

    if (body.status !== undefined) {
      const status = text(body.status, 20);
      if (status !== 'rejected' && status !== 'cancelled') {
        throw new MarketingError('A post can be rejected or cancelled here. Use approve to approve it.');
      }
      patch.status = status;
    }
    if (body.caption !== undefined) patch.caption = typeof body.caption === 'string' ? body.caption : '';
    if (body.content_item_id !== undefined) patch.contentItemId = String(body.content_item_id);
    if (body.tiktok !== undefined) patch.tiktok = body.tiktok;
    if (body.scheduled_for !== undefined) {
      const when = parseWhen(body.scheduled_for, await tenantTimezone(ctx.tenantId));
      if (!when) throw new MarketingError('That is not a date and time.');
      patch.scheduledFor = when;
    }

    res.json(await updatePost(ctx.tenantId, String(req.params.id), patch, { by: ctx.userId }));
  })
);

marketingRouter.post(
  '/posts/:id/publish-now',
  requireAuth,
  requireAdmin,
  route(async (req, res) => {
    const ctx = req.ctx!;
    const { outcome, post } = await publishNow(ctx.tenantId, String(req.params.id), { by: ctx.userId });
    res.json({
      outcome,
      post,
      message:
        outcome === 'published' ? 'Published.'
        : outcome === 'processing' ? `${platformName(post.platform)} is still processing the post. It will show as published once it is ready.`
        : outcome === 'failed' ? (post.failure_reason || 'It could not be published.')
        : 'It is already being published.',
    });
  })
);

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------

marketingRouter.get(
  '/posting-settings',
  requireAuth,
  route(async (req, res) => {
    const ctx = req.ctx!;
    const [settings, instagram, facebook, platforms, timezone, tiktok] = await Promise.all([
      getSettings(ctx.tenantId), instagramStatus(ctx.tenantId), facebookStatus(ctx.tenantId),
      postingPlatforms(ctx.tenantId), tenantTimezone(ctx.tenantId), tiktokConnected(ctx.tenantId),
    ]);
    // `platforms` is where the calendar posts to: what is connected.
    res.json({ settings, instagram, facebook, platforms, timezone, tiktok: { connected: tiktok } });
  })
);

marketingRouter.put(
  '/posting-settings',
  requireAuth,
  requireAdmin,
  route(async (req, res) => {
    const ctx = req.ctx!;
    const body = (req.body ?? {}) as Record<string, unknown>;
    const settings = await saveSettings(ctx.tenantId, {
      approval_mode: body.approval_mode,
      paused: body.paused,
      slots: body.slots,
    });
    res.json({ settings });
  })
);
