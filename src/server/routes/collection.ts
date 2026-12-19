import express, { Router } from 'express';
import { serviceClient } from '../supabase.js';
import { requireAuth, requireAdmin, requireOwner, handler } from '../auth.js';
import { paystackConfigured } from '../services/paystack.js';
import {
  accountOf, connectAccount, dueOn, openCheckout, payoutBanks, settleCollection, COLLECT_CURRENCIES,
} from '../services/collect.js';
import { connectDaraja, darajaOf, promptPayment, settleStk } from '../services/daraja.js';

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

// The business's own M-Pesa (Daraja) app. Secrets go in and never come back out.
collectionRouter.get('/collection/daraja', requireAuth, handler(async (req, res) => {
  const account = await darajaOf(req.ctx!.tenantId);
  res.json({
    connected: Boolean(account),
    environment: account?.environment ?? null,
    kind: account?.kind ?? null,
    number: account ? account.till_number ?? account.shortcode : null,
  });
}));

collectionRouter.put('/collection/daraja', requireAuth, requireOwner, handler(async (req, res) => {
  const ctx = req.ctx!;
  const field = (name: string) => String(req.body?.[name] || '').trim().slice(0, 300);
  try {
    await connectDaraja({
      tenantId: ctx.tenantId, userId: ctx.userId,
      environment: field('environment'), kind: field('kind'),
      shortcode: field('shortcode'), tillNumber: field('till_number'),
      key: field('consumer_key'), secret: field('consumer_secret'), passkey: field('passkey'),
    });
  } catch (e) {
    return res.status(400).json({ error: e instanceof Error ? e.message : 'Could not connect.' });
  }
  res.json({ ok: true });
}));

collectionRouter.delete('/collection/daraja', requireAuth, requireOwner, handler(async (req, res) => {
  const { error } = await serviceClient.from('daraja_accounts').delete().eq('tenant_id', req.ctx!.tenantId);
  if (error) return res.status(500).json({ error: 'Could not disconnect M-Pesa.' });
  res.json({ ok: true });
}));

/** Open to anyone: a customer paying, and Paystack saying they did. */
export const publicPayRouter = Router();

const page = (text: string) =>
  `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Payment</title><body style="font-family:sans-serif;max-width:420px;margin:15vh auto;padding:0 20px;text-align:center"><p>${text}</p>`;

const form = (action: string, problem = '') => page(
  `${problem ? `<strong>${problem}</strong><br><br>` : ''}Enter your M-Pesa number. You will get a prompt on your phone.` +
  `<form method="post" action="${action}" style="margin-top:16px"><input name="phone" inputmode="tel" required placeholder="0712 345 678" style="font-size:16px;padding:10px;width:100%;box-sizing:border-box"><button style="font-size:16px;padding:12px;margin-top:12px;width:100%">Pay with M-Pesa</button></form>`);

/** A way back to the booking page of the business being paid. */
async function backLink(reference: string): Promise<string> {
  const { data: c } = await serviceClient.from('collections').select('tenant_id').eq('reference', reference).maybeSingle();
  if (!c) return '';
  const { data: t } = await serviceClient.from('tenants').select('booking_slug').eq('id', c.tenant_id).maybeSingle();
  return t?.booking_slug ? `<br><br><a href="/b/${encodeURIComponent(t.booking_slug)}">Back to the site</a>` : '';
}

publicPayRouter.get('/public/pay/status/:reference', handler(async (req, res) => {
  const reference = String(req.params.reference).slice(0, 80);
  const status = await settleStk(reference).catch(() => 'pending');
  const receipted = status === 'paid'
    ? (await serviceClient.from('payments').select('receipt_sent_at, customer_email').eq('provider_reference', reference).maybeSingle()).data
    : null;
  // Safaricom limits how often it may be asked.
  if (status === 'pending') res.setHeader('Refresh', '10');
  const back = status === 'unknown' ? '' : await backLink(reference).catch(() => '');
  res.type('html').send(page(
    status === 'paid' ? `Payment received. Thank you.${receipted?.receipt_sent_at && receipted.customer_email ? '<br>Your receipt is on its way to your email.' : ''}`
      : status === 'failed' ? 'The payment did not go through. Go back and try again.'
      : status === 'unknown' ? 'We could not find that payment.'
      : 'Check your phone and enter your M-Pesa PIN. This page updates by itself.') + back);
}));

publicPayRouter.post('/public/pay/:kind/:id', express.urlencoded({ extended: false, limit: '2kb' }), handler(async (req, res) => {
  const kind = req.params.kind;
  if (kind !== 'order' && kind !== 'invoice' && kind !== 'booking') return res.status(404).type('html').send(page('Not found.'));
  const result = await promptPayment(kind, req.params.id, String(req.body?.phone || ''))
    .catch(() => ({ error: 'Could not send the request. Please try again.' }));
  if ('reference' in result) return res.redirect(303, `/api/public/pay/status/${result.reference}`);
  res.type('html').send(form(`/api/public/pay/${kind}/${encodeURIComponent(req.params.id)}`, result.error));
}));

// Unsigned, so it only tells us to go and ask Safaricom.
publicPayRouter.post('/webhooks/daraja/:reference', handler(async (req, res) => {
  const items: any[] = req.body?.Body?.stkCallback?.CallbackMetadata?.Item ?? [];
  const receipt = items.find?.((i) => i?.Name === 'MpesaReceiptNumber')?.Value;
  // Safaricom's query can lag its callback, so ask a few times for a paid one.
  for (let tries = 0; tries < 3; tries++) {
    const status = await settleStk(String(req.params.reference).slice(0, 80), typeof receipt === 'string' ? receipt : undefined)
      .catch((e) => { console.warn('[daraja] callback:', e instanceof Error ? e.message : e); return 'pending'; });
    if (status !== 'pending' || typeof receipt !== 'string') break;
    await new Promise((done) => setTimeout(done, 4_000));
  }
  res.json({ ResultCode: 0, ResultDesc: 'Accepted' });
}));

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
  // A business with its own M-Pesa app is paid by a prompt to the customer's phone.
  const due = await dueOn(kind, req.params.id).catch(() => null);
  if (due && !due.paid && due.currency === 'KES' && await darajaOf(due.tenantId).catch(() => null)) {
    return res.type('html').send(form(`/api/public/pay/${kind}/${encodeURIComponent(req.params.id)}`));
  }
  const result = await openCheckout(kind, req.params.id)
    .catch(() => ({ error: 'Could not start the payment. Please try again.' }));
  if ('url' in result) return res.redirect(302, result.url);
  res.type('html').send(page(result.error));
}));
