import { liveChannelId } from './invoices.js';
import { sendDocumentToCustomer } from '../channels/media.js';
import { receiptImageUrl, receiptPdfUrl } from './receiptImage.js';
import { sendImageToCustomer } from '../channels/media.js';
import { notify, logReceipt } from './notify.js';
import { serviceClient } from '../supabase.js';
import { getProvider, ProviderError } from '../channels/providers/index.js';
import { isBrevoConfigured, sendBrevoEmail, esc } from './brevo.js';
import { renderReceiptHtml } from '../routes/receipts.js';

/**
 * Telling a customer their payment has been confirmed, and giving them the
 * receipt.
 *
 * An agent is never allowed to say a payment arrived: it cannot know. A person
 * checking the money and pressing Verify is the moment it becomes true, and
 * the customer - who was told "a colleague will confirm shortly" - is waiting
 * to hear it. So the confirmation and the receipt go out here, on the back of
 * that human decision: as a message on the channel the customer has been
 * talking on, and as an email when we have their address.
 *
 * The wording is fixed rather than written by a model. Every figure in it
 * comes from the payment and order rows the person just verified, so there is
 * nothing for a model to get wrong.
 */

export interface PaymentNoticeInput {
  tenantId: string;
  paymentId: string;
  /**
   * Send it again on request. Skips the once-per-payment check and the team
   * notification: the customer asked for another copy, nothing new happened.
   */
  resend?: boolean;
  /** The staff member who asked for another copy. */
  issuedBy?: string | null;
  /** Send it in this conversation instead: the one the customer is asking in. */
  conversationId?: string;
}

export interface PaymentNoticeResult {
  /** The confirmation and receipt reached the customer's chat. */
  notified: boolean;
  channel?: string;
  /** The receipt was emailed as well. */
  receipt_emailed: boolean;
  /** The receipt went out as a photo in the chat. */
  receipt_image: boolean;
  /** Why the customer was not reached, when they were not. */
  reason?: string;
}

function money(amount: unknown, currency: unknown): string | null {
  const n = Number(amount);
  if (amount === null || amount === undefined || amount === '' || !Number.isFinite(n)) return null;
  const formatted = n.toLocaleString('en-US', { maximumFractionDigits: 2 });
  return `${String(currency || '').toUpperCase().trim() || 'KES'} ${formatted}`;
}

interface OrderItem { name?: unknown; qty?: unknown; price?: unknown }

/** The message itself. Exported so the wording can be tested on its own. */
export function paymentConfirmationText(opts: {
  customerName?: string | null;
  businessName?: string | null;
  amount: number | string | null;
  currency: string | null;
  orderRef?: string | null;
  items?: OrderItem[] | null;
  method?: string | null;
  transactionCode?: string | null;
  deliveryLocation?: string | null;
  verifiedAt?: string | null;
  timezone?: string | null;
}): string {
  const first = (opts.customerName ?? '').trim().split(/\s+/)[0] ?? '';
  const hello = first && /^[\p{L}'-]{2,20}$/u.test(first) ? `Hi ${first}, ` : 'Hi, ';
  const sum = money(opts.amount, opts.currency);
  const what = sum ? `your payment of ${sum}` : 'your payment';
  const forOrder = opts.orderRef ? ` for order ${opts.orderRef}` : '';
  const lines: string[] = [
    `${hello}we have received and confirmed ${what}${forOrder}.${opts.orderRef ? ' Your order is now confirmed and we will update you on the next step.' : ''}`,
  ];

  // The receipt, as text, so it arrives where the conversation is.
  const receipt: string[] = [];
  if (opts.orderRef) receipt.push(`Order: ${opts.orderRef}`);
  const items = (Array.isArray(opts.items) ? opts.items : [])
    .map((i) => {
      const name = typeof i?.name === 'string' ? i.name.trim() : '';
      if (!name) return '';
      const qty = Number(i.qty);
      return `${Number.isFinite(qty) && qty > 1 ? `${qty} x ` : ''}${name}`;
    })
    .filter(Boolean);
  if (items.length) receipt.push(`Items: ${items.join(', ')}`);
  if (sum) receipt.push(`Amount paid: ${sum}`);
  const how = [opts.method, opts.transactionCode ? `ref ${opts.transactionCode}` : ''].filter(Boolean).join(', ');
  if (how) receipt.push(`Paid by: ${how}`);
  if (opts.deliveryLocation) receipt.push(`Delivery to: ${opts.deliveryLocation}`);
  if (opts.verifiedAt) {
    const at = new Date(opts.verifiedAt);
    if (!Number.isNaN(at.getTime())) {
      let date: string;
      try {
        date = at.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: opts.timezone || 'UTC' });
      } catch {
        date = at.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
      }
      receipt.push(`Date: ${date}`);
    }
  }
  if (receipt.length) lines.push('', 'RECEIPT', ...receipt.map((r) => `- ${r}`));

  lines.push('', opts.businessName ? `Thank you for choosing ${opts.businessName}.` : 'Thank you.');
  return lines.join('\n').trim();
}

