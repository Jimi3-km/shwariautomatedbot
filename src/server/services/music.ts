/**
 * A business's own music, and the "with music" copy of a library item.
 *
 * Only audio the business says it may use is accepted: Shwari ships no songs
 * and fetches none. Tracks are files in the business's own storage folder, so
 * there is no new table.
 *
 * The music version is a new draft item. The original stays as it was, and the
 * new one has to be approved like any other before it can be posted.
 */
import { liveDrive, downloadFile, uploadBuffer, mediaUrl, drivePath, parseDrivePath } from './google/drive.js';
import crypto from 'node:crypto';
import { serviceClient } from '../supabase.js';
import { MarketingError, NOT_SET_UP, extraMedia, isUuid, missingTable, type ContentItem } from './marketing.js';
import { RenderError, renderWithMusic, type AudioExt } from './reelRender.js';

const BUCKET = 'post-media';
/** Slides made at the same time, and how long a carousel may take in all. */
const AT_ONCE = 3;
const RENDER_BUDGET_MS = 40_000;
export const TRACK_LIMIT = 15 * 1024 * 1024;

export const TRACK_TYPES: Record<string, AudioExt> = {
  'audio/mpeg': 'mp3',
  'audio/mp3': 'mp3',
  'audio/mp4': 'm4a',
  'audio/x-m4a': 'm4a',
  'audio/wav': 'wav',
  'audio/x-wav': 'wav',
};

export interface Track { id: string; name: string; url: string }

/** `<uuid>--<title>.<ext>`: the title travels in the file name. */
const TRACK_FILE = /^([0-9a-f-]{36})--([A-Za-z0-9 _-]{1,60})\.(mp3|m4a|wav)$/;

const folder = (tenantId: string) => `${tenantId}/music`;

