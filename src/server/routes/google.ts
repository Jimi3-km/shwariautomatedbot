import { Router } from 'express';
import { requireAuth, requireAdmin, handler } from '../auth.js';
import { serviceClient } from '../supabase.js';
import { safeReturnOrigin, requestOrigin } from '../config/origins.js';
import { OFFICIAL_APP_URL } from '../services/authEmail.js';
import { authorizeUrl, createOAuthState, readOAuthState, googleConfigured, GoogleError } from '../services/google/api.js';
import { completeConnection, connectionFor, disconnect, syncDirtyAppointments } from '../services/google/sync.js';

/** Mounted before the signed-in routers: Google's redirect carries no session. */
export const googleCallbackRouter = Router();
export const googleRouter = Router();

/**
 * Google sends the browser here. Nothing is saved yet: the code goes back to
 * the app in the address fragment, which never reaches a server log, and the
 * signed-in owner completes the connection. So a link made by someone else
 * cannot attach your calendar to their business.
 */
googleCallbackRouter.get('/auth/google/callback', (req, res) => {
  const state = String(req.query.state ?? '');
  const parsed = readOAuthState(state);
  const origin = safeReturnOrigin(parsed?.returnTo) ?? OFFICIAL_APP_URL;
  const code = String(req.query.code ?? '');
  const back = !parsed
    ? 'google_error=expired'
    : !code
      ? 'google_error=cancelled'
      : parsed.purpose === 'drive'
        ? new URLSearchParams({ drive_code: code, drive_state: state }).toString()
        : new URLSearchParams({ google_code: code, google_state: state }).toString();
  res.setHeader('Cache-Control', 'no-store');
  res.redirect(302, `${origin}/integrations#${back}`);
});

googleRouter.get(
  '/google/status',
  requireAuth,
  handler(async (req, res) => {
    const conn = await connectionFor(req.ctx!.tenantId);
    const connected = conn?.status === 'active';
    let waiting = 0;
    if (connected) {
      const { count } = await serviceClient.from('appointments')
        .select('id', { count: 'exact', head: true })
        .eq('tenant_id', req.ctx!.tenantId).eq('calendar_dirty', true).eq('status', 'scheduled')
        .gte('starts_at', new Date().toISOString());
      waiting = count ?? 0;
    }
    res.json({
      available: googleConfigured(),
      connected,
      broken: conn?.status === 'broken',
      email: connected || conn?.status === 'broken' ? conn!.google_email : null,
      waiting,
    });
  })
);

googleRouter.post(
  '/google/connect',
  requireAuth,
  requireAdmin,
  handler(async (req, res) => {
    if (!googleConfigured()) {
      return res.status(503).json({ error: "This is a problem on our side; we've been notified." });
    }
    const state = createOAuthState({
      tenantId: req.ctx!.tenantId,
      userId: req.ctx!.userId,
      returnTo: safeReturnOrigin(requestOrigin(req)) ?? OFFICIAL_APP_URL,
    });
    res.json({ authorize_url: authorizeUrl(state) });
  })
);

googleRouter.post(
  '/google/complete',
  requireAuth,
  requireAdmin,
  handler(async (req, res) => {
    const ctx = req.ctx!;
    const state = readOAuthState(String(req.body?.state ?? ''));
    const code = String(req.body?.code ?? '');
    if (!state || !code || state.tenantId !== ctx.tenantId || state.userId !== ctx.userId) {
      return res.status(400).json({ error: 'That connection expired. Press Connect and try again.' });
    }
    try {
      const { email } = await completeConnection({ tenantId: ctx.tenantId, userId: ctx.userId, code });
      // Start copying now; the scheduler finishes whatever does not fit.
      await syncDirtyAppointments({ tenantId: ctx.tenantId, limit: 25, budgetMs: 20_000 });
      res.json({ connected: true, email });
    } catch (e) {
      console.warn('[google] connect failed:', e instanceof Error ? e.message : e);
      res.status(400).json({
        error: e instanceof GoogleError && e.reason === 'scopes'
          ? e.message
          : 'Google did not finish connecting. Please try again.',
      });
    }
  })
);

googleRouter.post(
  '/google/disconnect',
  requireAuth,
  requireAdmin,
  handler(async (req, res) => {
    await disconnect(req.ctx!.tenantId);
    res.json({ connected: false });
  })
);
