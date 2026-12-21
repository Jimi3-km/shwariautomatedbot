/**
 * The fee for a booking or order Shwari took, drawn from prepaid credit.
 *
 * A result is noted when an agent or the booking website creates it, and only
 * for a business that has accepted the pricing. It is charged once it stands:
 * a booking a day after its start time, an order two days after it was placed.
 * Records typed in by staff are never noted.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { serviceClient } from '../supabase.js';
import { FREE_BETA } from '../../shared/publicPages.js';
import { FREE_UNDER, MONTHLY_CAP, freeForBetaAccount, rateFor, type Money } from '../../shared/pricing.js';
import { billingCurrency } from './paystack.js';

export type ResultKind = 'booking' | 'order';
const HOUR = 3_600_000;

/** Best effort: a fee must never undo the booking it is for. */
export async function noteResult(input: {
  tenantId: string; kind: ResultKind; recordId: string; source: 'agent' | 'website';
}, db: SupabaseClient = serviceClient): Promise<void> {
  try {
    const { data: account } = await db.from('billing_accounts')
      .select('tenant_id').eq('tenant_id', input.tenantId).maybeSingle();
    if (!account) return;
    const { error } = await db.from('billing_results').insert({
      tenant_id: input.tenantId, kind: input.kind, record_id: String(input.recordId), source: input.source,
    });
    if (error && error.code !== '23505') console.warn('[billing] result not noted:', error.message);
  } catch (e) {
    console.warn('[billing] result not noted:', e instanceof Error ? e.message : e);
  }
}

export interface Judged { status: 'pending' | 'charged' | 'free' | 'void'; reason?: string; fee?: number }

/** What one result is worth, given its record and what is already charged. */
export function judge(input: {
  kind: ResultKind; record: any; currency: Money; category: string | null;
  chargedThisMonth: number; repeat: boolean; now: Date;
}): Judged {
  const { kind, record, currency, now } = input;
  if (!record) return { status: 'void', reason: 'Record removed' };

  const due = kind === 'booking'
    ? new Date(record.starts_at).getTime() + 24 * HOUR
    : new Date(record.created_at).getTime() + 48 * HOUR;
  if (record.status === 'cancelled') {
    // Cancelling after the deadline does not take the fee back.
    const deadline = kind === 'booking' ? new Date(record.starts_at).getTime() : due;
    const when = record.updated_at ? new Date(record.updated_at).getTime() : 0;
    if (when <= deadline) return { status: 'void', reason: 'Cancelled' };
  }
  if (now.getTime() < due) return { status: 'pending' };

  if (kind === 'order' && record.total !== null && record.total !== undefined && Number(record.total) < FREE_UNDER[currency]) {
    return { status: 'free', reason: 'Small order' };
  }
  if (input.repeat) return { status: 'free', reason: 'Repeat from the same customer' };

  const rate = rateFor(input.category);
  const fee = Math.min(rate.fee[currency], Math.max(0, MONTHLY_CAP[currency] - input.chargedThisMonth));
  if (fee <= 0) return { status: 'free', reason: rate.fee[currency] ? 'Monthly cap reached' : 'No fee for this kind of business' };
  return { status: 'charged', fee };
}

const describe = (kind: ResultKind, record: any) => ({
  customer: String(record?.customer_id || record?.customer_name || '').trim().toLowerCase(),
  item: kind === 'booking'
    ? String(record?.service_name || '').toLowerCase()
    : (Array.isArray(record?.items) ? record.items : []).map((i: any) => String(i?.name || '').toLowerCase()).sort().join('|'),
  day: String((kind === 'booking' ? record?.starts_at : record?.created_at) || '').slice(0, 10),
});

/** Charge everything that is due. Safe to run as often as anything likes. */
export async function chargeDueResults(db: SupabaseClient = serviceClient, now = new Date()): Promise<number> {
  // Settled as free, so they still count in analysis and are never charged later.
  if (FREE_BETA) {
    const { error } = await db.from('billing_results')
      .update({ status: 'free', reason: 'Free test preview', settled_at: now.toISOString() })
      .eq('status', 'pending');
    if (error) throw new Error(error.message);
    return 0;
  }

  const { data: pending, error } = await db.from('billing_results')
    .select('id, tenant_id, kind, record_id, created_at').eq('status', 'pending')
    .order('created_at', { ascending: true }).limit(500);
  if (error) throw new Error(error.message);

  let charged = 0;
  for (const row of pending ?? []) {
    const table = row.kind === 'booking' ? 'appointments' : 'orders';
    const { data: record, error: readError } = await db.from(table)
      .select('*').eq('tenant_id', row.tenant_id).eq('id', row.record_id).maybeSingle();
    if (readError) continue; // try again next time; a failed read is not a removed record
    const { data: tenant } = await db.from('tenants')
      .select('currency, business_category, created_at').eq('id', row.tenant_id).maybeSingle();
    if (!tenant) continue;
    if (freeForBetaAccount(tenant.created_at, row.created_at)) {
      await db.from('billing_results')
        .update({ status: 'free', reason: 'Beta free period', settled_at: now.toISOString() }).eq('id', row.id);
      continue;
    }
    const currency = billingCurrency(tenant.currency) as Money;
    const what = record ? describe(row.kind, record) : { customer: '', item: '', day: '' };

    const month = `${now.toISOString().slice(0, 7)}-01T00:00:00Z`;
    const weekAgo = new Date(now.getTime() - 7 * 24 * HOUR).toISOString();
    const [spent, recent] = await Promise.all([
      db.from('billing_ledger').select('amount').eq('tenant_id', row.tenant_id).eq('kind', 'result').gte('created_at', month),
      db.from('billing_results').select('item, day').eq('tenant_id', row.tenant_id).eq('status', 'charged')
        .eq('customer', what.customer).gte('created_at', weekAgo),
    ]);
    if (spent.error || recent.error) continue;

    const verdict = judge({
      kind: row.kind, record, currency, category: tenant.business_category, now,
      chargedThisMonth: (spent.data ?? []).reduce((sum: number, e: any) => sum - Number(e.amount), 0),
      repeat: Boolean(what.customer) && (recent.data ?? []).some((r: any) => r.item === what.item || r.day === what.day),
    });
    if (verdict.status === 'pending') continue;

    if (verdict.status === 'charged') {
      const { error: ledgerError } = await db.from('billing_ledger').insert({
        tenant_id: row.tenant_id, kind: 'result', amount: -verdict.fee!, currency,
        reference: `result:${row.kind}:${row.record_id}`,
        note: `${row.kind === 'booking' ? 'Booking' : 'Order'}: ${record.service_name || record.order_ref || ''}`.trim(),
      });
      if (ledgerError && ledgerError.code !== '23505') continue;
      charged++;
    }
    await db.from('billing_results').update({
      status: verdict.status, reason: verdict.reason ?? null, fee: verdict.fee ?? null,
      customer: what.customer, item: what.item, day: what.day || null, settled_at: now.toISOString(),
    }).eq('id', row.id);
  }
  return charged;
}
