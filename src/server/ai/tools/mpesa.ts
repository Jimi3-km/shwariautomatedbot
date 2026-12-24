import { serviceClient } from '../../supabase.js';
import { darajaOf, promptPayment } from '../../services/daraja.js';
import { chatNumber, SENT_NOTE } from './chatPrompt.js';
import { ToolInputError, str, isCustomerTurn, customerScope, ownedBy, type Tool } from './types.js';
import { findOrderByRef } from './operations.js';

/** The amount is the record's own: the model chooses neither it nor the payee. */
export const requestMpesaPayment: Tool = {
  name: 'request_mpesa_payment',
  description:
    'Send an M-Pesa payment prompt (STK push) to the customer\'s phone for an order or a booking. Use it when the customer wants to pay, or a prompt needs sending again or to another number. Give order_ref or booking_id. Leave phone out to use their WhatsApp number. A sent prompt is NOT a payment: never say the money has arrived.',
  parameters: {
    type: 'object',
    properties: {
      order_ref: { type: 'string', description: 'The reference of the order being paid.' },
      booking_id: { type: 'string', description: 'The id of the booking being paid.' },
      phone: { type: 'string', description: 'The Safaricom number to prompt, if not their WhatsApp number.' },
    },
    additionalProperties: false,
  },
  mutates: true,

  async run(args, ctx) {
    const ref = str(args, 'order_ref', { max: 40 }).toUpperCase();
    const bookingId = str(args, 'booking_id', { max: 40 });
    if (!ref && !bookingId) throw new ToolInputError('Give order_ref or booking_id.');

    const mine = isCustomerTurn(ctx) ? await customerScope(ctx) : null;
    let kind: 'order' | 'booking' = 'order';
    let recordId: string;
    if (ref) {
      if (mine && (mine.leadId === null || mine.leadId === undefined)) throw new ToolInputError(`There is no order ${ref}.`);
      const order = await findOrderByRef(ctx.tenantId, ref, mine?.leadId);
      if (!order || (mine && !ownedBy(order, mine))) throw new ToolInputError(`There is no order ${ref}.`);
      recordId = String(order.id);
    } else {
      const { data: booking } = await serviceClient.from('appointments')
        .select('id, lead_id, customer_id').eq('tenant_id', ctx.tenantId).eq('id', bookingId).maybeSingle();
      if (!booking || (mine && !ownedBy(booking, mine))) throw new ToolInputError('There is no such booking.');
      kind = 'booking';
      recordId = String(booking.id);
    }

    const phone = str(args, 'phone', { max: 20 }) || (mine ? chatNumber(mine) : null);
    if (!phone) return { sent: false, reason: 'Ask which M-Pesa number to prompt.' };

    const result = await promptPayment(kind, recordId, phone);
    if ('error' in result) return { sent: false, reason: result.error };
    return { sent: true, note: SENT_NOTE };
  },
};

/** Offered only where the business has connected M-Pesa. */
export const canPrompt = async (tenantId: string) => Boolean(await darajaOf(tenantId).catch(() => null));
