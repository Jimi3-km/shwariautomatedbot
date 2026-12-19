/**
 * A business collecting from its customers, set up inside Shwari.
 *
 * The business gives only where it wants to be paid; we register that with
 * Paystack as a sub-account, and Paystack pays it out directly. A payment
 * counts only after Paystack, asked directly, says it succeeded for the amount
 * and currency we asked for.
 */
import crypto from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { serviceClient } from '../supabase.js';
import { paystack, paystackConfigured } from './paystack.js';
import { publicApiUrl } from '../config/publicUrl.js';
import { OFFICIAL_APP_URL } from './authEmail.js';
import { settleInvoiceForPayment } from './invoices.js';
import { notifyPaymentVerified } from './paymentNotice.js';
import { notify } from './notify.js';

/** Our Paystack account is in Kenya, so sub-accounts are paid out in shillings. */
export const COLLECT_CURRENCIES = ['KES'];
export type CollectKind = 'order' | 'invoice' | 'booking';

const base = () => (publicApiUrl() || OFFICIAL_APP_URL).replace(/\/+$/, '');
export const payLink = (kind: CollectKind, recordId: string) => `${base()}/api/public/pay/${kind}/${recordId}`;

export interface PayoutAccount { subaccount_code: string; bank_name: string; last4: string; business_name: string }

export async function accountOf(tenantId: string, db: SupabaseClient = serviceClient): Promise<PayoutAccount | null> {
  if (!paystackConfigured()) return null;
  const { data } = await db.from('payout_accounts')
    .select('subaccount_code, bank_name, last4, business_name').eq('tenant_id', tenantId).maybeSingle();
  return (data as PayoutAccount) ?? null;
}

/** Where Paystack can pay a Kenyan business. Paybills need more than we can send, so they are left out. */
export async function payoutBanks(): Promise<Array<{ code: string; name: string }>> {
  const list: any[] = await paystack('/bank?currency=KES&perPage=100');
  return (list ?? [])
    .filter((b) => b?.code && b.code !== 'MPPAYBILL' && b.active !== false)
    .map((b) => ({ code: String(b.code), name: String(b.name) }))
    .sort((a, b) => Number(b.code.startsWith('MP')) - Number(a.code.startsWith('MP')) || a.name.localeCompare(b.name));
}

export async function connectAccount(input: {
  tenantId: string; userId: string; businessName: string; bankCode: string; accountNumber: string;
}, db: SupabaseClient = serviceClient): Promise<void> {
  const number = input.accountNumber.replace(/[\s-]/g, '');
  const name = input.businessName.trim().slice(0, 100);
  if (!name) throw new Error('Enter the business name.');
  if (!/^\d{5,20}$/.test(number)) throw new Error('Enter the number using digits only.');
  const bank = (await payoutBanks()).find((b) => b.code === input.bankCode);
  if (!bank) throw new Error('Choose where you want to be paid.');

  const sub = await paystack('/subaccount', {
    business_name: name,
    bank_code: bank.code,
    account_number: number,
    percentage_charge: 0,
    metadata: { tenant_id: input.tenantId },
  });
  const { error } = await db.from('payout_accounts').upsert({
    tenant_id: input.tenantId, subaccount_code: sub.subaccount_code, business_name: name,
    bank_code: bank.code, bank_name: bank.name, last4: number.slice(-4), connected_by: input.userId,
  });
  if (error) throw new Error('Could not save your payout details.');
  await notify({
    tenantId: input.tenantId, kind: 'needs_human', title: 'Payout details changed',
    body: `Online payments now go to ${bank.name} ending ${number.slice(-4)}. If you did not do this, turn it off on the Payments page.`,
    link: '/payments', refId: sub.subaccount_code,
  }).catch(() => null);
}

interface Due { tenantId: string; amount: number; currency: string; email: string | null; paid: boolean }

/** What is owed on a record. The amount is always read here, never sent in. */
export async function dueOn(kind: CollectKind, recordId: string, db: SupabaseClient = serviceClient): Promise<Due | null> {
  if (!/^[0-9a-f-]{36}$/i.test(recordId) && !/^\d{1,18}$/.test(recordId)) return null;
  const table = kind === 'order' ? 'orders' : kind === 'invoice' ? 'invoices' : 'appointments';
  const { data: r } = await db.from(table).select('*').eq('id', recordId).maybeSingle();
  if (!r) return null;
  const { data: tenant } = await db.from('tenants').select('currency').eq('id', r.tenant_id).maybeSingle();
  let amount = Number(r.total ?? 0);
  if (kind === 'booking') {
    const { data: service } = await db.from('services').select('price_amount')
      .eq('tenant_id', r.tenant_id).eq(r.service_id ? 'id' : 'name', r.service_id ?? r.service_name).maybeSingle();
    amount = Number(service?.price_amount ?? 0);
  }
  if (!(amount > 0) || r.status === 'cancelled' || r.status === 'void') return null;
  const { data: earlier } = await db.from('collections').select('reference')
    .eq('tenant_id', r.tenant_id).eq('kind', kind).eq('record_id', String(recordId)).eq('status', 'paid').limit(1);
  return {
    tenantId: r.tenant_id,
    amount,
    currency: String(r.currency || tenant?.currency || 'KES').trim().toUpperCase(),
    email: r.customer_email ?? null,
    paid: r.payment_status === 'paid' || r.status === 'paid' || Boolean(earlier?.length),
  };
}