export function trackTitle(name: unknown): string {
  return String(name ?? '')
    .replace(/\.[A-Za-z0-9]{1,5}$/, '')
    .replace(/[^A-Za-z0-9 _-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 60)
    .trim() || 'Track';
}

export async function listTracks(tenantId: string): Promise<Track[]> {
  const storage = serviceClient.storage.from(BUCKET);
  const { data, error } = await storage.list(folder(tenantId), { limit: 100, sortBy: { column: 'created_at', order: 'desc' } });
  if (error) {
    console.warn('[music] could not list tracks:', error.message);
    throw new MarketingError('Your music could not be loaded. Please try again.', 502);
  }
  return (data ?? []).flatMap((file) => {
    const m = TRACK_FILE.exec(file.name);
    return m ? [{ id: file.name, name: m[2], url: storage.getPublicUrl(`${folder(tenantId)}/${file.name}`).data.publicUrl }] : [];
  });
}

/** A one-time address the browser uploads one track to. */
export async function signTrackUpload(tenantId: string, name: unknown, type: unknown): Promise<{ path: string; token: string }> {
  const ext = TRACK_TYPES[String(type)];
  if (!ext) throw new MarketingError('Upload an MP3, M4A or WAV file.', 415);
  const path = `${folder(tenantId)}/${crypto.randomUUID()}--${trackTitle(name)}.${ext}`;
  const { data, error } = await serviceClient.storage.from(BUCKET).createSignedUploadUrl(path);
  if (error || !data) {
    console.error('[music] could not sign an upload:', error?.message);
    throw new MarketingError(/bucket/i.test(error?.message ?? '') ? NOT_SET_UP : 'The upload could not be started. Please try again.', 502);
  }
  return { path, token: data.token };
}

export async function deleteTrack(tenantId: string, id: string): Promise<void> {
  if (!TRACK_FILE.test(id)) throw new MarketingError('That track was not found.', 404);
  const { error } = await serviceClient.storage.from(BUCKET).remove([`${folder(tenantId)}/${id}`]);
  if (error) throw new MarketingError('The track could not be removed. Please try again.', 502);
}

async function download(path: string, what: string): Promise<Buffer> {
  const { data, error } = await serviceClient.storage.from(BUCKET).download(path);
  if (error || !data) throw new MarketingError(`${what} could not be read from storage.`, 502);
  return Buffer.from(await data.arrayBuffer());
}

export async function addMusic(
  tenantId: string,
  itemId: string,
  options: { track: unknown; seconds?: unknown; keepSound?: unknown; userId: string }
): Promise<ContentItem> {
  if (!isUuid(itemId)) throw new MarketingError('That item could not be found.', 404);
  const file = TRACK_FILE.exec(String(options.track ?? ''));
  if (!file) throw new MarketingError('Choose a track.');

  const { data: found, error: readErr } = await serviceClient
    .from('content_items').select('*').eq('tenant_id', tenantId).eq('id', itemId).limit(1);
  if (readErr) {
    if (missingTable(readErr)) throw new MarketingError(NOT_SET_UP, 503);
    throw new Error(readErr.message);
  }
  const item = (Array.isArray(found) ? found[0] : null) as ContentItem | null;
  if (!item) throw new MarketingError('That item could not be found.', 404);
  // A carousel stays a carousel: every slide gets the track.
  const slides = [
    { path: item.media_path, type: item.media_type },
    ...extraMedia(item).map((m) => ({ path: m.path, type: m.type })),
  ];
  const drive = slides.some((s) => parseDrivePath(s.path)) ? await liveDrive(tenantId) : null;
  if (!slides.every((s) => s.path?.startsWith(`${tenantId}/`) || (drive && parseDrivePath(s.path)))) {
    throw new MarketingError('This item has no stored file. Upload the photo or video again.', 409);
  }

  const track = await download(`${folder(tenantId)}/${file[0]}`, 'The track');
  if (track.length > TRACK_LIMIT) throw new MarketingError('That track is too large. Tracks can be up to 15 MB.', 413);

  const storage = serviceClient.storage.from(BUCKET);
  const made: Array<{ url: string; path: string; type: 'video' }> = new Array(slides.length);
  const stored: string[] = [];
  const discard = async () => {
    if (stored.length) await storage.remove(stored).catch(() => undefined);
  };
  const deadline = Date.now() + RENDER_BUDGET_MS;
  let next = 0;
  let failure: unknown = null;

  const makeSlides = async () => {
    while (next < slides.length && !failure) {
      const at = next++;
      try {
        if (Date.now() > deadline) {
          throw new MarketingError('That took too long to make. Use fewer slides or shorter videos.', 422);
        }
        const slide = slides[at];
        const video = await renderWithMusic({
          media: parseDrivePath(slide.path)
            ? await downloadFile(drive!, parseDrivePath(slide.path)!.fileId)
            : await download(slide.path!, 'The photo or video'),
          mediaType: slide.type === 'video' ? 'video' : 'image',
          track,
          trackExt: file[3] as AudioExt,
          seconds: options.seconds === undefined ? undefined : Number(options.seconds),
          keepSound: options.keepSound === true,
        });
        if (drive) {
          const id = await uploadBuffer(drive, video, 'video/mp4');
          made[at] = { url: mediaUrl(tenantId, id, 'mp4'), path: drivePath(id, 'mp4'), type: 'video' };
          continue;
        }
        const path = `${tenantId}/${crypto.randomUUID()}.mp4`;
        const { error: upErr } = await storage.upload(path, video, { contentType: 'video/mp4', cacheControl: '31536000', upsert: false });
        if (upErr) {
          console.error('[music] storage upload failed:', upErr.message);
          throw new MarketingError('The video was made but could not be stored. Please try again.', 502);
        }
        stored.push(path);
        made[at] = { url: storage.getPublicUrl(path).data.publicUrl, path, type: 'video' };
      } catch (e) {
        failure ??= e;
      }
    }
  };
  await Promise.all(Array.from({ length: AT_ONCE }, makeSlides));

  if (failure) {
    await discard();
    if (failure instanceof MarketingError) throw failure;
    if (failure instanceof RenderError) throw new MarketingError(failure.message, 422);
    console.error('[music] render failed:', failure instanceof Error ? failure.message : failure);
    throw new MarketingError('The video with music could not be made. Please try again.', 500);
  }

  const [first, ...rest] = made;
  // TikTok has its own rules for sound and is not offered this copy. A Page
  // cannot take a carousel with videos in it.
  const platforms = (item.platforms ?? []).filter((p) => p !== 'tiktok' && !(rest.length && p === 'facebook'));
  const { data: created, error } = await serviceClient
    .from('content_items')
    .insert({
      tenant_id: tenantId,
      media_url: first.url,
      media_path: first.path,
      media_type: first.type,
      ...(rest.length ? { extra_media: rest } : {}),
      caption: item.caption ?? '',
      product_id: item.product_id,
      service_id: item.service_id,
      about: item.about,
      platforms: platforms.length ? platforms : ['instagram'],
      status: 'draft',
      max_uses: item.max_uses,
      created_by: options.userId,
    })
    .select('*');
  const row = !error && Array.isArray(created) ? (created[0] as ContentItem | undefined) : undefined;
  if (!row) {
    await discard();
    console.error('[music] could not save the library item:', error?.message);
    throw new MarketingError('The item could not be saved. Please try again.', 500);
  }
  return row;
}
