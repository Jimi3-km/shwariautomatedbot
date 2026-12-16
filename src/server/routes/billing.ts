import { Router } from 'express';
import { serviceClient } from '../supabase.js';
import { requireAuth, requireAdmin, handler } from '../auth.js';
import { requestOrigin, safeReturnOrigin } from '../config/origins.js';
import { OFFICIAL_APP_URL } from '../services/authEmail.js';
import {
  TOPUP_LIMITS, billingCurrency, paystackConfigured, settleTopup, startTopup,
} from '../services/paystack.js';

/**
 * A business's prepaid credit with Shwari. Everyone in the business can see
 * it; owners and managers add to it.
 */
export const billingRouter = Router();

async function currencyOf(tenantId: string): Promise<string> {
  const { data } = await serviceClient.from('tenants').select('currency').eq('id', tenantId).maybeSingle();
  return billingCurrency(data?.currency);
}

billingRouter.get(
  '/billing',
  requireAuth,
  handler(async (req, res) => {
    const { tenantId, db } = req.ctx!;
    const currency = await currencyOf(tenantId);
    const [balance, entries] = await Promise.all([
      db.from('billing_balances').select('balance').eq('tenant_id', tenantId).eq('currency', currency).maybeSingle(),
      db.from('billing_ledger').select('id, kind, amount, currency, note, created_at')
        .eq('tenant_id', tenantId).order('created_at', { ascending: false }).limit(50),
    ]);
    if (balance.error || entries.error) return res.status(503).json({ error: 'Billing is not available yet.' });
    res.json({
      enabled: paystackConfigured(),
      currency,
      limits: TOPUP_LIMITS[currency],
      balance: Number(balance.data?.balance ?? 0),
      entries: entries.data ?? [],
    });
  })
);

billingRouter.post(
  '/billing/topups',
  requireAuth,
  requireAdmin,
  handler(async (req, res) => {
    const ctx = req.ctx!;
    if (!paystackConfigured()) return res.status(503).json({ error: 'Online top-up is not set up yet.' });
    if (!ctx.email) return res.status(400).json({ error: 'Your account needs an email address to pay.' });

    const currency = await currencyOf(ctx.tenantId);
    const { min, max } = TOPUP_LIMITS[currency];
    const amount = Math.round(Number(req.body?.amount) * 100) / 100;
    if (!(amount >= min && amount <= max)) {
      return res.status(400).json({ error: `Enter an amount between ${currency} ${min} and ${currency} ${max}.` });
    }

    const origin = safeReturnOrigin(requestOrigin(req)) ?? OFFICIAL_APP_URL;
    const started = await startTopup(serviceClient, {
      tenantId: ctx.tenantId, userId: ctx.userId, email: ctx.email, amount, currency,
      callbackUrl: `${origin}/settings?tab=billing`,
    });
    res.status(201).json(started);
  })
);

/** Called when the person returns from checkout, in case the notice is late. */
billingRouter.post(
  '/billing/topups/:reference/check',
  requireAuth,
  handler(async (req, res) => {
    const status = await settleTopup(serviceClient, req.params.reference, req.ctx!.tenantId);
    if (status === 'unknown') return res.status(404).json({ error: 'Top-up not found' });
    res.json({ status });
  })
);
