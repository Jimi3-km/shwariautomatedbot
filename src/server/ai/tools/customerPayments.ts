import { serviceClient } from '../../supabase.js';
import { toLocalIso } from '../time.js';

/**
 * The payments on record for one customer.
 *
 * A payment belongs to them when it carries their record. One with no customer
 * record on it yet - claimed before they had one, or taken at a checkout - is
 * theirs when it came from this conversation or this channel identity. A row
 * carrying anyone else's record is never returned.
 */
export async function customerPayments(
  tenantId: string,
  who: { leadId: number | null; customerId: string | null; conversationId: string | null },
  timezone: string
): Promise<CustomerPayment[]> {
  const base = () => serviceClient
    .from('payments')
    .select('id, transaction_code, amount, currency, payment_method, verification_status, verified_at, created_at, lead_id, customer_id, conversation_id, order_id, invoice_id')
    .eq('tenant_id', tenantId)
    .order('created_at', { ascending: false })
    .limit(20);

  const queries: any[] = [];
  if (who.leadId !== null) queries.push(base().eq('lead_id', who.leadId));
  if (who.conversationId) queries.push(base().is('lead_id', null).eq('conversation_id', who.conversationId));
  if (who.customerId) queries.push(base().is('lead_id', null).eq('customer_id', who.customerId));

  const theirs = (p: any) => (p.lead_id !== null && p.lead_id !== undefined
    ? who.leadId !== null && Number(p.lead_id) === Number(who.leadId)
    : (who.conversationId !== null && p.conversation_id === who.conversationId)
      || (who.customerId !== null && p.customer_id === who.customerId));

  const found = new Map<string, any>();
  for (const { data, error } of await Promise.all(queries)) {
    if (error) throw new Error(error.message);
    for (const p of data ?? []) if (theirs(p)) found.set(p.id, p);
  }
  const rows = [...found.values()]
    .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))
    .slice(0, 10);

  // What each one was for, so two payments can be told apart.
  const refs = async (table: 'orders' | 'invoices', column: string, ids: unknown[]) => {
    const wanted = ids.filter(Boolean) as string[];
    if (!wanted.length) return new Map<string, string>();
    const { data } = await serviceClient.from(table).select(`id, ${column}`)
      .eq('tenant_id', tenantId).in('id', wanted);
    return new Map(((data ?? []) as any[]).map((r) => [r.id as string, r[column] as string]));
  };
  const [orders, invoices] = await Promise.all([
    refs('orders', 'order_ref', rows.map((p) => p.order_id)),
    refs('invoices', 'invoice_no', rows.map((p) => p.invoice_id)),
  ]);

  return rows.map((p) => ({
    payment: p.id,
    reference: p.transaction_code ?? null,
    amount: p.amount === null || p.amount === undefined ? null : Number(p.amount),
    currency: p.currency ? String(p.currency).trim() : null,
    method: p.payment_method ?? null,
    date: toLocalIso(new Date(p.verified_at ?? p.created_at), timezone).slice(0, 10),
    for: orders.get(p.order_id) ?? invoices.get(p.invoice_id) ?? null,
    status: p.verification_status === 'verified' ? 'verified'
      : p.verification_status === 'rejected' ? 'not accepted'
        : 'logged, awaiting a colleague\'s check',
  }));
}

export interface CustomerPayment {
  payment: string;
  reference: string | null;
  amount: number | null;
  currency: string | null;
  method: string | null;
  date: string;
  for: string | null;
  status: string;
}
