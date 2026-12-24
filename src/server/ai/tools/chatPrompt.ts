/**
 * Asking for payment inside the conversation.
 *
 * A WhatsApp chat is identified by the customer's own number, so the M-Pesa
 * prompt can go to it at once. No other channel gives a number, so there the
 * agent asks for one.
 */
import { darajaOf, msisdn, promptPayment } from '../../services/daraja.js';
import { dueOn, type CollectKind } from '../../services/collect.js';
import { customerScope, isCustomerTurn, type AgentContext, type CustomerScope } from './types.js';

export function chatNumber(scope: Pick<CustomerScope, 'channelType' | 'customerId'>): string | null {
  return scope.channelType === 'whatsapp' && scope.customerId ? msisdn(scope.customerId) : null;
}

export const SENT_NOTE =
  'An M-Pesa prompt is on their phone. Tell them to enter their PIN. It is NOT paid until confirmed, so never say the money has arrived.';

/**
 * What to tell the agent about paying for a record it just made, or null where
 * the business has no M-Pesa connected. With `send`, a WhatsApp customer is
 * prompted straight away.
 */
export async function chatPayment(
  ctx: AgentContext, kind: CollectKind, recordId: string, send: boolean,
): Promise<string | null> {
  if (!isCustomerTurn(ctx)) return null;
  // Best effort: a failed prompt must never undo the order or booking.
  try {
    if (!await darajaOf(ctx.tenantId)) return null;
    const due = await dueOn(kind, recordId);
    if (!due || due.paid || due.currency !== 'KES') return null;

    const what = kind === 'booking' ? `booking_id "${recordId}"` : 'this order';
    const number = chatNumber(await customerScope(ctx));
    if (!number) {
      return `Ask which M-Pesa number to prompt, then call request_mpesa_payment for ${what}.`;
    }
    if (!send) {
      return `Offer to send an M-Pesa prompt to this WhatsApp number. If they agree, call request_mpesa_payment for ${what}.`;
    }
    const result = await promptPayment(kind, recordId, number);
    return 'error' in result
      ? `The M-Pesa prompt was not sent: ${result.error} Ask whether another number should be used.`
      : SENT_NOTE;
  } catch (e) {
    console.warn('[mpesa] chat prompt:', e instanceof Error ? e.message : e);
    return null;
  }
}
