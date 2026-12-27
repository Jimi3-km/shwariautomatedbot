import { runInBackground } from './background.js';
import { deliverAlert } from './alerts.js';
import { serviceClient } from '../supabase.js';

/**
 * Things the team should hear about without going looking.
 *
 * A notification is a row the dashboard's bell reads. It is written where the
 * event happens - an agent recording an order, a customer claiming a payment,
 * a person verifying one, a conversation handed to a human - and never throws:
 * failing to announce something must not undo the thing itself.
 */

export type NotificationKind =
  | 'new_order' | 'payment_claim' | 'payment_verified' | 'needs_human'
  // Marketing (migration 0024 widens the check constraint to allow these).
  | 'posts_to_approve' | 'post_published' | 'post_failed'
  // Invoices (migration 0031).
  | 'invoice_paid' | 'invoice_overdue'
  // Bookings (migration 0042).
  | 'new_booking'
  // Migration 0045.
  | 'new_lead' | 'library_low' | 'channel_down' | 'agent_failed' | 'delivery_failed';

/** A booking, however it was made, reads the same in the bell and on the phone. */
export async function notifyBooking(input: {
  tenantId: string; bookingId: string; customer: string; service: string; startsAt: string;
  meetLink?: string | null;
}): Promise<boolean> {
  const format: Intl.DateTimeFormatOptions = {
    weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
    timeZone: 'Africa/Nairobi',
  };
  let when: string;
  try {
    // The business's own clock. A failed read or an unknown zone falls back.
    const { data } = await serviceClient.from('tenants').select('timezone').eq('id', input.tenantId).maybeSingle();
    when = new Date(input.startsAt).toLocaleString('en-GB', { ...format, timeZone: data?.timezone || format.timeZone });
  } catch {
    when = new Date(input.startsAt).toLocaleString('en-GB', format);
  }
  return notify({
    tenantId: input.tenantId,
    kind: 'new_booking',
    title: `New booking: ${input.service}`,
    body: `${input.customer || 'A customer'} booked ${input.service} for ${when}.${input.meetLink ? ` Google Meet: ${input.meetLink}` : ''}`,
    link: '/appointments',
    refId: input.bookingId,
  });
}

export interface NotifyInput {
  tenantId: string;
  kind: NotificationKind;
  title: string;
  body?: string;
  /** A dashboard path, e.g. /orders or /inbox/<conversation id>. */
  link?: string | null;
  /** The row it is about. The same kind + ref is only ever announced once. */
  refId?: string | null;
  /** The owners were already emailed about this, so it is not emailed twice. */
  ownersEmailed?: boolean;
}

/** Set once the table is known to be missing (migration 0021 not applied). */
let available = true;

function missing(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  return error.code === 'PGRST205' || error.code === '42P01' ||
    (/notifications|receipts/.test(error.message ?? '') && /not exist|not find|schema cache/i.test(error.message ?? ''));
}

export async function notify(input: NotifyInput): Promise<boolean> {
  if (!available) return false;
  try {
    const { error } = await serviceClient.from('notifications').insert({
      tenant_id: input.tenantId,
      kind: input.kind,
      title: input.title.replace(/\s+/g, ' ').trim().slice(0, 200) || 'Update',
      body: (input.body ?? '').replace(/[ \t]+/g, ' ').trim().slice(0, 600),
      link: input.link ?? null,
      ref_id: input.refId ?? null,
    });
    if (!error) {
      send(input);
      return true;
    }
    if (error.code === '23505') return false; // already announced
    if (missing(error)) { available = false; return false; }
    // 23514: the kind is newer than the table's check constraint (migration
    // 0024 not applied). The event still happened; it is just not announced.
    if (error.code === '23514') return false;
    console.warn('[notify] could not record a notification:', error.message);
    // The bell missing it is no reason for the phone to miss it as well.
    send(input);
    return false;
  } catch (e) {
    console.warn('[notify] failed:', e instanceof Error ? e.message : e);
    send(input);
    return false;
  }
}

/**
 * The same news by every other method. Sent after the response, so a slow
 * WhatsApp call never holds up the thing being announced.
 */
function send(input: NotifyInput): void {
  void runInBackground('alerts', () => deliverAlert(
    input.tenantId, input.kind,
    { title: input.title, body: input.body, link: input.link },
    { ownersEmailed: input.ownersEmailed }
  ));
}

export interface ReceiptLogInput {
  tenantId: string;
  paymentId?: string | null;
  orderId?: string | null;
  leadId?: number | null;
  orderRef?: string | null;
  amount?: number | string | null;
  currency?: string | null;
  textBody?: string;
  htmlBody?: string | null;
  sentInChat?: boolean;
  sentByEmail?: boolean;
  recipientEmail?: string | null;
  issuedBy?: string | null;
}

let receiptsAvailable = true;

/** Keep a copy of a receipt exactly as it was issued. */
export async function logReceipt(input: ReceiptLogInput): Promise<boolean> {
  if (!receiptsAvailable) return false;
  try {
    const amount = Number(input.amount);
    const { error } = await serviceClient.from('receipts').insert({
      tenant_id: input.tenantId,
      payment_id: input.paymentId ?? null,
      order_id: input.orderId ?? null,
      lead_id: input.leadId ?? null,
      order_ref: input.orderRef ?? null,
      amount: input.amount === null || input.amount === undefined || !Number.isFinite(amount) ? null : amount,
      currency: input.currency ?? null,
      text_body: (input.textBody ?? '').slice(0, 8000),
      html_body: input.htmlBody ? input.htmlBody.slice(0, 200_000) : null,
      sent_in_chat: Boolean(input.sentInChat),
      sent_by_email: Boolean(input.sentByEmail),
      recipient_email: input.recipientEmail ?? null,
      issued_by: input.issuedBy ?? null,
    });
    if (!error) return true;
    if (missing(error)) { receiptsAvailable = false; return false; }
    console.warn('[receipts] could not log a receipt:', error.message);
    return false;
  } catch (e) {
    console.warn('[receipts] failed:', e instanceof Error ? e.message : e);
    return false;
  }
}
