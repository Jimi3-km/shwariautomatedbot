import crypto from 'node:crypto';
import { Router } from 'express';
import type { Request, Response } from 'express';
import { readOpenLink, reelAgent, reelChatOn } from '../services/reels/index.js';

/**
 * The reel agent's two doors besides Instagram: the Google script reports what
 * it found in a reel, and the owner opens the live browser to do a step that
 * only they can do, such as logging in.
 */
export const reelChatRouter = Router();

const digest = (text: string) => crypto.createHash('sha256').update(text).digest();
const clean = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');

reelChatRouter.post('/reels/found', async (req: Request, res: Response) => {
  if (!reelChatOn()) return res.status(404).json({ ok: false });
  const secret = (process.env.REEL_AGENT_SECRET ?? '').trim();
  if (!crypto.timingSafeEqual(digest(String(req.body?.secret ?? '')), digest(secret))) {
    return res.status(401).json({ ok: false });
  }
  const url = clean(req.body?.url, 2000);
  const key = clean(req.body?.key, 200);
  if (!key) return res.status(400).json({ ok: false });
  const title = clean(req.body?.title, 200);
  const usable = /^https:\/\//i.test(url);
  const names = (Array.isArray(req.body?.names) ? req.body.names as unknown[] : [])
    .map((name) => clean(name, 120)).filter(Boolean).slice(0, 5);
  try {
    if (names.length) {
      await reelAgent.foundSeveral(names);
      return res.json({ ok: true });
    }
    await reelAgent.found({
      key, title: title || 'this opportunity', url: usable ? url : '',
      why: clean(req.body?.why, 300),
      open: req.body?.open === true && usable,
      unwatched: req.body?.watched === false,
    });
    res.json({ ok: true });
  } catch (e) {
    console.error('[reels] could not take in a reel:', e instanceof Error ? e.message : e);
    res.status(500).json({ ok: false });
  }
});

const page = (res: Response, status: number, body: string) =>
  res.status(status).set({
    'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', 'X-Robots-Tag': 'noindex',
  }).type('html').send(
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Your application</title></head>
<body style="font:16px/1.5 system-ui,sans-serif;max-width:480px;margin:12vh auto;padding:0 20px">${body}</body></html>`
  );

/**
 * The link only shows a button. Instagram opens links to draw a preview, and
 * that must not hand it the address of a browser someone is logged in to.
 */
reelChatRouter.get('/reels/open/:token', (req: Request, res: Response) => {
  if (!reelChatOn() || !readOpenLink(String(req.params.token))) {
    return page(res, 404, '<h1 style="font-size:22px">This link has expired</h1><p>Reply OPEN in the chat to get a new one.</p>');
  }
  page(res, 200, `<h1 style="font-size:22px">Your turn</h1>
<p>This opens the page the agent is working on. It can take half a minute. If it is still moving, let it settle. Then do the step it asked for, leave the page as it is, and reply DONE in Instagram. The agent carries on from there.</p>
<form method="post" onsubmit="this.b.disabled=true;this.b.textContent='Opening...'"><button name="b" style="font:inherit;padding:12px 20px;border:0;border-radius:8px;background:#111;color:#fff">Open the page</button></form>`);
});

reelChatRouter.post('/reels/open/:token', async (req: Request, res: Response) => {
  const id = reelChatOn() ? readOpenLink(String(req.params.token)) : null;
  let url: string | null = null;
  try {
    url = id ? await reelAgent.livePage(id) : null;
  } catch (e) {
    console.error('[reels] could not open the live page:', e instanceof Error ? e.message : e);
    return page(res, 502, '<h1 style="font-size:22px">The online browser did not open</h1><p>Wait a minute, then press the link in the chat again. If it keeps happening, the Browser Use account may be out of credit.</p>');
  }
  if (!url) {
    return page(res, 404, '<h1 style="font-size:22px">Nothing is waiting for you here</h1><p>The agent has moved on from this step. Reply STATUS in the chat to see where it is.</p>');
  }
  res.set({ 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' }).redirect(303, url);
});
