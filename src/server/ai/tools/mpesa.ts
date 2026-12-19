import { darajaOf, promptPayment } from '../../services/daraja.js';
import { ToolInputError, str, isCustomerTurn, customerScope, ownedBy, type Tool } from './types.js';
import { findOrderByRef } from './operations.js';

/** The amount is the order's own total: the model chooses neither it nor the payee. */
export const requestMpesaPayment: Tool = {
  name: 'request_mpesa_payment',
  description:
    'Send an M-Pesa payment prompt (STK push) to the customer\'s phone for an order. Use it only when the customer has said they want to pay now and has given or confirmed the number. A sent prompt is NOT a payment: never say the money has arrived.',
  parameters: {
    type: 'object',
    properties: {
      order_ref: { type: 'string', description: 'The reference of the order being paid.' },
      phone: { type: 'string', description: 'The Safaricom number to prompt, as the customer gave it.' },
    },
    required: ['order_ref', 'phone'],
    additionalProperties: false,
  },
  mutates: true,

  async run(args, ctx) {
    const ref = str(args, 'order_ref', { required: true, max: 40 }).toUpperCase();
    const phone = str(args, 'phone', { required: true, max: 20 });
    const mine = isCustomerTurn(ctx) ? await customerScope(ctx) : null;
    if (mine && (mine.leadId === null || mine.leadId === undefined)) throw new ToolInputError(`There is no order ${ref}.`);
    const order = await findOrderByRef(ctx.tenantId, ref, mine?.leadId);
    if (!order || (mine && !ownedBy(order, mine))) throw new ToolInputError(`There is no order ${ref}.`);

    const result = await promptPayment('order', String(order.id), phone);
    if ('error' in result) return { sent: false, reason: result.error };
    return { sent: true, note: 'The prompt is on their phone. Ask them to enter their M-Pesa PIN. It is not paid until confirmed.' };
  },
};

/** Offered only where the business has connected M-Pesa. */
export const canPrompt = async (tenantId: string) => Boolean(await darajaOf(tenantId).catch(() => null));
