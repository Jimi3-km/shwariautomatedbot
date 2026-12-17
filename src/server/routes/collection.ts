import { Router } from 'express';
import { serviceClient } from '../supabase.js';
import { requireAuth, requireAdmin, requireOwner, handler } from '../auth.js';
import { paystackConfigured } from '../services/paystack.js';
import {
  accountOf, connectAccount, openCheckout, payoutBanks, settleCollection, COLLECT_CURRENCIES,
} from '../services/collect.js';

/** Signed-in side: where a business wants its online payments to go. */
export const collectionRouter = Router();

collectionRouter.get('/collection', requireAuth, handler(async (req, res) => {
  const { tenantId } = req.ctx!;
  const account = await accountOf(tenantId);
  const { data: tenant } = await serviceClient.from('tenants')
    .select('business_name, currency').eq('id', tenantId).maybeSingle();
  const currency = String(tenant?.currency || 'KES').trim().toUpperCase();
  res.json({
    available: paystackConfigured() && COLLECT_CURRENCIES.includes(currency),
    currency,
    business_name: account?.business_name ?? tenant?.business_name ?? '',
    connected: Boolean(account),
    bank_name: account?.bank_name ?? null,
    last4: account?.last4 ?? null,
  });
}));

collectionRouter.get('/collection/banks', requireAuth, requireAdmin, handler(async (_req, res) => {
  res.json({ banks: await payoutBanks() });
}));

// The owner only: this decides where the money goes.
collectionRouter.put('/collection', requireAuth, requireOwner, handler(async (req, res) => {
  const ctx = req.ctx!;
  try {
    await connectAccount({
      tenantId: ctx.tenantId, userId: ctx.userId,
      businessName: String(req.body?.business_name || ''),
      bankCode: String(req.body?.bank_code || ''),
      accountNumber: String(req.body?.account_number || ''),
    });
  } catch (e) {
    return res.status(400).json({ error: e instanceof Error ? e.message : 'Could not connect.' });
  }
  res.json({ ok: true });
}));

collectionRouter.delete('/collection', requireAuth, requireOwner, handler(async (req, res) => {
  const { error } = await serviceClient.from('payout_accounts').delete().eq('tenant_id', req.ctx!.tenantId);
  if (error) return res.status(500).json({ error: 'Could not turn online payments off.' });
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
