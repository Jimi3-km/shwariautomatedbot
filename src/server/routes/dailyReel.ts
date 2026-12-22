import crypto from 'node:crypto';
import { Router } from 'express';
import type { NextFunction, Request, Response } from 'express';
import multer from 'multer';
import { handler } from '../auth.js';
import { serviceClient } from '../supabase.js';
import { MarketingError, isUuid } from '../services/marketing.js';
import { addDailyReel, recentDailyReels } from '../services/dailyReel.js';

/**
 * The daily reel job (GitHub Actions, scripts/daily-reel) hands its video in
 * here.
 *
 *   x-daily-reel-secret: $DAILY_REEL_SECRET
 *
 * The secret is its own, not INTERNAL_API_SECRET, so it can be rotated alone,
 * and it can only reach one workspace: DAILY_REEL_TENANT, given as that
 * workspace's id or its booking page name (shwari for ai.tryavora.space/b/shwari).
 * With either unset every call is refused. It adds proposals, or approved posts when the job asks.
 */
export const dailyReelRouter = Router();

// Vercel refuses request bodies over 4.5 MB, so the job keeps videos below 4 MB.
const MAX_BYTES = 4 * 1024 * 1024;
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_BYTES, files: 1, fields: 6 } });

function configured(): { secret: string; tenant: string } | null {
  const secret = (process.env.DAILY_REEL_SECRET || '').trim();
  const tenant = (process.env.DAILY_REEL_TENANT || '').trim().toLowerCase();
  return secret.length >= 32 && /^[a-z0-9-]{2,64}$/.test(tenant) ? { secret, tenant } : null;
}

/** The one workspace the job may reach, by id or by booking page name. */
async function tenantId(): Promise<string | null> {
  const { tenant } = configured()!;
  const { data } = await serviceClient
    .from('tenants').select('id').eq(isUuid(tenant) ? 'id' : 'booking_slug', tenant).limit(1);
  return Array.isArray(data) && data[0] ? String(data[0].id) : null;
}

function same(a: string, b: string): boolean {
  const x = crypto.createHash('sha256').update(a).digest();
  const y = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(x, y);
}

function requireDailyReelSecret(req: Request, res: Response, next: NextFunction) {
  const cfg = configured();
  if (!cfg) return res.status(503).json({ error: 'The daily reel is not configured' });
  const given = req.headers['x-daily-reel-secret'];
  if (typeof given !== 'string' || !given || !same(given, cfg.secret)) {
    console.warn('[daily-reel] rejected a call with a missing or incorrect secret');
    return res.status(401).json({ error: 'Unauthorized' });
  }
  next();
}

dailyReelRouter.get(
  '/internal/daily-reel/history',
  requireDailyReelSecret,
  handler(async (_req, res) => {
    const id = await tenantId();
    if (!id) return res.status(404).json({ error: 'DAILY_REEL_TENANT matches no workspace' });
    res.json({ reels: await recentDailyReels(id) });
  })
);

dailyReelRouter.post(
  '/internal/daily-reel',
  requireDailyReelSecret,
  (req, res, next) => upload.single('file')(req, res, (err: unknown) => {
    if (!err) return next();
    const tooBig = err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE';
    res.status(tooBig ? 413 : 400).json({ error: tooBig ? 'The video is over 4 MB.' : 'That upload was not valid.' });
  }),
  handler(async (req, res) => {
    const file = (req as Request & { file?: Express.Multer.File }).file;
    if (!file) return res.status(400).json({ error: 'file is required' });
    const body = (req.body ?? {}) as Record<string, unknown>;
    const id = await tenantId();
    if (!id) return res.status(404).json({ error: 'DAILY_REEL_TENANT matches no workspace' });
    try {
      const result = await addDailyReel({
        tenantId: id,
        video: file.buffer,
        caption: String(body.caption ?? ''),
        about: String(body.about ?? ''),
        date: String(body.date ?? ''),
        approve: body.approve === 'true' || body.approve === '1',
      });
      res.status(201).json(result);
    } catch (e) {
      if (e instanceof MarketingError) return res.status(e.status).json({ error: e.message });
      throw e;
    }
  })
);