/**
 * Send the confirmation and receipt. Never throws: verifying a payment must
 * succeed even when the customer cannot be reached, and the caller reports
 * which happened.
 */
export async function notifyPaymentVerified(input: PaymentNoticeInput): Promise<PaymentNoticeResult> {
  const result: PaymentNoticeResult = { notified: false, receipt_emailed: false, receipt_image: false };
  try {
    const { data: payment } = await serviceClient
      .from('payments').select('*')
      .eq('tenant_id', input.tenantId).eq('id', input.paymentId).maybeSingle();
    if (!payment) return { ...result, reason: 'The payment could not be read back.' };

    const [{ data: business }, orderRes, leadRes] = await Promise.all([
      serviceClient.from('tenants')
        .select('business_name, address, currency, order_prefix, branding, contact_info, timezone')
        .eq('id', input.tenantId).maybeSingle(),
      payment.order_id
        ? serviceClient.from('orders').select('*').eq('tenant_id', input.tenantId).eq('id', payment.order_id).maybeSingle()
        : Promise.resolve({ data: null } as any),
      payment.lead_id !== null && payment.lead_id !== undefined
        ? serviceClient.from('leads').select('*').eq('tenant_id', input.tenantId).eq('id', payment.lead_id).maybeSingle()
        : Promise.resolve({ data: null } as any),
    ]);
    let order: any = orderRes.data;
    let lead: any = leadRes.data;
    // A payment for an invoice is receipted with the invoice's own lines, and
    // goes to the conversation the invoice was sent in.
    if (!order && (payment as any).invoice_id) {
      const { data: inv } = await serviceClient.from('invoices')
        .select('invoice_no, items, customer_name, customer_phone, customer_email, conversation_id')
        .eq('tenant_id', input.tenantId).eq('id', (payment as any).invoice_id).maybeSingle();
      if (inv) {
        order = { order_ref: inv.invoice_no, items: inv.items, delivery_location: null };
        if (!lead) lead = { customer_name: inv.customer_name, phone: inv.customer_phone, email: inv.customer_email };
        if (!payment.conversation_id && inv.conversation_id) (payment as any).conversation_id = inv.conversation_id;
      }
    }

    // --- the receipt by email, when there is an address ---------------------
    const email = String(payment.customer_email || (lead as any)?.email || '').trim();
    if (email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && isBrevoConfigured() && business && (input.resend || !payment.receipt_sent_at)) {
      const receiptEmail = {
        to: [{ email, name: (lead as any)?.customer_name || undefined }],
        subject: `Your receipt from ${(business as any).business_name || 'us'}${(order as any)?.order_ref ? ` - ${(order as any).order_ref}` : ''}`,
        htmlContent: renderReceiptHtml({ business, payment, order: order ?? null, lead: lead ?? null }),
        tags: ['receipt'],
        tenantId: input.tenantId,
        senderName: (business as any).business_name || undefined,
      };
      // The receipt as a PDF, attached. If the email service cannot fetch it,
      // the receipt still goes without it.
      const document = receiptPdfUrl(input.paymentId);
      const fileName = `Receipt ${(order as any)?.order_ref ?? ''}`.trim() + '.pdf';
      let sent: any = document
        ? await sendBrevoEmail({ ...receiptEmail, attachments: [{ url: document, name: fileName }] } as any).catch(() => ({ success: false }))
        : { success: false };
      if (!sent?.success) {
        sent = await sendBrevoEmail(receiptEmail as any).catch(() => ({ success: false }));
      }
      result.receipt_emailed = Boolean((sent as any)?.success);
    }

    // --- the confirmation and receipt in the conversation --------------------
    const chat = await sendInChat(input, payment, business, order, lead);
    Object.assign(result, { notified: chat.notified, channel: chat.channel, reason: chat.reason, receipt_image: Boolean(chat.image) });

    // --- keep the receipt, and tell the team ---------------------------------
    const firstTime = chat.reason !== 'The customer was already told about this payment.';
    if (firstTime && input.resend) {
      await logReceipt({
        tenantId: input.tenantId, paymentId: input.paymentId,
        orderId: payment.order_id ?? null, leadId: payment.lead_id ?? null,
        orderRef: (order as any)?.order_ref ?? null, amount: payment.amount,
        currency: payment.currency || (business as any)?.currency || null,
        textBody: `[Resent on request]\n${chat.text ?? ''}`,
        htmlBody: business ? renderReceiptHtml({ business, payment, order: order ?? null, lead: lead ?? null }) : null,
        issuedBy: input.issuedBy ?? null,
        sentInChat: chat.notified, sentByEmail: result.receipt_emailed,
        recipientEmail: result.receipt_emailed ? email : null,
      });
    } else if (firstTime) {
      await logReceipt({
        tenantId: input.tenantId,
        paymentId: input.paymentId,
        orderId: payment.order_id ?? null,
        leadId: payment.lead_id ?? null,
        orderRef: (order as any)?.order_ref ?? null,
        amount: payment.amount,
        currency: payment.currency || (business as any)?.currency || null,
        textBody: chat.text ?? '',
        htmlBody: business ? renderReceiptHtml({ business, payment, order: order ?? null, lead: lead ?? null }) : null,
        sentInChat: chat.notified,
        sentByEmail: result.receipt_emailed,
        recipientEmail: result.receipt_emailed ? email : null,
        issuedBy: payment.verified_by ?? null,
      });
      const sum = money(payment.amount, payment.currency || (business as any)?.currency);
      const who = (lead as any)?.customer_name || payment.customer_id || 'a customer';
      const forWhat = (order as any)?.order_ref ? ` - ${(order as any).order_ref}` : '';
      // No staff member pressed Verify: the payment provider confirmed it.
      const online = !payment.verified_by;
      if (online) await emailOwners(input.tenantId, sum ?? 'A payment', who, forWhat, payment.transaction_code);
      await notify({
        tenantId: input.tenantId,
        kind: 'payment_verified',
        title: `${online ? 'Payment received' : 'Payment verified'}${forWhat}`,
        body: `${sum ?? 'A payment'} from ${who} was ${online ? 'paid online' : 'verified'}. Receipt ${[chat.notified && 'sent in the chat', result.receipt_emailed && 'emailed'].filter(Boolean).join(' and ') || 'not sent: no chat or email for this customer'}.`,
        link: '/payments',
        refId: input.paymentId,
        ownersEmailed: online,
      });
    }

    if (result.notified || result.receipt_emailed) {
      await serviceClient.from('payments')
        .update({ receipt_sent_at: new Date().toISOString() })
        .eq('tenant_id', input.tenantId).eq('id', input.paymentId);
    }
    return result;
  } catch (e) {
    console.error('[payment-notice] unexpected failure:', e instanceof Error ? e.message : e);
    return { ...result, reason: 'The customer could not be notified.' };
  }
}

