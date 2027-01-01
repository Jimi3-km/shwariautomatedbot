/**
 * Finds the video behind a shared reel.
 *
 * Instagram sometimes describes a shared reel with the address of its web page
 * instead of its video. The message itself can then be looked up, through
 * Instagram's own API, for the video's address. Nothing is taken from the page.
 */
import { INSTAGRAM_GRAPH_URL } from '../../config/meta.js';

/** Where Instagram keeps the files of messages. The Google script accepts the same hosts. */
const MEDIA_HOST = /(^|\.)(cdninstagram\.com|fbcdn\.net|fbsbx\.com)$/i;
const TIMEOUT_MS = 8_000;

function isMedia(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && MEDIA_HOST.test(url.hostname);
  } catch {
    return false;
  }
}

/** The shared file's address in a looked-up message: a video if there is one. Previews do not count. */
export function videoIn(message: unknown): string | null {
  const m = message as { attachments?: { data?: any[] }; shares?: { data?: any[] } } | null;
  const attachments = Array.isArray(m?.attachments?.data) ? m!.attachments!.data! : [];
  const shares = Array.isArray(m?.shares?.data) ? m!.shares!.data! : [];
  return [...attachments.map((a) => a?.video_data?.url), ...shares.map((s) => s?.link)].find(isMedia) ?? null;
}

interface Attachment { payload?: { url?: unknown } }
interface Messaging { message?: { mid?: unknown; attachments?: unknown } }

/**
 * The same entries, with the video's address put in where only a page was given.
 * Never throws: without a video the reel is passed on as it came.
 */
export async function withVideos(entries: unknown[], accessToken: () => Promise<string | null>): Promise<unknown[]> {
  const fix = async (event: Messaging): Promise<Messaging> => {
    const list = event?.message?.attachments;
    // Two attachments could not be told apart in the answer.
    if (!Array.isArray(list) || list.length !== 1 || !event.message?.mid) return event;
    const [attachment] = list as Attachment[];
    if (isMedia(attachment?.payload?.url)) return event;
    try {
      const token = await accessToken();
      if (!token) return event;
      const query = new URLSearchParams({ fields: 'attachments,shares', access_token: token });
      const res = await fetch(`${INSTAGRAM_GRAPH_URL}/${encodeURIComponent(String(event.message.mid))}?${query}`, {
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      const url = res.ok ? videoIn(await res.json()) : null;
      console.log(`[reels] looked up a reel's video: ${url ? 'found' : `none (HTTP ${res.status})`}`);
      if (!url) return event;
      return { ...event, message: { ...event.message, attachments: [{ ...attachment, payload: { ...attachment.payload, url } }] } };
    } catch {
      // The error can carry the address, which holds the login, so it is not logged.
      console.warn('[reels] could not look up a reel\'s video');
      return event;
    }
  };
  return Promise.all((entries as ({ messaging?: unknown } | null)[]).map(async (entry) => (
    Array.isArray(entry?.messaging) ? { ...entry, messaging: await Promise.all(entry!.messaging.map(fix)) } : entry
  )));
}
