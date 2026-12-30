/**
 * Direct Post to TikTok.
 *
 * A post is started once, which gives a publish_id, and TikTok then fetches the
 * media and publishes on its own time. With a publish_id in hand we only ever
 * ask how it went: starting again could post the same thing twice.
 *
 * Media must be served from a domain verified for the TikTok app.
 */

const API = 'https://open.tiktokapis.com/v2/post/publish';
const TIMEOUT_MS = 20_000;

export type Privacy =
  | 'PUBLIC_TO_EVERYONE' | 'MUTUAL_FOLLOW_FRIENDS' | 'FOLLOWER_OF_CREATOR' | 'SELF_ONLY';

/** What the owner chose for this post. TikTok allows no defaults for these. */
export interface TikTokChoices {
  privacy: Privacy;
  allowComment: boolean;
  allowDuet: boolean;
  allowStitch: boolean;
  /** "Your brand". */
  ownBrand: boolean;
  /** "Branded content", a paid partnership. */
  paidPartnership: boolean;
}

export interface TikTokPublishInput {
  accessToken: string;
  caption: string;
  choices: TikTokChoices;
  media: { type: 'video'; url: string } | { type: 'photo'; urls: string[] };
  /** From an earlier run. When present nothing new is started. */
  publishId?: string | null;
}

export type TikTokPublishResult =
  | { state: 'published'; publishId: string; postId: string | null }
  | { state: 'processing'; publishId: string };

export class TikTokPublishError extends Error {
  /** TikTok's own error code or fail_reason. */
  readonly reason: string;
  /** True when the post may have gone out despite the failure. */
  readonly uncertain: boolean;
  /** True when nothing was posted and a later run may safely start again. */
  readonly retry: boolean;

  constructor(reason: string, opts: { uncertain?: boolean; retry?: boolean } = {}) {
    super(`TikTok refused the post (${reason})`);
    this.name = 'TikTokPublishError';
    this.reason = reason;
    this.uncertain = Boolean(opts.uncertain);
    this.retry = Boolean(opts.retry);
  }
}

/**
 * TikTok has said no, so nothing was posted. Is it worth trying again later?
 *
 * `reason` is an error code from the start call, or a fail_reason from the
 * status call.
 *
 * Only faults that pass within minutes are listed. Daily caps are left out: the
 * scheduler's few attempts would all be spent before the cap lifts.
 */
const PASSING_FAULTS = ['internal', 'video_pull_failed', 'photo_pull_failed', 'rate_limit_exceeded'];

export function isWorthRetrying(reason: string): boolean {
  return PASSING_FAULTS.includes(reason);
}

async function call(path: string, token: string, body: unknown): Promise<Record<string, unknown>> {
  const res = await fetch(`${API}${path}`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${token}`,
      'content-type': 'application/json; charset=UTF-8',
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const json = (await res.json().catch(() => null)) as
    { data?: Record<string, unknown>; error?: { code?: string } } | null;
  // No readable answer, or their server failed: we cannot know what happened.
  if (!json?.error?.code || res.status >= 500) throw new TikTokPublishError(`http ${res.status}`, { uncertain: true });
  if (json.error.code !== 'ok') {
    throw new TikTokPublishError(json.error.code, { retry: isWorthRetrying(json.error.code) });
  }
  return json.data ?? {};
}

async function start(input: TikTokPublishInput): Promise<string> {
  const { choices, media, caption } = input;
  const shared = {
    privacy_level: choices.privacy,
    disable_comment: !choices.allowComment,
    brand_organic_toggle: choices.ownBrand,
    brand_content_toggle: choices.paidPartnership,
  };

  let data: Record<string, unknown>;
  try {
    data = media.type === 'video'
      ? await call('/video/init/', input.accessToken, {
          post_info: {
            ...shared,
            title: caption.slice(0, 2200),
            disable_duet: !choices.allowDuet,
            disable_stitch: !choices.allowStitch,
          },
          source_info: { source: 'PULL_FROM_URL', video_url: media.url },
        })
      : await call('/content/init/', input.accessToken, {
          media_type: 'PHOTO',
          post_mode: 'DIRECT_POST',
          post_info: { ...shared, title: caption.slice(0, 90), description: caption.slice(0, 4000) },
          source_info: { source: 'PULL_FROM_URL', photo_images: media.urls, photo_cover_index: 0 },
        });
  } catch (err) {
    if (err instanceof TikTokPublishError) throw err;
    // The request left but no answer came back: TikTok may be publishing it.
    throw new TikTokPublishError('unreachable', { uncertain: true });
  }

  if (!data.publish_id) throw new TikTokPublishError('no publish_id', { uncertain: true });
  return String(data.publish_id);
}

export async function publishToTikTok(input: TikTokPublishInput): Promise<TikTokPublishResult> {
  const publishId = input.publishId ?? (await start(input));

  let data: Record<string, unknown>;
  try {
    data = await call('/status/fetch/', input.accessToken, { publish_id: publishId });
  } catch {
    // The post is already with TikTok. Failing to ask is not failing to post.
    return { state: 'processing', publishId };
  }

  if (data.status === 'PUBLISH_COMPLETE') {
    // Spelled this way by TikTok. Empty until a public post is reviewed.
    const ids = data.publicaly_available_post_id;
    const postId = Array.isArray(ids) && ids.length ? String(ids[0]) : null;
    return { state: 'published', publishId, postId };
  }
  if (data.status === 'FAILED') {
    const reason = String(data.fail_reason ?? 'unknown');
    throw new TikTokPublishError(reason, { retry: isWorthRetrying(reason) });
  }
  return { state: 'processing', publishId };
}
