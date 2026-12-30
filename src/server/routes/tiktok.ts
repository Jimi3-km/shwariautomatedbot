import { Router } from 'express';
import { requireAuth, requireAdmin, handler } from '../auth.js';
import { safeReturnOrigin, requestOrigin } from '../config/origins.js';
import { OFFICIAL_APP_URL } from '../services/authEmail.js';
import {
  tiktokConfigured, createState, readState, connectUrl, accessTokenFor, creatorInfo,
  connectionStatus, completeConnection, disconnect, TikTokConnectError,
} from '../services/tiktok/connection.js';

/** Mounted before the signed-in routers: TikTok's redirect carries no session. */
export const tiktokCallbackRouter = Router();
export const tiktokRouter = Router();

/**
 * TikTok sends the browser here. Nothing is saved yet: the code goes back to
 * the app in the address fragment, which never reaches a server log, and the
 * signed-in owner completes the connection. So a link made by someone else
 * cannot attach their TikTok to your business.
 */
tiktokCallbackRouter.get('/tiktok/callback', (req, res) => {
  const state = String(req.query.state ?? '');
  const parsed = readState(state);
  const origin = safeReturnOrigin(parsed?.returnTo) ?? OFFICIAL_APP_URL;
  const code = String(req.query.code ?? '');
  const back = !parsed
    ? 'tiktok_error=expired'
    : !code
      ? 'tiktok_error=cancelled'
      : new URLSearchParams({ tiktok_code: code, tiktok_state: state }).toString();
  res.setHeader('Cache-Control', 'no-store');
  res.redirect(302, `${origin}/integrations#${back}`);
});

tiktokRouter.get(
  '/tiktok/status',
  requireAuth,
  handler(async (req, res) => {
    res.json(await connectionStatus(req.ctx!.tenantId));
  })
);

tiktokRouter.post(
  '/tiktok/connect',
  requireAuth,
  requireAdmin,
  handler(async (req, res) => {
    if (!tiktokConfigured()) {
      return res.status(503).json({ error: 'TikTok is not set up yet.' });
    }
    const state = createState({
      tenantId: req.ctx!.tenantId,
      userId: req.ctx!.userId,
      returnTo: safeReturnOrigin(requestOrigin(req)) ?? OFFICIAL_APP_URL,
    });
    res.json({ authorize_url: connectUrl(state) });
  })
);

tiktokRouter.post(
  '/tiktok/complete',
  requireAuth,
  requireAdmin,
  handler(async (req, res) => {
    const ctx = req.ctx!;
    const state = readState(String(req.body?.state ?? ''));
    const code = String(req.body?.code ?? '');
    if (!state || !code || state.tenantId !== ctx.tenantId || state.userId !== ctx.userId) {
      return res.status(400).json({ error: 'That connection expired. Press Connect and try again.' });
    }
    try {
      const { nickname } = await completeConnection({ tenantId: ctx.tenantId, userId: ctx.userId, code });
      res.json({ connected: true, nickname });
    } catch (e) {
      console.warn('[tiktok] connect failed:', e instanceof Error ? e.message : e);
      res.status(400).json({
        error: e instanceof TikTokConnectError ? e.message : 'TikTok did not finish connecting. Please try again.',
      });
    }
  })
);

/** What the post settings screen may offer for the connected account. */
tiktokRouter.get(
  '/tiktok/creator',
  requireAuth,
  requireAdmin,
  handler(async (req, res) => {
    const token = await accessTokenFor(req.ctx!.tenantId);
    const creator = token ? await creatorInfo(token) : null;
    if (!creator) {
      return res.status(409).json({ error: 'TikTok did not return your posting options. Reconnect TikTok, or try again later.' });
    }
    res.json(creator);
  })
);

tiktokRouter.post(
  '/tiktok/disconnect',
  requireAuth,
  requireAdmin,
  handler(async (req, res) => {
    await disconnect(req.ctx!.tenantId);
    res.json({ connected: false });
  })
);
