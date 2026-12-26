import crypto from 'node:crypto';
import { serviceClient } from '../supabase.js';
import { parseInTimezone, safeTimezone } from '../ai/time.js';
import {
  MarketingError, NOT_SET_UP, approvePosts, missingTable, postingPlatforms, schedulePost, updatePost,
  type ContentItem, type Platform, type ScheduledPost,
} from './marketing.js';

/**
 * The daily reel: one new video a day for Shwari's own accounts, made by an
 * outside job (scripts/daily-reel, run by GitHub Actions) and handed in here.
 *
 * The new reel lands in the library as an approved item with a reuse limit of
 * one, and on the calendar on every connected platform. With `approve` (the
 * owner's choice, set on the job) it is approved at once and posts by itself;
 * without it, it waits as a proposal for the owner.
 *
 * The reel takes the day's reel slot. A pending post already at that time that
 * is a video (a repeat of an older reel) is cancelled to make room; a photo is
 * left alone and the reel goes to the next free time instead.
 */

const BUCKET = 'post-media';
export const DAILY_REEL_PREFIX = 'Daily reel: ';
const TIMES = ['18:00', '13:00', '15:00', '20:00'];
const PENDING = ['proposed', 'approved'];

export interface DailyReelInput {
  tenantId: string;
  video: Buffer;
  caption: string;
  about: string;
  /** Local date the reel should go out, YYYY-MM-DD. */
  date: string;
  /** Approve the posts at once, so they publish without waiting for the owner. */
  approve?: boolean;
  now?: Date;
}

export interface DailyReelResult {
  content_item_id: string;
  posts: Array<{
    platform: Platform; post_id: string; scheduled_for: string; status: string; replaced_post_id: string | null;
  }>;
  skipped: Array<{ platform: Platform; reason: string }>;
}

export function isMp4(buffer: Buffer): boolean {
  return buffer.length > 12 && buffer.subarray(4, 8).toString('latin1') === 'ftyp';
}

async function timezoneOf(tenantId: string): Promise<string> {
  const { data } = await serviceClient.from('tenants').select('timezone').eq('id', tenantId).limit(1);
  return safeTimezone(Array.isArray(data) ? data[0]?.timezone : null);
}

/** What sits on the calendar at one time on one platform, still to go out. */
async function pendingAt(tenantId: string, platform: Platform, at: Date): Promise<ScheduledPost | null> {
  const { data, error } = await serviceClient
    .from('scheduled_posts').select('*')
    .eq('tenant_id', tenantId).eq('platform', platform).eq('scheduled_for', at.toISOString())
    .in('status', PENDING).limit(1);
  if (error) throw new Error(error.message);
  return Array.isArray(data) && data[0] ? (data[0] as ScheduledPost) : null;
}

export async function addDailyReel(input: DailyReelInput): Promise<DailyReelResult> {
  const now = input.now ?? new Date();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.date)) throw new MarketingError('date must be YYYY-MM-DD.');
  if (!isMp4(input.video)) throw new MarketingError('That file is not an MP4 video.', 415);
  const caption = input.caption.trim().slice(0, 2200);
  const about = (DAILY_REEL_PREFIX + input.about.trim()).slice(0, 200);
  if (!caption || !input.about.trim()) throw new MarketingError('caption and about are required.');

  const [timezone, platforms] = await Promise.all([timezoneOf(input.tenantId), postingPlatforms(input.tenantId)]);
  if (!platforms.length) throw new MarketingError('No posting platform is connected.', 409);

  const path = `${input.tenantId}/daily-reel-${input.date}-${crypto.randomUUID()}.mp4`;
  const storage = serviceClient.storage.from(BUCKET);
  const { error: upErr } = await storage.upload(path, input.video, {
    contentType: 'video/mp4', cacheControl: '31536000', upsert: false,
  });
  if (upErr) throw new MarketingError(/bucket/i.test(upErr.message) ? NOT_SET_UP : 'The video could not be stored.', 502);

  const { data, error } = await serviceClient.from('content_items').insert({
    tenant_id: input.tenantId,
    media_url: storage.getPublicUrl(path).data.publicUrl,
    media_path: path,
    media_type: 'video',
    caption,
    about,
    platforms,
    status: 'approved',
    max_uses: 1,
    created_by: null,
  }).select('*');
  const item = !error && Array.isArray(data) ? (data[0] as ContentItem | undefined) : undefined;
  if (!item) {
    await storage.remove([path]).catch(() => undefined);
    if (missingTable(error)) throw new MarketingError(NOT_SET_UP, 503);
    throw new Error(error?.message || 'The library item was not saved.');
  }

  const result: DailyReelResult = { content_item_id: item.id, posts: [], skipped: [] };
  for (const platform of platforms) {
    let done = false;
    for (const time of TIMES) {
      const at = parseInTimezone(`${input.date}T${time}`, timezone);
      if (!at || at.getTime() <= now.getTime()) continue;
      const existing = await pendingAt(input.tenantId, platform, at);
      let replaced: string | null = null;
      if (existing) {
        // A photo keeps its slot; only an older reel gives way.
        if (existing.media_type !== 'video') continue;
        const status = existing.status === 'proposed' ? 'rejected' : 'cancelled';
        await updatePost(input.tenantId, existing.id, { status }, { by: null });
        replaced = existing.id;
      }
      try {
        const post = await schedulePost(input.tenantId, { contentItemId: item.id, scheduledFor: at, platform, now });
        result.posts.push({
          platform, post_id: post.id, scheduled_for: post.scheduled_for, status: post.status, replaced_post_id: replaced,
        });
        done = true;
        break;
      } catch (e) {
        if (!(e instanceof MarketingError) || e.status !== 409) throw e;
      }
    }
    if (!done) result.skipped.push({ platform, reason: 'No free time that day.' });
  }
  const waiting = result.posts.filter((p) => p.status === 'proposed').map((p) => p.post_id);
  if (input.approve && waiting.length) {
    const { approved } = await approvePosts(input.tenantId, { ids: waiting, by: null, now });
    for (const p of result.posts) if (approved.some((a) => a.id === p.post_id)) p.status = 'approved';
  }
  return result;
}

/** The daily reels made so far, newest first, so the next one can be different. */
export async function recentDailyReels(tenantId: string, limit = 40): Promise<Array<{ about: string; caption: string; created_at: string }>> {
  const { data, error } = await serviceClient
    .from('content_items').select('about, caption, created_at')
    .eq('tenant_id', tenantId).like('about', `${DAILY_REEL_PREFIX}%`)
    .order('created_at', { ascending: false }).limit(limit);
  if (error) {
    if (missingTable(error)) return [];
    throw new Error(error.message);
  }
  return (data ?? []).map((r) => ({
    about: String(r.about ?? '').slice(DAILY_REEL_PREFIX.length),
    caption: String(r.caption ?? ''),
    created_at: String(r.created_at),
  }));
}
