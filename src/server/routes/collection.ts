import { Router } from 'express';
import { serviceClient } from '../supabase.js';
import { requireAuth, requireAdmin, handler } from '../auth.js';
import {
  accountOf, connectAccount, openCheckout, settleCollection, validClientSignature, webhookUrl,
} from '../services/collect.js';

/** Signed-in side: a business connecting its own Paystack account. */
export const collectionRouter = Router();

collectionRouter.get('/collection', requireAuth, handler(async (req, res) => {
  const { tenantId } = req.ctx!;
  const account = await accountOf(tenantId);
  res.json({
    connected: Boolean(account),
    live: account?.live ?? false,
    last4: account?.last4 ?? null,
    webhook_url: webhookUrl(tenantId),
  });
}));

collectionRouter.put('/collection', requireAuth, requireAdmin, handler(async (req, res) => {
  const ctx = req.ctx!;
  try {
    await connectAccount(ctx.tenantId, ctx.userId, String(req.body?.secret_key || '').trim());
  } catch (e) {
    return res.status(400).json({ error: e instanceof Error ? e.message : 'Could not connect.' });
  }
  res.json({ ok: true });
}));

collectionRouter.delete('/collection', requireAuth, requireAdmin, handler(async (req, res) => {
  await serviceClient.from('payment_accounts').delete().eq('tenant_id', req.ctx!.tenantId);
  res.json({ ok: true });
}));

/** Open to anyone: a customer paying, and Paystack saying they did. */
export const publicPayRouter = Router();

const page = (text: string) =>
  `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Payment</title><body style="font-family:sans-serif;max-width:420px;margin:15vh auto;padding:0 20px;text-align:center"><p>${text}</p>`;

publicPayRouter.get('/public/pay/return', handler(async (req, res) => {
  const reference = String(req.query.reference || '').slice(0, 80);
  const status = reference ? await settleCollection(reference).catch(() => 'pending') : 'unknown';
  res.type('html').send(page(
    status === 'paid' ? 'Payment received. Thank you.'
      : status === 'unknown' ? 'We could not find that payment.'
      : 'Your payment is not confirmed yet. The business will see it once it is.'));
}));

publicPayRouter.get('/public/pay/:kind/:id', handler(async (req, res) => {
  const kind = req.params.kind;
  if (kind !== 'order' && kind !== 'invoice' && kind !== 'booking') return res.status(404).type('html').send(page('Not found.'));
  const result = await openCheckout(kind, req.params.id)
    .catch(() => ({ error: 'Could not start the payment. Please try again.' }));
  if ('url' in result) return res.redirect(302, result.url);
  res.type('html').send(page(result.error));
}));

publicPayRouter.post('/webhooks/paystack/client/:tenantId', handler(async (req, res) => {
  const raw = Buffer.isBuffer(req.body) ? req.body : req.rawBody;
  const { tenantId } = req.params;
  if (!raw || !/^[0-9a-f-]{36}$/i.test(tenantId) || !(await validClientSignature(tenantId, raw, req.get('x-paystack-signature')))) {
    return res.status(401).json({ error: 'Bad signature' });
  }
  let event: any;
  try { event = JSON.parse(raw.toString('utf8')); } catch { return res.status(400).json({ error: 'Bad body' }); }
  if (event?.event === 'charge.success' && typeof event.data?.reference === 'string') {
    await settleCollection(event.data.reference, tenantId);
  }
  res.json({ ok: true });
}));
