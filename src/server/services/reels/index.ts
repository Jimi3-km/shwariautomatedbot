/**
 * The reel agent, connected to Instagram, the database and the online browser.
 *
 * Off unless every setting below is present. While it is off, reels are still
 * passed to the Google script and nobody is answered.
 */
import crypto from 'node:crypto';
import { OFFICIAL_APP_URL } from '../authEmail.js';
import { refreshLongLivedToken, sendInstagramMessage } from '../meta/instagram.js';
import { createReelAgent, type Incoming } from './agent.js';
import { browserKey, cloudBrowser } from './browser.js';
import { withVideos } from './media.js';
import { databaseStore, loginExpiringWithin, saveLogin } from './store.js';

const env = (name: string) => (process.env[name] ?? '').trim();

export const reelChatOn = () => Boolean(browserKey()) && [
  'REEL_AGENT_IG_ID', 'REEL_AGENT_SECRET', 'REEL_AGENT_SENDER_ID', 'META_TOKEN_ENCRYPTION_KEY',
].every((name) => env(name));

// --- the private link to a live browser -------------------------------------

const LINK_HOURS = 24;
const sign = (payload: string) =>
  crypto.createHmac('sha256', env('REEL_AGENT_SECRET')).update(`open:${payload}`).digest('base64url');

export function openLink(applicationId: string, now = Date.now()): string {
  const payload = `${applicationId}.${Math.floor(now / 1000) + LINK_HOURS * 3600}`;
  return `${OFFICIAL_APP_URL}/api/reels/open/${payload}.${sign(payload)}`;
}

export function readOpenLink(token: string, now = Date.now()): string | null {
  const [id, expires, mac] = token.split('.');
  if (!id || !expires || !mac || !env('REEL_AGENT_SECRET')) return null;
  const given = Buffer.from(mac);
  const right = Buffer.from(sign(`${id}.${expires}`));
  if (given.length !== right.length || !crypto.timingSafeEqual(given, right)) return null;
  return Number(expires) * 1000 > now ? id : null;
}

export const reelAgent = createReelAgent({
  store: databaseStore,
  browser: cloudBrowser,
  send: (token, text) => sendInstagramMessage(token, env('REEL_AGENT_IG_ID'), env('REEL_AGENT_SENDER_ID'), text),
  openLink,
  now: Date.now,
  wait: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
});

// --- messages from Instagram --------------------------------------------------

/** A link to somebody's post, which the Google script reads, rather than to an application. */
const POST_LINK = /https:\/\/((www|vm|vt)\.)?(tiktok\.com\/|instagram\.com\/(reel|reels|p)\/|linkedin\.com\/(posts|jobs|pulse)\/)/i;

interface Messaging {
  sender?: { id?: unknown };
  timestamp?: unknown;
  message?: { mid?: unknown; text?: unknown; attachments?: unknown; is_echo?: unknown; is_deleted?: unknown };
}
type Entry = { messaging?: unknown } | null;

const messages = (entry: Entry): Messaging[] => (Array.isArray(entry?.messaging) ? entry!.messaging as Messaging[] : []);

const hasPost = (m: Messaging) =>
  (Array.isArray(m?.message?.attachments) && m.message!.attachments.length > 0)
  || POST_LINK.test(String(m?.message?.text ?? ''));

/** While the chat is on, the script gets posts only: everything else is conversation. */
export function postsOnly(entries: unknown[]): unknown[] {
  if (!reelChatOn()) return entries;
  return (entries as Entry[])
    .map((entry) => ({ ...entry, messaging: messages(entry).filter(hasPost) }))
    .filter((entry) => entry.messaging.length);
}

/** What the Google script is sent: posts only, each with its video where Instagram gives it. */
export async function forScript(entries: unknown[]): Promise<unknown[]> {
  const posts = postsOnly(entries);
  if (!reelChatOn()) return posts;
  return withVideos(posts, async () => (await databaseStore.account())?.accessToken ?? null);
}

/** Only the owner's own messages. Anyone else who writes to the account is ignored. */
export function readIncoming(entries: unknown[]): Incoming[] {
  return (entries as Entry[]).flatMap(messages)
    .filter((m) => m?.message?.mid && !m.message.is_echo && !m.message.is_deleted
      && String(m.sender?.id ?? '') === env('REEL_AGENT_SENDER_ID'))
    .map((m) => ({
      mid: String(m.message!.mid),
      text: String(m.message!.text ?? '').slice(0, 8000),
      at: Number(m.timestamp) || 0,
      hasPost: hasPost(m),
    }));
}

/** Never throws. */
export async function hearReelChat(entries: unknown[]): Promise<void> {
  if (!entries.length || !reelChatOn()) return;
  for (const message of readIncoming(entries)) {
    try {
      await reelAgent.hear(message);
    } catch (e) {
      console.error('[reels] could not handle a message:', e instanceof Error ? e.message : e);
    }
  }
}

// --- upkeep -------------------------------------------------------------------

/** Keeps the Instagram login so the agent can reply. Nothing is kept while the chat is off. */
export async function keepReelLogin(accountId: string, accessToken: string, expiresAt: Date): Promise<boolean> {
  if (!reelChatOn() || accountId !== env('REEL_AGENT_IG_ID')) return false;
  await saveLogin(accountId, accessToken, expiresAt);
  return true;
}

export async function tickReelAgent(): Promise<void> {
  if (reelChatOn()) await reelAgent.tick();
}

/** Instagram logins last about 60 days unless renewed. */
export async function refreshReelLogin(): Promise<void> {
  if (!reelChatOn()) return;
  const token = await loginExpiringWithin(20);
  if (!token) return;
  const fresh = await refreshLongLivedToken(token);
  await saveLogin(env('REEL_AGENT_IG_ID'), fresh.accessToken, fresh.expiresAt);
}
