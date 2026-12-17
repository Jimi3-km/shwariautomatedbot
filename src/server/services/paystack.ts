/**
 * Prepaid credit paid into the platform's own Paystack account.
 *
 * A top-up is credited only after Paystack, asked directly, says it succeeded
 * for the amount and currency we asked for. The webhook and the return from
 * checkout are both just reasons to ask. Crediting is keyed on the reference,
 * so hearing about one payment twice adds it once.
 */
import crypto from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';

const API = 'https://api.paystack.co';

/** Smallest and largest single top-up, per currency Paystack Kenya charges in. */
export const TOPUP_LIMITS: Record<string, { min: number; max: number }> = {
  KES: { min: 500, max: 500_000 },
  USD: { min: 10, max: 5_000 },
};

/** A business that trades in shillings pays in shillings; everyone else in dollars. */
export const billingCurrency = (tenantCurrency: string | null | undefined): string =>
  String(tenantCurrency || 'KES').toUpperCase() === 'KES' ? 'KES' : 'USD';

const secretKey = () => (process.env.PAYSTACK_SECRET_KEY ?? '').trim();
export const paystackConfigured = () => secretKey().length > 0;

export function validSignature(raw: Buffer, signature: string | undefined): boolean {
  if (!paystackConfigured() || !signature) return false;
  const expected = Buffer.from(crypto.createHmac('sha512', secretKey()).update(raw).digest('hex'));
  const given = Buffer.from(signature);
  return given.length === expected.length && crypto.timingSafeEqual(given, expected);
}

export async function paystack(path: string, body?: unknown): Promise<any> {
  const res = await fetch(`${API}${path}`, {
    method: body ? 'POST' : 'GET',
    headers: { Authorization: `Bearer ${secretKey()}`, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(15_000),
  });
  const json: any = await res.json().catch(() => null);
  if (!res.ok || !json?.status) throw new Error(json?.message || `Paystack answered ${res.status}`);
  return json.data;
}

export async function startTopup(db: SupabaseClient, input: {
  tenantId: string; userId: string; email: string; amount: number; currency: string; callbackUrl: string;
}): Promise<{ reference: string; url: string }> {
  const reference = `shw-${crypto.randomUUID()}`;
  // Recorded first: a payment must never arrive for a reference we do not know.
  const { error } = await db.from('billing_topups').insert({
    reference, tenant_id: input.tenantId, amount: input.amount, currency: input.currency, created_by: input.userId,
  });
  if (error) throw new Error(`Could not record the top-up: ${error.message}`);
  const data = await paystack('/transaction/initialize', {
    reference,
    email: input.email,
    amount: Math.round(input.amount * 100),
    currency: input.currency,
    callback_url: input.callbackUrl,
  });
  return { reference, url: data.authorization_url };
}

export type Settlement = 'paid' | 'pending' | 'review' | 'unknown';

/** Ask Paystack about one top-up and credit it if the money is there. */
export async function settleTopup(db: SupabaseClient, reference: string, tenantId?: string): Promise<Settlement> {
  let query = db.from('billing_topups').select('reference, tenant_id, amount, currency, status').eq('reference', reference);
  if (tenantId) query = query.eq('tenant_id', tenantId);
  const { data: topup, error } = await query.maybeSingle();
  if (error) throw new Error(error.message);
  if (!topup) return 'unknown';
  if (topup.status !== 'pending') return topup.status as Settlement;

  const tx = await paystack(`/transaction/verify/${encodeURIComponent(reference)}`);
  if (tx?.status !== 'success') return 'pending';

  if (tx.amount !== Math.round(Number(topup.amount) * 100) || tx.currency !== String(topup.currency).trim()) {
    console.error('[billing] top-up does not match what Paystack received', reference);
    await db.from('billing_topups').update({ status: 'review' }).eq('reference', reference);
    return 'review';
  }

  const { error: creditError } = await db.from('billing_ledger').insert({
    tenant_id: topup.tenant_id, kind: 'topup', amount: topup.amount, currency: topup.currency, reference,
  });
  // 23505: this reference is already credited.
  if (creditError && creditError.code !== '23505') throw new Error(creditError.message);

  await db.from('billing_topups').update({ status: 'paid', paid_at: new Date().toISOString() }).eq('reference', reference);
  return 'paid';
}
