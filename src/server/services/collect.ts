/**
 * A business collecting from its customers through its own Paystack account.
 *
 * The money goes straight to the business; Shwari never holds it. A payment
 * counts only after that account, asked directly, says it succeeded for the
 * amount and currency we asked for.
 */
import crypto from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { serviceClient } from '../supabase.js';
import { encryptToken, decryptToken } from './meta/tokens.js';
import { publicApiUrl } from '../config/publicUrl.js';
import { OFFICIAL_APP_URL } from './authEmail.js';
import { settleInvoiceForPayment } from './invoices.js';
import { notifyPaymentVerified } from './paymentNotice.js';
import { notify } from './notify.js';

const API = 'https://api.paystack.co';
export const COLLECT_CURRENCIES = ['KES', 'USD', 'NGN', 'GHS', 'ZAR'];
export type CollectKind = 'order' | 'invoice' | 'booking';

const base = () => (publicApiUrl() || OFFICIAL_APP_URL).replace(/\/+$/, '');
export const payLink = (kind: CollectKind, recordId: string) => `${base()}/api/public/pay/${kind}/${recordId}`;
export const webhookUrl = (tenantId: string) => `${base()}/api/webhooks/paystack/client/${tenantId}`;

async function call(key: string, path: string, body?: unknown): Promise<any> {
  const res = await fetch(`${API}${path}`, {
    method: body ? 'POST' : 'GET',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(15_000),
  });
  const json: any = await res.json().catch(() => null);
  if (!res.ok || !json?.status) throw new Error(json?.message || `Paystack answered ${res.status}`);
  return json.data;
}

export async function accountOf(tenantId: string, db: SupabaseClient = serviceClient) {
  const { data } = await db.from('payment_accounts')
    .select('secret_cipher, last4, live').eq('tenant_id', tenantId).maybeSingle();
  return data as { secret_cipher: string; last4: string; live: boolean } | null;
}

export async function connectAccount(tenantId: string, userId: string, secretKey: string): Promise<void> {
  if (!/^sk_(live|test)_[A-Za-z0-9]{10,}$/.test(secretKey)) {
    throw new Error('Paste the secret key from Paystack. It starts with sk_live_ or sk_test_.');
  }
  await call(secretKey, '/balance'); // Paystack refuses a wrong key
  const { error } = await serviceClient.from('payment_accounts').upsert({
    tenant_id: tenantId, secret_cipher: encryptToken(secretKey), last4: secretKey.slice(-4),
    live: secretKey.startsWith('sk_live_'), connected_by: userId,
  });
  if (error) throw new Error('Could not save the connection.');
}

export async function validClientSignature(tenantId: string, raw: Buffer, signature: string | undefined): Promise<boolean> {
  const account = await accountOf(tenantId);
  if (!account || !signature) return false;
  const expected = Buffer.from(crypto.createHmac('sha512', decryptToken(account.secret_cipher)).update(raw).digest('hex'));
  const given = Buffer.from(signature);
  return given.length === expected.length && crypto.timingSafeEqual(given, expected);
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

export async function openCheckout(kind: CollectKind, recordId: string): Promise<{ url: string } | { error: string }> {
  const due = await dueOn(kind, recordId);
  if (!due) return { error: 'There is nothing to pay here.' };
  if (due.paid) return { error: 'This has already been paid. Thank you.' };
  const account = await accountOf(due.tenantId);
  if (!account || !COLLECT_CURRENCIES.includes(due.currency)) {
    return { error: 'This business does not take online payments for this. Please ask them how to pay.' };
  }
  const reference = `col-${crypto.randomUUID()}`;
  const { error } = await serviceClient.from('collections').insert({
    reference, tenant_id: due.tenantId, kind, record_id: String(recordId), amount: due.amount, currency: due.currency,
  });
  if (error) return { error: 'Could not start the payment. Please try again.' };
  const data = await call(decryptToken(account.secret_cipher), '/transaction/initialize', {
    reference,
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
  const account = await accountOf(c.tenant_id);
  if (!account) return 'pending';

  const tx = await call(decryptToken(account.secret_cipher), `/transaction/verify/${encodeURIComponent(reference)}`);
  if (tx?.status !== 'success') return 'pending';
  if (tx.amount !== Math.round(Number(c.amount) * 100) || tx.currency !== String(c.currency).trim()) {
    await serviceClient.from('collections').update({ status: 'review' }).eq('reference', reference);
    await notify({
      tenantId: c.tenant_id, kind: 'needs_human', title: 'A payment needs checking',
      body: `Paystack shows a different amount for ${reference}. Check it in your Paystack account.`,
      link: '/payments', refId: reference,
    });
    return 'review';
  }

  const order = c.kind === 'order'
    ? (await serviceClient.from('orders').select('id, lead_id').eq('id', c.record_id).maybeSingle()).data
    : null;
  const { data: payment, error } = await serviceClient.from('payments').insert({
    tenant_id: c.tenant_id,
    order_id: order?.id ?? null,
    lead_id: order?.lead_id ?? null,
    invoice_id: c.kind === 'invoice' ? c.record_id : null,
    transaction_code: reference,
    provider_reference: reference,
    amount: c.amount,
    currency: c.currency,
    payment_method: 'paystack',
    verification_status: 'verified',
  }).select('id').single();
  // 23505: the webhook and the return arrived together; the other one has it.
  if (error && error.code !== '23505') throw new Error(error.message);
  await serviceClient.from('collections').update({ status: 'paid', paid_at: new Date().toISOString() }).eq('reference', reference);
  if (!payment) return 'paid';

  if (order) {
    await serviceClient.from('orders')
      .update({ payment_status: 'paid', status: 'confirmed', updated_at: new Date().toISOString() })
      .eq('id', order.id).eq('tenant_id', c.tenant_id);
  }
  if (c.kind === 'invoice') await settleInvoiceForPayment(c.tenant_id, payment.id).catch(() => null);
  await notifyPaymentVerified({ tenantId: c.tenant_id, paymentId: String(payment.id) }).catch(() => null);
  return 'paid';
}

/** Ask again about recent checkouts, in case a notice never arrived. */
export async function sweepCollections(): Promise<number> {
  const since = new Date(Date.now() - 48 * 3_600_000).toISOString();
  const { data } = await serviceClient.from('collections').select('reference')
    .eq('status', 'pending').gte('created_at', since).order('created_at', { ascending: false }).limit(20);
  let paid = 0;
  for (const c of data ?? []) {
    if ((await settleCollection(c.reference).catch(() => 'pending')) === 'paid') paid++;
  }
  return paid;
}
