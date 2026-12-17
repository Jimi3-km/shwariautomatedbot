import { Router } from 'express';
import { serviceClient } from '../../supabase.js';
import { handler } from '../../auth.js';
import { settleTopup, validSignature } from '../../services/paystack.js';
import { settleCollection } from '../../services/collect.js';

/**
 * Paystack's notice that money arrived. The signature says it came from
 * Paystack; the amount is still read back from Paystack before any credit.
 * A failure answers 500 so that Paystack sends it again.
 */
export const paystackWebhookRouter = Router();

paystackWebhookRouter.post(
  '/webhooks/paystack',
  handler(async (req, res) => {
    const raw = Buffer.isBuffer(req.body) ? req.body : req.rawBody;
    if (!raw || !validSignature(raw, req.get('x-paystack-signature'))) {
      return res.status(401).json({ error: 'Bad signature' });
    }
    let event: any;
    try { event = JSON.parse(raw.toString('utf8')); } catch { return res.status(400).json({ error: 'Bad body' }); }
    if (event?.event === 'charge.success' && typeof event.data?.reference === 'string') {
      // col- is a customer paying a business; anything else is a business topping up.
      if (event.data.reference.startsWith('col-')) await settleCollection(event.data.reference);
      else await settleTopup(serviceClient, event.data.reference);
    }
    res.json({ ok: true });
  })
);