/** Tell the owners by email. A failure here never undoes a payment. */
async function emailOwners(tenantId: string, sum: string, who: string, forWhat: string, code: unknown): Promise<void> {
  try {
    if (!isBrevoConfigured()) return;
    const { data: owners } = await serviceClient.from('tenant_users')
      .select('user_id').eq('tenant_id', tenantId).eq('role', 'owner');
    const users = await Promise.all((owners ?? []).map((o: any) => serviceClient.auth.admin.getUserById(o.user_id)));
    const to = users.map((u) => u.data?.user?.email).filter(Boolean).map((email) => ({ email: email as string }));
    if (!to.length) return;
    const line = `${sum} received from ${who}${forWhat}${code ? ` (ref ${code})` : ''}.`;
    await sendBrevoEmail({
      to,
      subject: `You have been paid ${sum}${forWhat}`,
      htmlContent: `<p>${esc(line)}</p><p><a href="https://ai.tryavora.space/payments">See the payment</a></p>`,
      tags: ['payment-received'],
      tenantId,
    } as any);
  } catch (e) {
    console.warn('[payment-notice] owner not emailed:', e instanceof Error ? e.message : e);
  }
}

async function sendInChat(
  input: PaymentNoticeInput, payment: any, business: any, order: any, lead: any
): Promise<Pick<PaymentNoticeResult, 'notified' | 'channel' | 'reason'> & { text?: string; image?: boolean }> {
  // The conversation the claim was made in, or else the customer's latest.
  let conv: any = null;
  const asked = input.conversationId ?? payment.conversation_id;
  if (asked) {
    const { data } = await serviceClient
      .from('conversations').select('id, channel_id, channel_type, customer_id, customer_name')
      .eq('tenant_id', input.tenantId).eq('id', asked).maybeSingle();
    conv = data;
  }
  if (!conv && payment.lead_id !== null && payment.lead_id !== undefined) {
    const { data } = await serviceClient
      .from('conversations').select('id, channel_id, channel_type, customer_id, customer_name')
      .eq('tenant_id', input.tenantId).eq('lead_id', payment.lead_id)
      .order('last_message_at', { ascending: false }).limit(1);
    conv = Array.isArray(data) ? data[0] : null;
  }
  if (!conv?.customer_id) {
    return { notified: false, reason: 'There is no conversation with this customer to reply in.' };
  }

  // One confirmation per payment, however many times Verify is pressed.
  const { data: already } = await serviceClient
    .from('conversation_messages').select('id, extracted')
    .eq('tenant_id', input.tenantId).eq('conversation_id', conv.id)
    .eq('extracted->>payment_id', input.paymentId).limit(5);
  // An earlier attempt that never reached the customer does not count.
  const delivered = (Array.isArray(already) ? already : [])
    .filter((m: any) => m?.extracted?.delivery?.status !== 'failed');
  if (delivered.length && !input.resend) {
    return { notified: false, reason: 'The customer was already told about this payment.' };
  }

  const text = paymentConfirmationText({
    customerName: lead?.customer_name || conv.customer_name,
    businessName: business?.business_name ?? null,
    amount: payment.amount,
    currency: payment.currency || business?.currency || null,
    orderRef: order?.order_ref ?? null,
    items: Array.isArray(order?.items) ? order.items : null,
    method: payment.payment_method ?? null,
    transactionCode: payment.transaction_code ?? null,
    deliveryLocation: order?.delivery_location ?? null,
    verifiedAt: payment.verified_at ?? new Date().toISOString(),
    timezone: business?.timezone ?? null,
  });

  // The receipt as a picture, fetched by the chat platform from a signed
  // address. Kept on the transcript row too, so web chat and the Inbox have it.
  const imageUrl = receiptImageUrl(input.paymentId);
  const pdfUrl = receiptPdfUrl(input.paymentId);
  const pdfName = `Receipt ${order?.order_ref ?? ''}`.trim() + '.pdf';
  const extracted: Record<string, unknown> = {
    agent: 'shwari', department: 'orders',
    payment_confirmation: true, receipt: true, payment_id: input.paymentId,
    ...(imageUrl ? { image_url: imageUrl } : {}),
    ...(pdfUrl ? { file_url: pdfUrl, file_name: pdfName } : {}),
    ...(input.resend ? { resent: true } : {}),
  };
  const { data: row, error: insertErr } = await serviceClient
    .from('conversation_messages')
    .insert({ tenant_id: input.tenantId, conversation_id: conv.id, sender: 'agent', body: text, extracted })
    .select('id').maybeSingle();
  if (insertErr) {
    console.error('[payment-notice] could not record the confirmation:', insertErr.message);
    return { notified: false, reason: 'The confirmation could not be saved.' };
  }

  await serviceClient
    .from('conversations')
    .update({ last_message_at: new Date().toISOString(), last_message_preview: text.slice(0, 160) })
    .eq('id', conv.id).eq('tenant_id', input.tenantId);

  // Web chat reads the transcript; the row above is the delivery.
  if (conv.channel_type === 'webchat') return { notified: true, channel: 'webchat', text, image: Boolean(imageUrl) };

  const provider = getProvider(conv.channel_type);
  // The conversation's own channel only while it is still connected.
  const channelId = await liveChannelId(input.tenantId, conv.channel_type, conv.channel_id);
  if (!provider || !channelId) {
    await markFailed(input.tenantId, (row as any)?.id, extracted, 'That channel is no longer connected.');
    return { notified: false, reason: 'That channel is no longer connected.', text };
  }

  try {
    await provider.sendMessage(channelId, conv.customer_id, text, { tenantId: input.tenantId, userId: '' });

    // Then the receipt itself, twice over: as a photo, which shows in the chat
    // without being opened and is what people screenshot and forward, and as
    // a PDF to keep. The photo used to be sent only when the PDF was refused,
    // so on WhatsApp, which accepts the PDF, no photo ever went out. The text
    // has already arrived, so either failing costs nothing.
    const caption = order?.order_ref ? `Receipt ${order.order_ref}` : 'Receipt';
    const outcome: Record<string, string> = {};
    let image = false;
    if (imageUrl) {
      const photo = await sendImageToCustomer({
        tenantId: input.tenantId, channelType: conv.channel_type, channelId,
        customerId: conv.customer_id, imageUrl, caption,
      });
      image = photo.sent;
      outcome.photo = photo.sent ? 'sent' : (photo.reason ?? 'not sent');
      if (!photo.sent) console.warn('[payment-notice] receipt photo not sent:', photo.reason);
    }
    if (pdfUrl) {
      const doc = await sendDocumentToCustomer({
        tenantId: input.tenantId, channelType: conv.channel_type, channelId,
        customerId: conv.customer_id, fileUrl: pdfUrl, filename: pdfName,
        // The photo already carries the caption; a second one is noise.
        ...(image ? {} : { caption }),
      });
      outcome.file = doc.sent ? 'sent' : (doc.reason ?? 'not sent');
      if (!doc.sent) console.warn('[payment-notice] receipt PDF not sent:', doc.reason);
      // A channel that takes no photos still counts as having the receipt.
      if (!image && doc.sent) image = true;
    }

    // What actually went out is kept on the message, so "did the photo
    // arrive?" can be answered from the record rather than from a log that
    // has already expired.
    const messageId = (row as any)?.id;
    if (messageId !== undefined && messageId !== null && Object.keys(outcome).length) {
      await serviceClient
        .from('conversation_messages')
        .update({ extracted: { ...extracted, receipt_delivery: outcome } })
        .eq('id', messageId).eq('tenant_id', input.tenantId);
    }
    return { notified: true, channel: conv.channel_type, text, image };
  } catch (e) {
    const reason = e instanceof ProviderError ? e.userMessage : 'The message could not be delivered.';
    console.error('[payment-notice] delivery failed:', e instanceof Error ? e.message : e);
    await markFailed(input.tenantId, (row as any)?.id, extracted, reason);
    return { notified: false, reason, text };
  }
}

async function activeChannel(tenantId: string, channelType: string): Promise<string | null> {
  const { data } = await serviceClient
    .from('channels').select('id')
    .eq('tenant_id', tenantId).eq('channel_type', channelType).eq('status', 'active')
    .order('created_at', { ascending: false }).limit(1);
  return Array.isArray(data) && data[0] ? data[0].id : null;
}

/** So the Inbox does not show an undelivered confirmation as sent. */
async function markFailed(tenantId: string, messageId: unknown, extracted: Record<string, unknown>, reason: string) {
  if (messageId === undefined || messageId === null) return;
  await serviceClient
    .from('conversation_messages')
    .update({ extracted: { ...extracted, delivery: { status: 'failed', error: reason, at: new Date().toISOString() } } })
    .eq('id', messageId)
    .eq('tenant_id', tenantId);
}
