import { Router } from 'express';
import type { NextFunction, Request, Response } from 'express';
import { metaConfig } from '../config/meta.js';
import { createOAuthState, verifyOAuthState } from '../services/meta/oauthState.js';
import {
  buildAuthorizeUrl, exchangeCodeForToken, exchangeForLongLivedToken, fetchProfile, subscribeToMessages,
} from '../services/meta/instagram.js';
import { keepReelLogin } from '../services/reels/index.js';

/**
 * Instagram sign-in for the personal reel agent, and nothing else.
 *
 * It turns on message delivery for one account and shows that account's id,
 * which goes in REEL_AGENT_IG_ID so forwardReels.ts can pass its messages on.
 * It creates no business, no channel and no session. The token is kept,
 * encrypted, only when the agent's chat is switched on, so it can reply.
 *
 * Off unless REEL_AGENT_USERNAME is set. The page is open to anyone who has
 * the link, so any other account is refused before anything is turned on.
 */

export const reelLoginRouter = Router();

const PROVIDER = 'reels';
/** Reading the account and its messages. Not posting, and not comments. */
const SCOPES = ['instagram_business_basic', 'instagram_business_manage_messages'];

const allowedUsername = () => (process.env.REEL_AGENT_USERNAME ?? '').trim().replace(/^@/, '').toLowerCase();

const ready = () => Boolean(
  allowedUsername() && metaConfig.instagram.clientId && metaConfig.instagram.clientSecret
  && metaConfig.instagram.connectRedirectUri
);

const escapeHtml = (text: string) =>
  text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

function page(res: Response, status: number, title: string, text: string, accountId?: string) {
  res.status(status).set({ 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' }).type('html').send(
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex"><title>${escapeHtml(title)}</title></head>
<body style="font:16px/1.5 system-ui,sans-serif;max-width:480px;margin:12vh auto;padding:0 20px">
<h1 style="font-size:22px">${escapeHtml(title)}</h1><p>${escapeHtml(text)}</p>
${accountId ? `<p>Account ID<br><strong style="font-size:20px;user-select:all">${escapeHtml(accountId)}</strong></p>` : ''}
</body></html>`
  );
}

reelLoginRouter.get('/reels/connect', (_req: Request, res: Response) => {
  if (!ready()) return page(res, 404, 'Not available', 'This login is not switched on.');
  const state = createOAuthState({ provider: PROVIDER, tenantId: 'none', userId: 'none' });
  res.set('Cache-Control', 'no-store');
  res.redirect(302, buildAuthorizeUrl(state, metaConfig.instagram.connectRedirectUri, SCOPES));
});

/**
 * Instagram only returns to addresses listed in the Meta app, so this shares
 * the one businesses use. The signed state says which login it belongs to;
 * anything that is not ours goes on to the channels router untouched.
 */
reelLoginRouter.get('/channels/oauth/instagram/callback', async (req: Request, res: Response, next: NextFunction) => {
  const state = typeof req.query.state === 'string' ? verifyOAuthState(req.query.state) : null;
  if (state?.provider !== PROVIDER) return next();
  if (!ready()) return page(res, 404, 'Not available', 'This login is not switched on.');

  const code = req.query.code;
  if (typeof code !== 'string' || !code) {
    return page(res, 400, 'Not connected', 'Instagram did not finish the sign-in. Open the link again to retry.');
  }

  let step = 'exchange the sign-in code';
  try {
    const short = await exchangeCodeForToken(code, metaConfig.instagram.connectRedirectUri);
    step = 'get a long-lived token';
    const { accessToken, expiresAt } = await exchangeForLongLivedToken(short.accessToken);
    step = 'read the account';
    const profile = await fetchProfile(accessToken);

    if (profile.username?.toLowerCase() !== allowedUsername()) {
      return page(res, 403, 'Wrong Instagram account',
        'This login is only for the reel agent account. Switch to that account on Instagram, then open the link again.');
    }
    // Webhooks carry this id, not `id`. The wrong one would never match.
    if (!profile.professionalAccountId) throw new Error('no professional account id was returned');

    step = 'turn on message delivery';
    await subscribeToMessages(accessToken, ['messages']);
    step = 'save the sign-in so the agent can reply';
    const replies = await keepReelLogin(profile.professionalAccountId, accessToken, expiresAt);
    return page(res, 200, `@${profile.username} is connected`,
      replies
        ? 'The reel agent can now read and answer messages on this account. Send it a message on Instagram to start. You can close this page.'
        : 'Instagram messages to this account can now reach the reel agent. Send this account ID to the person setting it up, then close this page.',
      profile.professionalAccountId);
  } catch (e) {
    console.error(`[reels] could not ${step}:`, e instanceof Error ? e.message : e);
    return page(res, 502, 'Not connected',
      `Instagram signed you in, but we could not ${step}. Check that the account is a Business or Creator account, then open the link again.`);
  }
});
