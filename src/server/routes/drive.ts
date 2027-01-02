import { Router } from 'express';
import { Readable } from 'node:stream';
import crypto from 'node:crypto';
import { requireAuth, requireAdmin, handler } from '../auth.js';
import { safeReturnOrigin, requestOrigin } from '../config/origins.js';
import { OFFICIAL_APP_URL } from '../services/authEmail.js';
import { authorizeUrl, createOAuthState, readOAuthState, googleConfigured, GoogleError } from '../services/google/api.js';
import {
  DRIVE_SCOPE, completeDriveConnection, disconnectDrive, driveConnectionFor, liveDrive, mediaSignature, openFile,
} from '../services/google/drive.js';

/** Mounted before the signed-in routers: a picture tag carries no session. */
export const driveMediaRouter = Router();
export const driveRouter = Router();

const TYPES: Record<string, string> = { jpg: 'image/jpeg', png: 'image/png', mp4: 'video/mp4' };

/** A library file, streamed from the business's Drive. The signature is the permission. */
driveMediaRouter.get('/drive-media/:tenant/:file', handler(async (req, res) => {
  const tenantId = String(req.params.tenant);
  const match = /^([A-Za-z0-9_-]{10,200})\.(jpg|png|mp4)$/.exec(String(req.params.file));
  if (!match || !/^[0-9a-f-]{36}$/i.test(tenantId)) return res.status(404).end();
  const [, fileId, ext] = match;

  const given = Buffer.from(String(req.query.s ?? ''));
  let expected: Buffer;
  try { expected = Buffer.from(mediaSignature(tenantId, fileId)); } catch { return res.status(404).end(); }
  if (given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) return res.status(404).end();

  const conn = await liveDrive(tenantId);
  if (!conn) return res.status(404).end();
  let file: Response;
  try {
    file = await openFile(conn, fileId, typeof req.headers.range === 'string' ? req.headers.range : undefined);
  } catch {
    return res.status(404).end();
  }
  res.status(file.status);
  res.setHeader('Content-Type', TYPES[ext]);
  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('Cache-Control', 'private, max-age=3600');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  for (const name of ['content-length', 'content-range']) {
    const value = file.headers.get(name);
    if (value) res.setHeader(name, value);
  }
  if (!file.body) return res.end();
  Readable.fromWeb(file.body as any).on('error', () => res.destroy()).pipe(res);
}));

driveRouter.get('/drive/status', requireAuth, handler(async (req, res) => {
  const conn = await driveConnectionFor(req.ctx!.tenantId);
  const connected = conn?.status === 'active';
  res.json({
    available: googleConfigured(),
    connected,
    broken: conn?.status === 'broken',
    email: connected || conn?.status === 'broken' ? conn!.google_email : null,
  });
}));

driveRouter.post('/drive/connect', requireAuth, requireAdmin, handler(async (req, res) => {
  if (!googleConfigured()) {
    return res.status(503).json({ error: "This is a problem on our side; we've been notified." });
  }
  const state = createOAuthState({
    tenantId: req.ctx!.tenantId,
    userId: req.ctx!.userId,
    returnTo: safeReturnOrigin(requestOrigin(req)) ?? OFFICIAL_APP_URL,
    purpose: 'drive',
  });
  res.json({ authorize_url: authorizeUrl(state, ['openid', 'email', DRIVE_SCOPE]) });
}));

driveRouter.post('/drive/complete', requireAuth, requireAdmin, handler(async (req, res) => {
  const ctx = req.ctx!;
  const state = readOAuthState(String(req.body?.state ?? ''));
  const code = String(req.body?.code ?? '');
  if (!state || !code || state.purpose !== 'drive' || state.tenantId !== ctx.tenantId || state.userId !== ctx.userId) {
    return res.status(400).json({ error: 'That connection expired. Press Connect and try again.' });
  }
  try {
    const { email } = await completeDriveConnection({ tenantId: ctx.tenantId, userId: ctx.userId, code });
    res.json({ connected: true, email });
  } catch (e) {
    console.warn('[drive] connect failed:', e instanceof Error ? e.message : e);
    res.status(400).json({
      error: e instanceof GoogleError && e.reason === 'scopes' ? e.message : 'Google did not finish connecting. Please try again.',
    });
  }
}));

driveRouter.post('/drive/disconnect', requireAuth, requireAdmin, handler(async (req, res) => {
  await disconnectDrive(req.ctx!.tenantId);
  res.json({ connected: false });
}));