export async function openCheckout(
  kind: CollectKind, recordId: string, db: SupabaseClient = serviceClient,
): Promise<{ url: string } | { error: string }> {
  const due = await dueOn(kind, recordId, db);
  if (!due) return { error: 'There is nothing to pay here.' };
  if (due.paid) return { error: 'This has already been paid. Thank you.' };
  const account = await accountOf(due.tenantId, db);
  if (!account || !COLLECT_CURRENCIES.includes(due.currency)) {
    return { error: 'This business does not take online payments for this. Please ask them how to pay.' };
  }
  const reference = `col-${crypto.randomUUID()}`;
  const { error } = await db.from('collections').insert({
    reference, tenant_id: due.tenantId, kind, record_id: String(recordId), amount: due.amount, currency: due.currency,
  });
  if (error) return { error: 'Could not start the payment. Please try again.' };
  const data = await paystack('/transaction/initialize', {
    reference,
    subaccount: account.subaccount_code,
    bearer: 'subaccount', // the business pays Paystack's fee out of its own share
    // Paystack requires an address; a customer in a chat may not have given one.
    email: due.email || `${reference}@ai.tryavora.space`,
    amount: Math.round(due.amount * 100),
    currency: due.currency,
    callback_url: `${base()}/api/public/pay/return`,
  });
  return { url: data.authorization_url };
}

export async function settleCollection(reference: string, tenantId?: string): Promise<'paid' | 'pending' | 'review' | 'unknown'> {
  let query = serviceClient.from('collections').select('*').eq('reference', reference);
  if (tenantId) query = query.eq('tenant_id', tenantId);
  const { data: c } = await query.maybeSingle();
  if (!c) return 'unknown';
  if (c.status !== 'pending') return c.status;
  if (!reference.startsWith('col-')) return 'pending'; // M-Pesa prompts are settled by Daraja
  const tx = await paystack(`/transaction/verify/${encodeURIComponent(reference)}`);
  if (tx?.status !== 'success') return 'pending';
  if (tx.amount !== Math.round(Number(c.amount) * 100) || tx.currency !== String(c.currency).trim()) {
    await serviceClient.from('collections').update({ status: 'review' }).eq('reference', reference);
    await notify({
      tenantId: c.tenant_id, kind: 'needs_human', title: 'A payment needs checking',
      body: `Paystack shows a different amount than asked for ${reference}. Ask Shwari support before you hand anything over.`,
      link: '/payments', refId: reference,
    });
    return 'review';
  }
  await recordPaid(c, { code: reference, method: 'paystack' });
  return 'paid';
}

/** Website orders and bookings keep the contact as one line of text. */
export function contactIn(text: unknown): { email: string | null; phone: string | null } {
  const line = String(text ?? '');
  return {
    email: line.match(/[^\s@()·]+@[^\s@()·]+\.[^\s@()·]+/)?.[0] ?? null,
    phone: line.match(/\+?\d[\d ]{7,}\d/)?.[0] ?? null,
  };
}

/** Who paid, so the receipt has somewhere to go. */
async function payerOf(c: any): Promise<{ customer_id: string | null; customer_email: string | null; customer_phone: string | null }> {
  const table = c.kind === 'order' ? 'orders' : c.kind === 'booking' ? 'appointments' : 'invoices';
  const { data: r } = await serviceClient.from(table).select('*')
    .eq('tenant_id', c.tenant_id).eq('id', c.record_id).maybeSingle();
  const found = contactIn(r?.customer_id);
  return {
    customer_id: r?.customer_name || r?.customer_id || null,
    customer_email: r?.customer_email || found.email,
    customer_phone: r?.customer_phone || found.phone || c.phone || null,
  };
}

/** Write down a payment the provider has confirmed, once. */
export async function recordPaid(c: any, how: { code: string; method: string }): Promise<void> {
  const reference: string = c.reference;
  const order = c.kind === 'order'
    ? (await serviceClient.from('orders').select('id, lead_id').eq('id', c.record_id).maybeSingle()).data
    : null;
  const payer = await payerOf(c).catch(() => ({}));
  const { data: payment, error } = await serviceClient.from('payments').insert({
    ...payer,
    tenant_id: c.tenant_id,
    order_id: order?.id ?? null,
    lead_id: order?.lead_id ?? null,
    invoice_id: c.kind === 'invoice' ? c.record_id : null,
    transaction_code: how.code,
    provider_reference: reference,
    amount: c.amount,
    currency: c.currency,
    payment_method: how.method,
    verification_status: 'verified',
  }).select('id').single();
  // 23505: the webhook and the return arrived together; the other one has it.
  if (error && error.code !== '23505') throw new Error(error.message);
  await serviceClient.from('collections').update({ status: 'paid', paid_at: new Date().toISOString() }).eq('reference', reference);
  if (!payment) return;

  if (order) {
    await serviceClient.from('orders')
      .update({ payment_status: 'paid', status: 'confirmed', updated_at: new Date().toISOString() })
      .eq('id', order.id).eq('tenant_id', c.tenant_id);
  }
  if (c.kind === 'invoice') await settleInvoiceForPayment(c.tenant_id, payment.id).catch(() => null);
  await notifyPaymentVerified({ tenantId: c.tenant_id, paymentId: String(payment.id) }).catch(() => null);
}

/** Ask again about recent checkouts, in case a notice never arrived. */
export async function sweepCollections(): Promise<number> {
  const since = new Date(Date.now() - 48 * 3_600_000).toISOString();
  const { data } = await serviceClient.from('collections').select('reference')
    .eq('status', 'pending').like('reference', 'col-%').gte('created_at', since).order('created_at', { ascending: false }).limit(20);
  let paid = 0;
  for (const c of data ?? []) {
    if ((await settleCollection(c.reference).catch(() => 'pending')) === 'paid') paid++;
  }
  return paid;
}
