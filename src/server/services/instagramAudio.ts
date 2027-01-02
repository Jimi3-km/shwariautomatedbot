/**
 * Songs from Instagram's own library, for reels (Meta's Instagram Audio API).
 *
 * Meta offers this through Facebook Login only, not the Instagram Login that
 * Shwari otherwise posts with. So both the search and a reel that carries a
 * song go through the business's Facebook Page connection, to the Instagram
 * account linked to that Page. Shwari never downloads or stores the song.
 */
import { META_GRAPH_URL } from '../config/meta.js';
import { serviceClient } from '../supabase.js';
import { loadConnectedPage } from './meta/facebook.js';
import { withAppSecretProof } from './meta/whatsapp.js';

/** A chosen song, as stored on a library item and on a post. */
export interface IgAudio {
  audio_id: string;
  title: string;
  artist: string | null;
}

export interface IgAudioResult extends IgAudio {
  seconds: number | null;
  /** A temporary file to listen to, and Instagram's own page for the song. */
  preview: string | null;
  link: string | null;
  cover: string | null;
}

/** A reason the owner can act on. */
export class AudioError extends Error {
  constructor(message: string, readonly status = 409) {
    super(message);
    this.name = 'AudioError';
  }
}

export interface AudioAccount {
  accessToken: string;
  igUserId: string;
}

const NO_PAGE = 'Instagram songs need your Facebook Page. Connect it on the Integrations page.';
const NO_ACCESS =
  'Facebook has not given this app access to your Instagram account yet. The app needs the instagram_basic and instagram_content_publish permissions; then reconnect your Page on the Integrations page.';

async function graph(path: string, token: string): Promise<Record<string, any>> {
  let res: Response;
  try {
    const init = { headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(15_000) };
    res = await fetch(withAppSecretProof(`${META_GRAPH_URL}/${path}`, init), init);
  } catch {
    throw new AudioError('Meta could not be reached. Please try again.', 502);
  }
  const body = (await res.json().catch(() => null)) as Record<string, any> | null;
  if (res.ok && body && !body.error) return body;

  const code = Number(body?.error?.code);
  console.error('[instagram audio] Meta refused:', code, String(body?.error?.message ?? res.status).slice(0, 200));
  if (code === 190) throw new AudioError('The Facebook connection has expired. Reconnect your Page on the Integrations page.');
  if (code === 3 || code === 10 || (code >= 200 && code <= 299)) throw new AudioError(NO_ACCESS);
  throw new AudioError('Meta would not answer that. Please try again later.', 502);
}

/** The Instagram account behind the business's Page, which must be the one it posts to. */
export async function audioAccount(tenantId: string): Promise<AudioAccount> {
  const page = await loadConnectedPage(tenantId);
  if (!page) throw new AudioError(NO_PAGE);
  if (page.isExpired) throw new AudioError('The Facebook connection has expired. Reconnect your Page on the Integrations page.');

  const found = await graph(`${page.pageId}?fields=instagram_business_account{id,username}`, page.accessToken);
  const linked = found.instagram_business_account;
  if (!linked?.id) {
    throw new AudioError(`No Instagram account is visible on your Facebook Page. Link your Instagram account to the Page. If it is linked already: ${NO_ACCESS}`);
  }

  // Never post to an account the owner did not connect for posting.
  const { data } = await serviceClient
    .from('meta_tokens').select('instagram_username')
    .eq('tenant_id', tenantId).eq('platform', 'instagram').limit(1);
  const posting = Array.isArray(data) ? String(data[0]?.instagram_username ?? '') : '';
  if (!posting) throw new AudioError('Connect Instagram on the Integrations page first.');
  if (posting.toLowerCase() !== String(linked.username ?? '').toLowerCase()) {
    throw new AudioError(`Your Facebook Page is linked to a different Instagram account than @${posting}. Link @${posting} to the Page.`);
  }
  return { accessToken: page.accessToken, igUserId: String(linked.id) };
}

const words = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
const https = (v: unknown) => (typeof v === 'string' && v.startsWith('https://') ? v : null);

/** Songs matching the words, or the trending ones when there are none. */
export async function searchAudio(tenantId: string, query: string): Promise<IgAudioResult[]> {
  const account = await audioAccount(tenantId);
  const params = new URLSearchParams({ audio_type: 'music', user_id: account.igUserId });
  if (query.trim()) params.set('search_query', query.trim().slice(0, 100));
  const body = await graph(`ig_audio?${params}`, account.accessToken);

  // Meta's page does not show the envelope, so both likely ones are read.
  const rows: any[] = Array.isArray(body.data) ? body.data : Array.isArray(body.audio) ? body.audio : [];
  return rows.slice(0, 30).flatMap((r) => {
    const audio_id = String(r?.audio_id ?? '');
    const title = words(r?.title);
    if (!/^\d+$/.test(audio_id) || !title) return [];
    return [{
      audio_id,
      title,
      artist: words(r.display_artist) || null,
      seconds: Number(r.duration_in_ms) > 0 ? Math.round(Number(r.duration_in_ms) / 1000) : null,
      preview: https(r.download_url),
      link: https(r.on_platform_audio_preview_link),
      cover: https(r.cover_artwork_thumbnail_uri) ?? https(r.cover_artwork_thumbnail_url),
    }];
  });
}

/** What of a chosen song is kept. Null clears it. */
export function cleanAudio(value: unknown): IgAudio | null {
  if (value === null || value === undefined) return null;
  const v = value as Record<string, unknown>;
  const audio_id = String(v.audio_id ?? '');
  const title = words(v.title).slice(0, 200);
  if (!/^\d{1,40}$/.test(audio_id) || !title) throw new AudioError('Choose a song from the list.', 400);
  return { audio_id, title, artist: words(v.artist).slice(0, 200) || null };
}
