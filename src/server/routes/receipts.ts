import { renderReceiptDocument } from '../services/receiptHtml.js';
import { Router } from 'express';
import type { Request, Response } from 'express';
import { requireAuth, requireWrite, handler } from '../auth.js';

export const receiptsRouter = Router();

/**
 * HTML escaping for every dynamic value that reaches the receipt template.
 * The previous implementation interpolated request body fields straight into
 * an HTML document that was then emailed, which was an HTML injection vector
 * in an unauthenticated endpoint.
 */
export function esc(value: unknown): string {
  if (value == null) return '';
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function money(amount: unknown, currency: string): string {
  const n = Number(amount);
  if (!Number.isFinite(n)) return esc(currency);
  return `${esc(currency)} ${n.toLocaleString('en-KE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

interface ReceiptInput {
  business: any;
  payment: any;
  order: any | null;
  lead: any | null;
}

export function renderReceiptHtml(input: ReceiptInput): string {
  // One design for every form of the receipt: see services/receiptHtml.ts.
  return renderReceiptDocument(input);
}

/**
 * The receipt for a verified payment: looking at it, and sending it.
 *
 * Replaces the old /api/send-receipt, which was an unauthenticated email relay
 * that would email arbitrary HTML to any address in the request body. Now:
 *   - authenticated, and the tenant comes from the session
 *   - the payment must belong to that tenant (RLS + explicit filter)
 *   - the payment must actually be verified
 *   - every dynamic value is HTML escaped
 *   - branding, business details and order prefix come from the tenant row
 *
 * GET only draws it. POST sends it, by the same path as the receipt that goes
 * out on verification: the customer's chat, and their email if on file.
 * Nothing is read from the request body, so the recipient cannot be chosen.
 */
async function verifiedReceipt(req: Request, res: Response) {
  const ctx = req.ctx!;

  const { data: payment, error } = await ctx.db
    .from('payments').select('*').eq('id', req.params.id).eq('tenant_id', ctx.tenantId).maybeSingle();
  if (error) { res.status(400).json({ error: error.message }); return null; }
  if (!payment) { res.status(404).json({ error: 'Payment not found' }); return null; }

  if (payment.verification_status !== 'verified') {
    res.status(409).json({
      error: 'A receipt can only be issued for a verified payment',
      verification_status: payment.verification_status,
    });
    return null;
  }

  const { data: business } = await ctx.db
    .from('tenants')
    .select('business_name, address, currency, order_prefix, branding, contact_info, timezone')
    .eq('id', ctx.tenantId).single();

  let { data: order } = payment.order_id
    ? await ctx.db.from('orders').select('*').eq('id', payment.order_id).eq('tenant_id', ctx.tenantId).maybeSingle()
    : { data: null as any };

  let { data: lead } = payment.lead_id
    ? await ctx.db.from('leads').select('*').eq('id', payment.lead_id).eq('tenant_id', ctx.tenantId).maybeSingle()
    : { data: null as any };

  // A payment for an invoice is receipted with the invoice's own lines.
  if (!order && payment.invoice_id) {
    const { data: inv } = await ctx.db.from('invoices')
      .select('invoice_no, items, customer_name, customer_phone, customer_email')
      .eq('id', payment.invoice_id).eq('tenant_id', ctx.tenantId).maybeSingle();
    if (inv) {
      order = { order_ref: inv.invoice_no, items: inv.items, delivery_location: null };
      lead = lead ?? { customer_name: inv.customer_name, phone: inv.customer_phone, email: inv.customer_email };
    }
  }

  return {
    paymentId: payment.id as string,
    order_ref: (order?.order_ref ?? null) as string | null,
    recipient: (payment.customer_email || lead?.email || null) as string | null,
    html: renderReceiptHtml({ business, payment, order, lead }),
  };
}

receiptsRouter.get(
  '/payments/:id/receipt',
  requireAuth,
  handler(async (req, res) => {
    const receipt = await verifiedReceipt(req, res);
    if (!receipt) return;
    res.json({ order_ref: receipt.order_ref, recipient: receipt.recipient, html: receipt.html });
  })
);

receiptsRouter.post(
  '/payments/:id/receipt',
  requireAuth,
  requireWrite,
  handler(async (req, res) => {
    const ctx = req.ctx!;
    const receipt = await verifiedReceipt(req, res);
    if (!receipt) return;

    // Imported here because paymentNotice imports the renderer from this file.
    const { notifyPaymentVerified } = await import('../services/paymentNotice.js');
    const out = await notifyPaymentVerified({
      tenantId: ctx.tenantId, paymentId: receipt.paymentId, resend: true, issuedBy: ctx.userId,
    });

    res.json({
      order_ref: receipt.order_ref,
      recipient: receipt.recipient,
      html: receipt.html,
      delivery: {
        sent: out.notified || out.receipt_emailed,
        in_chat: out.notified,
        as_photo: out.receipt_image,
        emailed: out.receipt_emailed,
        ...(out.reason ? { reason: out.reason } : {}),
      },
    });
  })
);
