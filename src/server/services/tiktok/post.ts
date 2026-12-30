/**
 * One calendar post, on its way to TikTok: the owner's choices, what media
 * TikTok will take, and the send itself.
 */
import { OFFICIAL_APP_URL } from '../authEmail.js';
import { accessTokenFor, creatorInfo } from './connection.js';
import { publishToTikTok, type Privacy, type TikTokChoices } from './publish.js';

/** A failure whose message is written for the owner. Nothing was posted. */
export class TikTokPostError extends Error {}

const PRIVACIES: Privacy[] = [
  'PUBLIC_TO_EVERYONE', 'MUTUAL_FOLLOW_FRIENDS', 'FOLLOWER_OF_CREATOR', 'SELF_ONLY',
];

/** The stored or submitted choices, or null when no privacy was chosen. */
export function cleanChoices(raw: unknown): TikTokChoices | null {
  if (!raw || typeof raw !== 'object') return null;
  const c = raw as Record<string, unknown>;
  if (!PRIVACIES.includes(c.privacy as Privacy)) return null;
  return {
    privacy: c.privacy as Privacy,
    allowComment: c.allowComment === true,
    allowDuet: c.allowDuet === true,
    allowStitch: c.allowStitch === true,
    ownBrand: c.ownBrand === true,
    paidPartnership: c.paidPartnership === true,
  };
}

/** Why these choices cannot be used, or null when they can. */
export function choicesProblem(choices: TikTokChoices | null): string | null {
  if (!choices) return 'Open the post and choose who can view it on TikTok.';
  if (choices.paidPartnership && choices.privacy === 'SELF_ONLY') {
    return 'TikTok does not allow branded content to be private. Change who can view it.';
  }
  return null;
}

export interface PostMedia {
  media_url: string;
  media_type: 'image' | 'video';
  extra_media?: Array<{ url: string; type: 'image' | 'video' }> | null;
}

/** Why TikTok would not take this media, or null when it would. */
export function mediaProblem(post: PostMedia): string | null {
  const all = [{ url: post.media_url, type: post.media_type }, ...(post.extra_media ?? [])];
  if (all.length > 1 && all.some((m) => m.type === 'video')) {
    return 'TikTok takes one video on its own, or several photos. It cannot take a video in a carousel.';
  }
  if (all.some((m) => m.type === 'image' && /\.png($|\?)/i.test(m.url))) {
    return 'TikTok accepts JPEG photos, not PNG. Upload a JPEG copy.';
  }
  return null;
}

const STORED = /\/storage\/v1\/object\/public\/post-media\/([^?#]+)$/;

/**
 * The same file on our own domain. TikTok only fetches from an address verified
 * for the app, and vercel.json passes /media through to storage.
 */
export function ownDomainUrl(url: string): string {
  const match = STORED.exec(url);
  if (!match) throw new TikTokPostError('This file is not in your library storage, so TikTok cannot fetch it. Upload it again.');
  return `${OFFICIAL_APP_URL}/media/${match[1]}`;
}

/**
 * The privacy to post with, given what the account offers right now, which may
 * differ from what it offered when the owner chose. Null stops the post.
 */
export function privacyAtPublishTime(chosen: Privacy, offered: string[]): Privacy | null {
  // TODO(human): decide what happens when `chosen` is no longer in `offered`.
  return offered.includes(chosen) ? chosen : null;
}

export interface TikTokSendInput extends PostMedia {
  tenant_id: string;
  caption: string;
  container_id: string | null;
  tiktok_choices?: unknown;
}

/**
 * Start the post, or ask after one already started (`container_id` holds its
 * publish_id), and wait up to `waitMs` for TikTok to finish.
 */
export async function sendToTikTok(
  post: TikTokSendInput,
  waitMs: number,
  pauseMs = 3_000
): Promise<{ state: 'published'; postId: string | null; publishId: string } | { state: 'processing'; publishId: string }> {
  const deadline = Date.now() + waitMs;
  const accessToken = await accessTokenFor(post.tenant_id);
  if (!accessToken) {
    throw new TikTokPostError('TikTok is not connected, or the connection has expired. Connect it on the Integrations page, then reschedule this post.');
  }

  let choices = cleanChoices(post.tiktok_choices);
  if (!post.container_id) {
    const problem = choicesProblem(choices) ?? mediaProblem(post);
    if (problem) throw new TikTokPostError(problem);
    const creator = await creatorInfo(accessToken);
    if (!creator) throw new TikTokPostError('TikTok is not accepting posts for this account right now. Try again later.');
    const privacy = privacyAtPublishTime(choices!.privacy, creator.privacyOptions);
    if (!privacy) throw new TikTokPostError('TikTok no longer offers the chosen privacy for this account. Open the post and choose again.');
    choices = {
      ...choices!,
      privacy,
      // What the account has switched off stays off.
      allowComment: choices!.allowComment && !creator.commentDisabled,
      allowDuet: choices!.allowDuet && !creator.duetDisabled,
      allowStitch: choices!.allowStitch && !creator.stitchDisabled,
    };
  }

  const input = {
    accessToken,
    caption: post.caption ?? '',
    // Only read when starting, which the checks above have covered.
    choices: choices!,
    media: post.container_id
      ? { type: 'video' as const, url: '' }
      : post.media_type === 'video'
        ? { type: 'video' as const, url: ownDomainUrl(post.media_url) }
        : {
            type: 'photo' as const,
            urls: [post.media_url, ...(post.extra_media ?? []).map((m) => m.url)].map(ownDomainUrl),
          },
  };

  let result = await publishToTikTok({ ...input, publishId: post.container_id });
  while (result.state === 'processing' && Date.now() + pauseMs < deadline) {
    await new Promise((done) => setTimeout(done, pauseMs));
    result = await publishToTikTok({ ...input, publishId: result.publishId });
  }
  return result;
}

/** What to tell the owner when TikTok said no, or did not say. */
export function tiktokMessage(reason: string, uncertain: boolean): string {
  if (uncertain) return 'TikTok did not confirm the post. It may or may not have gone out - check TikTok before posting it again.';
  if (reason === 'unaudited_client_can_only_post_to_private_accounts') {
    return 'Until TikTok approves the app, posts only work when the TikTok account is set to private and the post is "Only me".';
  }
  if (reason.startsWith('spam_risk') || reason === 'reached_active_user_cap') {
    return 'TikTok’s posting limit has been reached for now. Try again tomorrow.';
  }
  return `TikTok refused the post (${reason}). Nothing was posted.`;
}
