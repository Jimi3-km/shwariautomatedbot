import { createInvoice, findInvoiceForClaim, invoiceSettingsOf, loadBusiness as loadInvoiceBusiness, sendInvoice } from '../../services/invoices.js';
import { noteResult } from '../../services/resultBilling.js';
import { payLink } from '../../services/collect.js';
import { takesOnline } from '../../services/takesOnline.js';
import { chatPayment } from './chatPrompt.js';
import { notify, notifyBooking } from '../../services/notify.js';
import { findInCatalogue } from './bulk.js';
import { serviceClient } from '../../supabase.js';
import {
  ToolInputError, str, num, oneOf, likeLiteral, isCustomerTurn, customerScope, ownedBy,
  type Tool, type AgentContext,
} from './types.js';
import { parseInTimezone, wallClock, toLocalIso, safeTimezone } from '../time.js';
import { sendAppointmentConfirmation, sendOrderReceipt } from '../../services/brevo.js';
import { syncAppointment, ownerBusy, type SyncResult } from '../../services/google/sync.js';

/**
 * Tools that do work rather than describe it: appointments, orders, tickets,
 * follow-ups and escalation.
 *
 * Two rules shape everything here.
 *
 * An agent never acts on a customer it cannot see. Where a tool takes a
 * customer, it takes the channel identity the conversation already carries —
 * never a free-text name the model chose — and every query is scoped to the
 * tenant from the context.
 *
 * An agent never sends an outbound message directly. It writes a follow_ups
 * row, which a person can read, edit or cancel before it goes. That is the
 * difference between an employee who tells you what they are going to do and
 * one who has already emailed your customers.
 */

// ---------------------------------------------------------------------------
// Shared helpers
// ---------------------------------------------------------------------------

/**
 * The customer this turn is about.
 *
 * On a customer-facing channel that is whoever is talking, taken from the
 * conversation rather than from an argument. The manager, who talks to the
 * owner, has to name one — so it names a lead, which is an id we can verify,
 * not a name we would have to guess at.
 */
async function resolveCustomer(args: Record<string, unknown>, ctx: AgentContext) {
  // A customer-facing turn acts for the person in the conversation and nobody
  // else. Whatever lead_id the model sent is not consulted at all.
  if (isCustomerTurn(ctx)) return customerScope(ctx);

  const leadId = num(args, 'lead_id');

  if (leadId !== null) {
    const { data } = await serviceClient
      .from('leads')
      .select('id, customer_id, customer_name, channel_type')
      .eq('tenant_id', ctx.tenantId)
      .eq('id', leadId)
      .maybeSingle();
    if (!data) throw new ToolInputError(`There is no customer with id ${leadId}. Search first.`);
    return {
      leadId: data.id,
      customerId: data.customer_id,
      customerName: data.customer_name,
      channelType: data.channel_type,
    };
  }

  if (!ctx.conversationId) {
    throw new ToolInputError('Say which customer this is for by passing lead_id.');
  }

  const { data } = await serviceClient
    .from('conversations')
    .select('id, lead_id, customer_id, customer_name, channel_type')
    .eq('tenant_id', ctx.tenantId)
    .eq('id', ctx.conversationId)
    .maybeSingle();
  if (!data) throw new ToolInputError('This conversation is no longer available.');

  return {
    leadId: data.lead_id,
    customerId: data.customer_id,
    customerName: data.customer_name,
    channelType: data.channel_type,
  };
}

/**
 * An ISO timestamp the model can be trusted to have meant.
 *
 * A time written without an offset is read as wall-clock time in the
 * business's timezone, which is what the customer meant by "10 tomorrow".
 */
function when(
  args: Record<string, unknown>,
  key: string,
  ctx: AgentContext,
  opts: { required?: boolean } = {}
): string | null {
  const raw = str(args, key, { required: opts.required, max: 40 });
  if (!raw) return null;

  const parsed = parseInTimezone(raw, ctx.timezone);
  if (!parsed) {
    throw new ToolInputError(`${key} must be a date and time, e.g. 2026-09-04T14:30.`);
  }
  // A booking a decade out is a parsing accident, not a booking.
  const years = Math.abs(parsed.getTime() - Date.now()) / (365 * 24 * 3600_000);
  if (years > 2) throw new ToolInputError(`${key} is too far from today to be right. Check the date.`);
  return parsed.toISOString();
}

// ---------------------------------------------------------------------------
// Appointments
// ---------------------------------------------------------------------------

export const listAppointments: Tool = {
  name: 'list_appointments',
  description:
    'List upcoming appointments. Use this before booking, to check what is already in the diary, and to answer "what does my day look like".',
  parameters: {
    type: 'object',
    properties: {
      from: { type: 'string', description: 'ISO date-time. Defaults to now.' },
      to: { type: 'string', description: 'ISO date-time. Defaults to 14 days out.' },
      lead_id: { type: 'number', description: 'Only this customer\'s appointments.' },
    },
    additionalProperties: false,
  },
  mutates: false,

  async run(args, ctx) {
    const from = when(args, 'from', ctx) ?? new Date().toISOString();
    const to = when(args, 'to', ctx) ?? new Date(Date.now() + 14 * 86_400_000).toISOString();
    const leadId = num(args, 'lead_id');

    // A customer may know when the diary is busy, and everything about their
    // own bookings. They may not read anyone else's name, service or notes.
    if (isCustomerTurn(ctx)) {
      const scope = await customerScope(ctx);
      const { data, error } = await serviceClient
        .from('appointments')
        .select('id, lead_id, customer_id, service_name, starts_at, duration_minutes, status')
        .eq('tenant_id', ctx.tenantId)
        .gte('starts_at', from)
        .lte('starts_at', to)
        .neq('status', 'cancelled')
        .order('starts_at')
        .limit(200);
      if (error) throw new Error(error.message);

      const rows = data ?? [];
      const outside = await ownerBusy(ctx.tenantId, from, to);
      return {
        busy: [
          ...rows.map((a) => ({
            starts_at: toLocalIso(new Date(a.starts_at), ctx.timezone),
            duration_minutes: a.duration_minutes ?? 30,
          })),
          // The owner's own calendar: times only, never what they are doing.
          ...(outside ?? []).map((b) => ({
            starts_at: toLocalIso(new Date(b.start), ctx.timezone),
            duration_minutes: Math.round((Date.parse(b.end) - Date.parse(b.start)) / 60_000),
          })),
        ],
        this_customers_appointments: rows
          .filter((a) => ownedBy(a, scope))
          .map((a) => ({
            id: a.id, service_name: a.service_name,
            starts_at: toLocalIso(new Date(a.starts_at), ctx.timezone),
            duration_minutes: a.duration_minutes, status: a.status,
          })),
        window: { from, to },
        note: 'Times are local to the business. "busy" slots are taken; anything else inside opening hours is free.',
      };
    }

    let q = serviceClient
      .from('appointments')
      .select('id, customer_name, service_name, starts_at, duration_minutes, status, notes')
      .eq('tenant_id', ctx.tenantId)
      .gte('starts_at', from)
      .lte('starts_at', to)
      .neq('status', 'cancelled')
      .order('starts_at')
      .limit(50);

    if (leadId !== null) q = q.eq('lead_id', leadId);

    const { data, error } = await q;
    if (error) throw new Error(error.message);
    const outside = await ownerBusy(ctx.tenantId, from, to);
    return {
      appointments: data ?? [],
      ...(outside ? {
        owner_calendar_busy: outside.map((b) => ({
          from: toLocalIso(new Date(b.start), ctx.timezone),
          to: toLocalIso(new Date(b.end), ctx.timezone),
        })),
      } : {}),
      window: { from, to },
    };
  },
};

export const bookAppointment: Tool = {
  name: 'book_appointment',
  description:
    'Book an appointment. Check list_appointments first so you do not double-book, and check the service: anything marked as needing a consultation should be booked as a consultation, not as the treatment itself.',
  parameters: {
    type: 'object',
    properties: {
      service_name: { type: 'string', description: 'The service being booked.' },
      starts_at: { type: 'string', description: 'ISO date-time, e.g. 2026-09-04T14:30:00Z.' },
      duration_minutes: { type: 'number' },
      lead_id: { type: 'number', description: 'Required when you are not in the customer\'s own conversation.' },
      notes: { type: 'string' },
    },
    required: ['service_name', 'starts_at'],
    additionalProperties: false,
  },
  mutates: true,

  async run(args, ctx) {
    const serviceName = str(args, 'service_name', { required: true, max: 120 });
    const startsAt = when(args, 'starts_at', ctx, { required: true })!;
    const duration = num(args, 'duration_minutes');
    const customer = await resolveCustomer(args, ctx);

    const customerNameArg = str(args, 'customer_name', { max: 120 });
    const finalCustomerName = customerNameArg || customer.customerName;

    // Backfill customer name on lead if available and lead is known
    if (customer.leadId && customerNameArg && !customer.customerName) {
      await serviceClient
        .from('leads')
        .update({ customer_name: customerNameArg })
        .eq('id', customer.leadId)
        .eq('tenant_id', ctx.tenantId);
    }

    // Match the service so the appointment carries a real reference where one
    // exists, and so the duration defaults to what the service actually takes.
    const { data: service } = await serviceClient
      .from('services')
      .select('id, name, duration_minutes, booking_mode, active, price_amount')
      .eq('tenant_id', ctx.tenantId)
      .ilike('name', likeLiteral(serviceName))
      .limit(1)
      .maybeSingle();

    if (service && !service.active) {
      throw new ToolInputError(`"${service.name}" is not being offered at the moment.`);
    }

    const minutes = duration !== null
      ? Math.round(duration)
      : service?.duration_minutes ?? 30;
    if (minutes <= 0 || minutes > 8 * 60) {
      throw new ToolInputError('duration_minutes must be between 1 and 480.');
    }

    const hours = await outsideOpeningHours(ctx, startsAt, minutes);
    if (hours && isCustomerTurn(ctx)) {
      return { booked: false, outside_opening_hours: true, note: hours };
    }

    // Clash detection is a read-then-write and so is racy under concurrency;
    // it exists to stop the common mistake, not to be a booking lock. Two
    // simultaneous bookings are visible in the diary and correctable there.
    const endsAt = new Date(new Date(startsAt).getTime() + minutes * 60_000).toISOString();
    const { data: clashes } = await serviceClient
      .from('appointments')
      .select('id, customer_name, service_name, starts_at, duration_minutes')
      .eq('tenant_id', ctx.tenantId)
      .eq('status', 'scheduled')
      .gte('starts_at', new Date(new Date(startsAt).getTime() - 8 * 3600_000).toISOString())
      .lte('starts_at', endsAt);

    const overlapping = (clashes ?? []).filter((a) => {
      const aStart = new Date(a.starts_at).getTime();
      const aEnd = aStart + (a.duration_minutes ?? 30) * 60_000;
      return aStart < new Date(endsAt).getTime() && aEnd > new Date(startsAt).getTime();
    });

    if (overlapping.length) {
      return {
        booked: false,
        // A customer is told the slot is taken, never by whom.
        clashes_with: overlapping.map((a) =>
          isCustomerTurn(ctx)
            ? { at: toLocalIso(new Date(a.starts_at), ctx.timezone) }
            : { who: a.customer_name, what: a.service_name, at: a.starts_at }
        ),
        note: 'Offer the customer a different time rather than booking over this.',
      };
    }

    // A customer cannot book over the owner's own plans. Staff can, knowingly.
    const busy = await busyInCalendar(ctx, startsAt, endsAt);
    if (busy && isCustomerTurn(ctx)) {
      return { booked: false, clashes_with: busy, note: 'The business is busy then. Offer the customer a different time.' };
    }

    const { data, error } = await serviceClient
      .from('appointments')
      .insert({
        tenant_id: ctx.tenantId,
        lead_id: customer.leadId,
        customer_id: customer.customerId,
        customer_name: finalCustomerName,
        channel_type: customer.channelType,
        service_id: service?.id ?? null,
        service_name: service?.name ?? serviceName,
        starts_at: startsAt,
        duration_minutes: minutes,
        notes: str(args, 'notes', { max: 1000 }) || null,
        booked_by_agent: ctx.agentRole,
      })
      .select('id, service_name, starts_at, duration_minutes, customer_name')
      .single();

    if (error) throw new Error(error.message);

    // The owner's own diary entries are not results Shwari won.
    if (!['shwari', 'manager', 'marketing'].includes(String(ctx.agentRole))) {
      await noteResult({ tenantId: ctx.tenantId, kind: 'booking', recordId: data.id, source: 'agent' });
      await notifyBooking({
        tenantId: ctx.tenantId, bookingId: data.id, customer: finalCustomerName ?? '',
        service: data.service_name, startsAt: data.starts_at,
      });
    }

    // A business that bills on booking gets the invoice raised and sent now.
    // Never allowed to undo the booking: a failure here is logged and left.
    let invoiced: string | null = null;
    try {
      const price = service?.price_amount === null || service?.price_amount === undefined ? null : Number(service.price_amount);
      if (price !== null && price > 0) {
        const business = await loadInvoiceBusiness(ctx.tenantId);
        if (invoiceSettingsOf(business).auto_on_booking) {
          const inv = await createInvoice(ctx.tenantId, {
            leadId: customer.leadId ?? null,
            conversationId: ctx.conversationId ?? null,
            appointmentId: data.id,
            customerName: finalCustomerName,
            items: [{ name: service?.name ?? serviceName, qty: 1, price }],
          });
          const delivery = await sendInvoice(ctx.tenantId, inv.id);
          if (delivery.sent) invoiced = inv.invoice_no;
        }
      }
    } catch (e) {
      console.warn('[booking] could not raise the invoice:', e instanceof Error ? e.message : e);
    }

    // Into the owner's Google Calendar. For an online service this also makes
    // the Meet link and sends it, which then serves as the confirmation email.
    const calendar = await syncAppointment(ctx.tenantId, data.id);

    // Look up customer email if available to send confirmation
    let customerEmail = str(args, 'customer_email', { max: 200 });
    if (!customerEmail && customer.leadId) {
      const { data: leadRow } = await serviceClient
        .from('leads')
        .select('email')
        .eq('id', customer.leadId)
        .eq('tenant_id', ctx.tenantId)
        .maybeSingle();
      if (leadRow?.email) customerEmail = leadRow.email;
    }

    if (customerEmail && !calendar.emailed) {
      const { data: tenantRow } = await serviceClient
        .from('tenants')
        .select('business_name, name')
        .eq('id', ctx.tenantId)
        .maybeSingle();

      // Awaited: on a serverless function an email left running in the
      // background can be cut off when the reply goes out.
      await sendAppointmentConfirmation({
        customerEmail,
        customerName: finalCustomerName,
        serviceName: service?.name ?? serviceName,
        startsAt,
        durationMinutes: minutes,
        businessName: tenantRow?.business_name || tenantRow?.name || 'Shwari Services',
        tenantId: ctx.tenantId,
        notes: str(args, 'notes', { max: 1000 }) || undefined,
      }).catch((e) => console.error('[brevo] booking email error:', e));
    }

    const payment = await chatPayment(ctx, 'booking', String(data.id), false);

    return {
      booked: true,
      appointment: data,
      ...(payment ? { payment } : {}),
      ...(invoiced ? { invoice_sent: invoiced, invoice_note: `Invoice ${invoiced} has just been sent to the customer in this chat as a PDF. Tell them so; do not restate the amount unless asked.` } : {}),
      local_time: toLocalIso(new Date(startsAt), ctx.timezone),
      ...meetingFacts(calendar),
      ...(hours || busy ? { warning: hours ?? 'The owner\'s Google Calendar shows something else at this time. Tell them.' } : {}),
    };
  },
};

/** The owner's Google Calendar, when connected: busy stretches over a slot, or null. */
async function busyInCalendar(ctx: AgentContext, from: string, to: string) {
  const overlaps = await ownerBusy(ctx.tenantId, from, to);
  return overlaps?.length
    ? overlaps.map((b) => ({ at: toLocalIso(new Date(b.start), ctx.timezone) }))
    : null;
}

/** What the agent may say about the meeting: only what really happened. */
function meetingFacts(calendar: SyncResult) {
  if (!calendar.meetLink) return {};
  const how = [calendar.chatted && 'in this chat', calendar.emailed && 'by email'].filter(Boolean).join(' and ');
  return {
    meet_link: calendar.meetLink,
    meet_note: how ? `The Google Meet link has been sent ${how}.` : 'Give them this Google Meet link exactly as written.',
  };
}

const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/**
 * A sentence explaining why a slot falls outside opening hours, or null when it
 * is fine or the hours for that day are simply not recorded.
 */
async function outsideOpeningHours(ctx: AgentContext, startsAt: string, minutes: number): Promise<string | null> {
  const zone = safeTimezone(ctx.timezone);
  const start = wallClock(new Date(startsAt), zone);

  const { data: rows } = await serviceClient
    .from('business_hours')
    .select('day_of_week, closed, opens, closes')
    .eq('tenant_id', ctx.tenantId)
    .eq('day_of_week', start.weekday);

  const row = Array.isArray(rows) ? rows.find((r) => r.day_of_week === start.weekday) : null;
  if (!row) return null;
  if (row.closed) return `The business is closed on ${DAY_NAMES[start.weekday]}s. Offer another day.`;

  const toMinutes = (t: unknown): number | null => {
    const m = /^(\d{1,2}):(\d{2})/.exec(String(t ?? ''));
    return m ? Number(m[1]) * 60 + Number(m[2]) : null;
  };
  const opens = toMinutes(row.opens);
  const closes = toMinutes(row.closes);
  if (opens === null || closes === null) return null;

  const begin = start.hour * 60 + start.minute;
  if (begin < opens || begin + minutes > closes) {
    return `That is outside opening hours on ${DAY_NAMES[start.weekday]} (${row.opens}-${row.closes}). Offer a time inside them.`;
  }
  return null;
}

/**
 * Customers may only change their own bookings. Does nothing when the turn is
 * staff-side; throws the same "no longer exists" a missing row would, so a
 * customer cannot probe for other people's appointment ids.
 */
async function assertOwnAppointment(ctx: AgentContext, id: string): Promise<void> {
  if (!isCustomerTurn(ctx)) return;
  const scope = await customerScope(ctx);
  const { data } = await serviceClient
    .from('appointments')
    .select('id, lead_id, customer_id')
    .eq('tenant_id', ctx.tenantId)
    .eq('id', id)
    .maybeSingle();
  if (!ownedBy(data, scope)) throw new ToolInputError('That appointment no longer exists.');
}

export const rescheduleAppointment: Tool = {
  name: 'reschedule_appointment',
  description: 'Move an existing appointment to a new time. Find it with list_appointments first.',
  parameters: {
    type: 'object',
    properties: {
      appointment_id: { type: 'string' },
      starts_at: { type: 'string', description: 'The new ISO date-time.' },
    },
    required: ['appointment_id', 'starts_at'],
    additionalProperties: false,
  },
  mutates: true,

  async run(args, ctx) {
    const id = str(args, 'appointment_id', { required: true, max: 64 });
    const startsAt = when(args, 'starts_at', ctx, { required: true })!;
    await assertOwnAppointment(ctx, id);

    const { data: current } = await serviceClient.from('appointments')
      .select('duration_minutes').eq('tenant_id', ctx.tenantId).eq('id', id).maybeSingle();
    const endsAt = new Date(Date.parse(startsAt) + (current?.duration_minutes ?? 30) * 60_000).toISOString();
    // Shwari's own events sit in their own calendar, so this never sees the
    // appointment being moved.
    const busy = await busyInCalendar(ctx, startsAt, endsAt);
    if (busy && isCustomerTurn(ctx)) {
      return { rescheduled: false, clashes_with: busy, note: 'The business is busy then. Offer the customer a different time.' };
    }

    const { data, error } = await serviceClient
      .from('appointments')
      .update({ starts_at: startsAt, status: 'scheduled', updated_at: new Date().toISOString() })
      .eq('tenant_id', ctx.tenantId)
      .eq('id', id)
      .select('id, service_name, starts_at, customer_name')
      .maybeSingle();

    if (error) throw new Error(error.message);
    if (!data) throw new ToolInputError('That appointment no longer exists.');
    const calendar = await syncAppointment(ctx.tenantId, id);
    return {
      rescheduled: data,
      ...meetingFacts(calendar),
      ...(busy ? { warning: 'The owner\'s Google Calendar shows something else at this time. Tell them.' } : {}),
    };
  },
};

export const cancelAppointment: Tool = {
  name: 'cancel_appointment',
  description:
    'Cancel an appointment. It stays in the diary as cancelled rather than disappearing, so the slot and the history are both visible.',
  parameters: {
    type: 'object',
    properties: {
      appointment_id: { type: 'string' },
      reason: { type: 'string' },
    },
    required: ['appointment_id'],
    additionalProperties: false,
  },
  mutates: true,

  async run(args, ctx) {
    const id = str(args, 'appointment_id', { required: true, max: 64 });
    const reason = str(args, 'reason', { max: 500 });
    await assertOwnAppointment(ctx, id);

    const { data, error } = await serviceClient
      .from('appointments')
      .update({
        status: 'cancelled',
        notes: reason || null,
        updated_at: new Date().toISOString(),
      })
      .eq('tenant_id', ctx.tenantId)
      .eq('id', id)
      .select('id, service_name, starts_at, customer_name')
      .maybeSingle();

    if (error) throw new Error(error.message);
    if (!data) throw new ToolInputError('That appointment no longer exists.');
    await syncAppointment(ctx.tenantId, id);
    return { cancelled: data };
  },
};

// ---------------------------------------------------------------------------
// Orders
// ---------------------------------------------------------------------------

/**
 * Find an order by the reference someone typed.
 *
 * Models and customers both mangle references: an "ORD-" stuck on the front
 * of a reference that already has the business's own prefix, lower case, a
 * stray space. A payment was left unlinked from its order for exactly that
 * reason. The exact reference is tried first, then the same thing with a
 * leading ORD- removed, then a match on the unique tail.
 */
/** A reference as typed, and without an ORD- someone put on the front. */
export function refSpellings(raw: string): string[] {
  const ref = raw.trim().toUpperCase().replace(/\s+/g, '');
  const stripped = ref.replace(/^(?:ORD(?:ER)?[-#: ]*)+/, '');
  return Array.from(new Set([ref, stripped].filter(Boolean)));
}

/**
 * `leadId`, when given, pins every lookup to that customer's orders: on a
 * customer turn a reference must never find someone else's order.
 */
export async function findOrderByRef(tenantId: string, raw: string, leadId?: number | null): Promise<any | null> {
  const ref = raw.trim().toUpperCase().replace(/\s+/g, '');
  if (!ref) return null;
  const select = 'id, order_ref, lead_id, customer_id, total, status, payment_status';
  const pinned = leadId !== undefined && leadId !== null;
  const exact = async (value: string) => {
    let q = serviceClient.from('orders').select(select).eq('tenant_id', tenantId).eq('order_ref', value);
    if (pinned) q = q.eq('lead_id', leadId);
    const { data } = await q.maybeSingle();
    return data ?? null;
  };

  const direct = await exact(ref);
  if (direct) return direct;

  const stripped = ref.replace(/^(?:ORD(?:ER)?[-#: ]*)+/, '');
  if (stripped && stripped !== ref) {
    const second = await exact(stripped);
    if (second) return second;
  }

  const tail = (stripped || ref).split('-').pop() ?? '';
  if (tail.length >= 6) {
    let q = serviceClient
      .from('orders').select(select).eq('tenant_id', tenantId)
      .ilike('order_ref', `%${likeLiteral(tail)}`);
    if (pinned) q = q.eq('lead_id', leadId);
    const { data } = await q.limit(2);
    if (Array.isArray(data) && data.length === 1) return data[0];
  }
  return null;
}

export const recordOrder: Tool = {
  name: 'record_order',
  description:
    'Record an order a customer has agreed to. It is created unpaid and pending — you never mark anything as paid, and you never confirm a payment has been received.',
  parameters: {
    type: 'object',
    properties: {
      items: {
        type: 'array',
        description: 'What the customer is buying.',
        items: {
          type: 'object',
          properties: {
            name: { type: 'string' },
            qty: { type: 'number' },
            price: { type: 'number', description: 'Unit price. Only if you were given one.' },
          },
          required: ['name'],
        },
      },
      total: { type: 'number', description: 'Order total. Omit if it is not settled yet.' },
      delivery_location: { type: 'string' },
      customer_email: { type: 'string', description: 'The customer\'s email address to send receipt.' },
      lead_id: { type: 'number', description: 'Required when you are not in the customer\'s own conversation.' },
    },
    required: ['items'],
    additionalProperties: false,
  },
  mutates: true,

  async run(args, ctx) {
    const rawItems = args.items;
    if (!Array.isArray(rawItems) || !rawItems.length) {
      throw new ToolInputError('items must be a non-empty array.');
    }
    if (rawItems.length > 50) throw new ToolInputError('That is too many lines for one order.');

    const items = rawItems.map((raw) => {
      const item = (raw ?? {}) as Record<string, unknown>;
      const qty = num(item, 'qty');
      const price = num(item, 'price');
      if (price !== null && price < 0) throw new ToolInputError('An item price cannot be negative.');
      return {
        name: str(item, 'name', { required: true, max: 200 }),
        qty: qty === null ? 1 : Math.max(1, Math.round(qty)),
        ...(price === null ? {} : { price }),
      };
    });

    let total = num(args, 'total');
    if (total !== null && total < 0) throw new ToolInputError('total cannot be negative.');

    // An agent sells what is in the catalogue, at the catalogue's price - for
    // a customer and for the owner alike. A name that matches nothing on sale
    // is refused, and a price the model supplied is replaced by the real one.
    const unknown: string[] = [];
    let priced = true;
    let sum = 0;
    for (const item of items as Array<{ name: string; qty: number; price?: number }>) {
      const found = await findInCatalogue(ctx.tenantId, item.name);
      if (!found) { unknown.push(item.name); continue; }
      item.name = found.name;
      if (found.price !== null) item.price = found.price;
      else if (isCustomerTurn(ctx)) delete item.price;
      if (typeof item.price === 'number') sum += item.price * item.qty;
      else priced = false;
    }
    if (unknown.length) {
      throw new ToolInputError(
        `Not on sale: ${unknown.map((n) => `"${n}"`).join(', ')}. Only items in the catalogue can be ordered. ` +
        'Look up the products and services, use the exact name of what the customer wants, or tell them it is not offered.'
      );
    }
    // The total is what the catalogue says, never what the model worked out.
    if (isCustomerTurn(ctx)) total = priced ? sum : null;
    else if (total === null && priced) total = sum;

    const customer = await resolveCustomer(args, ctx);

    const { data: tenant } = await serviceClient
      .from('tenants').select('business_name, order_prefix, currency').eq('id', ctx.tenantId).single();

    // The same order twice is not two orders. A customer who sends their
    // details as a message and a photo gets two turns at once, and each one
    // recorded the order: an unpaid order for the same customer and the same
    // items in the last quarter of an hour is returned instead of repeated.
    if (customer.leadId !== null && customer.leadId !== undefined) {
      const { data: recent } = await serviceClient
        .from('orders')
        .select('id, order_ref, items, total, currency, status, payment_status, created_at')
        .eq('tenant_id', ctx.tenantId)
        .eq('lead_id', customer.leadId)
        .eq('status', 'pending')
        .eq('payment_status', 'unpaid')
        .gte('created_at', new Date(Date.now() - 15 * 60_000).toISOString())
        .order('created_at', { ascending: false })
        .limit(5);
      const signature = (list: any[]) =>
        (Array.isArray(list) ? list : [])
          .map((i) => `${String(i?.name ?? '').trim().toLowerCase()}x${Number(i?.qty) || 1}`)
          .sort().join('|');
      const same = (Array.isArray(recent) ? recent : []).find((o: any) => signature(o.items) === signature(items));
      if (same) {
        return {
          order: { id: same.id, order_ref: same.order_ref, total: same.total, currency: same.currency, status: same.status },
          already_recorded: true,
          note: 'This order was already recorded a moment ago. Use this reference exactly as written; do not record it again.',
        };
      }
    }

    const { data, error } = await serviceClient
      .from('orders')
      .insert({
        tenant_id: ctx.tenantId,
        order_ref: `${tenant?.order_prefix || 'ORD'}-${Date.now().toString(36).toUpperCase()}`,
        lead_id: customer.leadId,
        customer_id: customer.customerId,
        channel_type: customer.channelType,
        items,
        total,
        currency: (tenant?.currency || 'KES').toUpperCase().slice(0, 3),
        delivery_location: str(args, 'delivery_location', { max: 300 }) || null,
        // Both deliberately left at their safe defaults. Payment state changes
        // only through the verification path, which requires a human and is
        // enforced by a database trigger regardless of what is written here.
        status: 'pending',
        payment_status: 'unpaid',
      })
      .select('id, order_ref, total, currency, status')
      .single();

    if (error) throw new Error(error.message);

    if (!['shwari', 'manager', 'marketing'].includes(String(ctx.agentRole))) {
      await noteResult({ tenantId: ctx.tenantId, kind: 'order', recordId: data.id, source: 'agent' });
    }

    await notify({
      tenantId: ctx.tenantId,
      kind: 'new_order',
      title: `New order ${data.order_ref}`,
      body: `${customer.customerName || 'A customer'} ordered ${items.map((i: any) => `${i.qty > 1 ? `${i.qty} x ` : ''}${i.name}`).join(', ')}${data.total !== null && data.total !== undefined ? ` - ${data.currency} ${Number(data.total).toLocaleString('en-US')}` : ''}. Unpaid.`,
      link: '/orders',
      refId: data.id,
    });

    // Look up customer email if available to send receipt
    let orderCustomerEmail = str(args, 'customer_email', { max: 200 });
    if (!orderCustomerEmail && customer.leadId) {
      const { data: leadRow } = await serviceClient
        .from('leads')
        .select('email, customer_name')
        .eq('id', customer.leadId)
        .eq('tenant_id', ctx.tenantId)
        .maybeSingle();
      if (leadRow?.email) orderCustomerEmail = leadRow.email;
    }

    if (orderCustomerEmail) {
      await sendOrderReceipt({
        customerEmail: orderCustomerEmail,
        customerName: customer.customerName || 'Valued Customer',
        orderId: data.order_ref || data.id,
        items: items.map((i) => ({ name: i.name, quantity: i.qty, unitPrice: i.price })),
        totalAmount: total ?? 0,
        currency: (tenant?.currency || 'KES').toUpperCase().slice(0, 3),
        businessName: tenant?.business_name || 'Shwari Commerce',
        tenantId: ctx.tenantId,
      }).catch((e) => console.error('[brevo] order receipt email error:', e));
    }

    // With M-Pesa connected a WhatsApp customer is prompted now, and anyone
    // else is asked for their number.
    const payment = await chatPayment(ctx, 'order', String(data.id), true);
    if (payment) return { order: data, note: `Recorded as unpaid. ${payment}` };

    // A business with its own Paystack account can be paid online at once.
    if (Number(data.total) > 0 && await takesOnline(ctx.tenantId)) {
      return {
        order: data,
        pay_online_url: payLink('order', data.id),
        note: 'Recorded as unpaid. Give the customer the pay_online_url exactly as written. The payment provider confirms that payment; a person verifies any other.',
      };
    }
    return { order: data, note: 'Recorded as unpaid. A person verifies every payment.' };
  },
};

// ---------------------------------------------------------------------------
// Support tickets and escalation
// ---------------------------------------------------------------------------

export const openTicket: Tool = {
  name: 'open_ticket',
  description:
    'Open a support ticket for something that needs tracking or a person. Use it for complaints, faults, and anything you cannot resolve in the conversation.',
  parameters: {
    type: 'object',
    properties: {
      subject: { type: 'string', description: 'One line, as the customer would put it.' },
      body: { type: 'string', description: 'What happened, in enough detail for a colleague to pick up.' },
      priority: { type: 'string', enum: ['low', 'normal', 'high', 'urgent'] },
      lead_id: { type: 'number' },
    },
    required: ['subject'],
    additionalProperties: false,
  },
  mutates: true,

  async run(args, ctx) {
    const subject = str(args, 'subject', { required: true, max: 200 });
    const customer = await resolveCustomer(args, ctx).catch(() => null);

    const { data, error } = await serviceClient
      .from('support_tickets')
      .insert({
        tenant_id: ctx.tenantId,
        lead_id: customer?.leadId ?? null,
        conversation_id: ctx.conversationId,
        customer_id: customer?.customerId ?? null,
        customer_name: customer?.customerName ?? null,
        subject,
        body: str(args, 'body', { max: 4000 }),
        priority: oneOf(args, 'priority', ['low', 'normal', 'high', 'urgent'] as const, 'normal'),
        opened_by_agent: ctx.agentRole,
      })
      .select('id, subject, priority, status')
      .single();

    if (error) throw new Error(error.message);
    if (isCustomerTurn(ctx)) {
      await notify({
        tenantId: ctx.tenantId,
        kind: 'needs_human',
        title: `Support request from ${customer?.customerName || 'a customer'}`,
        body: subject,
        link: '/support',
        refId: data.id,
      });
    }
    return { ticket: data };
  },
};

export const listTickets: Tool = {
  name: 'list_tickets',
  description: 'List support tickets that are still open, most urgent first.',
  parameters: {
    type: 'object',
    properties: {
      status: { type: 'string', enum: ['open', 'in_progress', 'waiting', 'resolved', 'closed'] },
    },
    additionalProperties: false,
  },
  mutates: false,

  async run(args, ctx) {
    const status = str(args, 'status', { lower: true });

    let q = serviceClient
      .from('support_tickets')
      .select('id, subject, customer_name, priority, status, created_at')
      .eq('tenant_id', ctx.tenantId)
      .order('created_at', { ascending: false })
      .limit(30);

    q = status ? q.eq('status', status) : q.in('status', ['open', 'in_progress', 'waiting']);

    // A customer sees the tickets raised in their own conversation only.
    if (isCustomerTurn(ctx)) {
      if (!ctx.conversationId) return { tickets: [] };
      q = q.eq('conversation_id', ctx.conversationId);
    }

    const { data, error } = await q;
    if (error) throw new Error(error.message);
    return { tickets: data ?? [] };
  },
};

export const updateTicket: Tool = {
  name: 'update_ticket',
  description: 'Change a ticket\'s status or record how it was resolved.',
  parameters: {
    type: 'object',
    properties: {
      ticket_id: { type: 'string' },
      status: { type: 'string', enum: ['open', 'in_progress', 'waiting', 'resolved', 'closed'] },
      resolution: { type: 'string' },
    },
    required: ['ticket_id'],
    additionalProperties: false,
  },
  mutates: true,

  async run(args, ctx) {
    const id = str(args, 'ticket_id', { required: true, max: 64 });
    const status = str(args, 'status', { lower: true });
    const resolution = str(args, 'resolution', { max: 2000 });

    const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
    if (status) {
      patch.status = oneOf(args, 'status', ['open', 'in_progress', 'waiting', 'resolved', 'closed'] as const, null);
      if (status === 'resolved' || status === 'closed') patch.resolved_at = new Date().toISOString();
    }
    if (resolution) patch.resolution = resolution;
    if (Object.keys(patch).length === 1) throw new ToolInputError('Nothing to change.');

    let update = serviceClient
      .from('support_tickets')
      .update(patch)
      .eq('tenant_id', ctx.tenantId)
      .eq('id', id);
    // On a customer turn only a ticket from this very conversation can be
    // touched; any other id simply matches nothing.
    if (isCustomerTurn(ctx)) {
      if (!ctx.conversationId) throw new ToolInputError('That ticket no longer exists.');
      update = update.eq('conversation_id', ctx.conversationId);
    }

    const { data, error } = await update
      .select('id, subject, status')
      .maybeSingle();

    if (error) throw new Error(error.message);
    if (!data) throw new ToolInputError('That ticket no longer exists.');
    return { updated: data };
  },
};

export const escalateToHuman: Tool = {
  name: 'escalate_to_human',
  description:
    'Hand this conversation to a person. Use it when the customer is upset, when money or a complaint is involved, when you are not confident, or whenever they ask for a human. Say so in the conversation as well — the customer should never be handed over in silence.',
  parameters: {
    type: 'object',
    properties: {
      reason: { type: 'string', description: 'Why a person is needed, in one line.' },
      priority: { type: 'string', enum: ['normal', 'high', 'urgent'] },
    },
    required: ['reason'],
    additionalProperties: false,
  },
  mutates: true,

  async run(args, ctx) {
    if (!ctx.conversationId) {
      throw new ToolInputError('There is no conversation to hand over here.');
    }
    const reason = str(args, 'reason', { required: true, max: 500 });

    const customer = await resolveCustomer({}, ctx).catch(() => null);

    // Switching the AI off is the actual handover: n8n and this dispatcher both
    // read ai_enabled before answering, so this is what stops the agent
    // replying over the top of a colleague.
    const { data: conversation, error } = await serviceClient
      .from('conversations')
      // conversations has no updated_at column; sending one made every
      // handover fail in production.
      .update({ ai_enabled: false })
      .eq('tenant_id', ctx.tenantId)
      .eq('id', ctx.conversationId)
      .select('id, customer_name')
      .maybeSingle();

    if (error) throw new Error(error.message);
    if (!conversation) throw new ToolInputError('This conversation is no longer available.');

    // A note in the transcript, so whoever picks it up sees why.
    await serviceClient.from('conversation_messages').insert({
      tenant_id: ctx.tenantId,
      conversation_id: ctx.conversationId,
      sender: 'system',
      body: `Handed to a person by the ${ctx.agentRole} agent: ${reason}`,
    });

    // And a ticket, so it is on a list rather than only in a thread.
    const { data: ticket } = await serviceClient
      .from('support_tickets')
      .insert({
        tenant_id: ctx.tenantId,
        lead_id: customer?.leadId ?? null,
        conversation_id: ctx.conversationId,
        customer_id: customer?.customerId ?? null,
        customer_name: conversation.customer_name,
        subject: reason.slice(0, 200),
        body: `Escalated from the ${ctx.agentRole} agent.`,
        priority: oneOf(args, 'priority', ['normal', 'high', 'urgent'] as const, 'high'),
        opened_by_agent: ctx.agentRole,
      })
      .select('id')
      .single();

    await notify({
      tenantId: ctx.tenantId,
      kind: 'needs_human',
      title: `${conversation.customer_name || 'A customer'} needs a person`,
      body: reason,
      link: `/inbox/${ctx.conversationId}`,
      refId: ticket?.id ?? null,
    });

    return {
      handed_over: true,
      ticket_id: ticket?.id ?? null,
      note: 'Tell the customer a colleague will pick this up. Do not keep answering.',
    };
  },
};

// ---------------------------------------------------------------------------
// Follow-ups
// ---------------------------------------------------------------------------

export const scheduleFollowUp: Tool = {
  name: 'schedule_follow_up',
  description:
    'Write a message to be sent to a customer later — for someone who went quiet, or who asked you to check back. It is queued, not sent: the owner can read, change or cancel it first.',
  parameters: {
    type: 'object',
    properties: {
      lead_id: { type: 'number', description: 'Required when you are not in the customer\'s own conversation.' },
      due_at: { type: 'string', description: 'ISO date-time to send it.' },
      message: { type: 'string', description: 'Exactly what should be sent, in the business\'s voice.' },
      reason: { type: 'string', description: 'Why, for the owner\'s benefit.' },
    },
    required: ['due_at', 'message'],
    additionalProperties: false,
  },
  mutates: true,

  async run(args, ctx) {
    const message = str(args, 'message', { required: true, max: 1000 });
    const dueAt = when(args, 'due_at', ctx, { required: true })!;
    if (new Date(dueAt).getTime() < Date.now() - 60_000) {
      throw new ToolInputError('due_at is in the past. Pick a future time.');
    }
    const customer = await resolveCustomer(args, ctx);

    if (!customer.customerId || !customer.channelType) {
      throw new ToolInputError("We have no way to reach that customer, so a follow-up can't be queued.");
    }

    // One pending follow-up per customer. An agent that reasons twice about the
    // same silent lead should not queue two messages to them.
    const { data: existing } = await serviceClient
      .from('follow_ups')
      .select('id, due_at')
      .eq('tenant_id', ctx.tenantId)
      .eq('customer_id', customer.customerId)
      .eq('status', 'pending')
      .maybeSingle();

    if (existing) {
      return {
        queued: false,
        already_queued_for: existing.due_at,
        note: 'One is already waiting for this customer. Cancel it first if you want to change it.',
      };
    }

    const { data, error } = await serviceClient
      .from('follow_ups')
      .insert({
        tenant_id: ctx.tenantId,
        lead_id: customer.leadId,
        conversation_id: ctx.conversationId,
        customer_id: customer.customerId,
        channel_type: customer.channelType,
        due_at: dueAt,
        message,
        reason: str(args, 'reason', { max: 500 }) || null,
        created_by_agent: ctx.agentRole,
      })
      .select('id, due_at, message')
      .single();

    if (error) throw new Error(error.message);
    return { queued: true, follow_up: data };
  },
};

export const listFollowUps: Tool = {
  name: 'list_follow_ups',
  description: 'List follow-ups waiting to be sent.',
  parameters: { type: 'object', properties: {}, additionalProperties: false },
  mutates: false,

  async run(_args, ctx) {
    const { data, error } = await serviceClient
      .from('follow_ups')
      .select('id, due_at, message, reason, channel_type')
      .eq('tenant_id', ctx.tenantId)
      .eq('status', 'pending')
      .order('due_at')
      .limit(30);
    if (error) throw new Error(error.message);
    return { follow_ups: data ?? [] };
  },
};

export const cancelFollowUp: Tool = {
  name: 'cancel_follow_up',
  description: 'Cancel a queued follow-up so it is never sent.',
  parameters: {
    type: 'object',
    properties: { follow_up_id: { type: 'string' } },
    required: ['follow_up_id'],
    additionalProperties: false,
  },
  mutates: true,

  async run(args, ctx) {
    const id = str(args, 'follow_up_id', { required: true, max: 64 });
    const { data, error } = await serviceClient
      .from('follow_ups')
      .update({ status: 'cancelled', updated_at: new Date().toISOString() })
      .eq('tenant_id', ctx.tenantId)
      .eq('id', id)
      .eq('status', 'pending')
      .select('id')
      .maybeSingle();

    if (error) throw new Error(error.message);
    if (!data) throw new ToolInputError('That follow-up is not waiting to be sent.');
    return { cancelled: true };
  },
};

// ---------------------------------------------------------------------------
// Order tracking and payment claims
// ---------------------------------------------------------------------------

const ORDER_STATES = ['pending', 'confirmed', 'delivered', 'cancelled'] as const;

export const listOrders: Tool = {
  name: 'list_orders',
  description:
    'Look up orders — for one customer, or the most recent across the business. Use this to answer "where is my order?".',
  parameters: {
    type: 'object',
    properties: {
      lead_id: { type: 'number', description: "Only this customer's orders." },
      order_ref: { type: 'string', description: 'A specific order reference.' },
    },
    additionalProperties: false,
  },
  mutates: false,

  async run(args, ctx) {
    const ref = str(args, 'order_ref', { max: 40 });
    const leadId = num(args, 'lead_id');

    let q = serviceClient
      .from('orders')
      .select('id, order_ref, items, total, currency, status, payment_status, delivery_location, created_at')
      .eq('tenant_id', ctx.tenantId)
      .order('created_at', { ascending: false })
      .limit(20);

    if (isCustomerTurn(ctx)) {
      // "My orders" means theirs, and an order reference only narrows within
      // theirs - it is never a way to read somebody else's order.
      const scope = await customerScope(ctx);
      if (scope.leadId !== null) q = q.eq('lead_id', scope.leadId);
      else if (scope.customerId) q = q.eq('customer_id', scope.customerId);
      else return { orders: [] };
      // The reference only narrows within their own orders; both spellings are
      // tried in the same pinned query rather than in a lookup of its own.
      if (ref) q = q.in('order_ref', refSpellings(ref));
    } else if (ref) q = q.in('order_ref', refSpellings(ref));
    else if (leadId !== null) q = q.eq('lead_id', leadId);
    else if (ctx.conversationId) {
      // In a customer's own conversation, "my orders" means theirs — never
      // everyone's. Without this a customer could ask an agent to read the
      // whole order book back to them.
      const customer = await resolveCustomer({}, ctx).catch(() => null);
      if (customer?.leadId) q = q.eq('lead_id', customer.leadId);
      else return { orders: [] };
    }

    const { data, error } = await q;
    if (error) throw new Error(error.message);
    return { orders: data ?? [] };
  },
};

export const updateOrderStatus: Tool = {
  name: 'update_order_status',
  description:
    'Move an order along: confirmed, delivered or cancelled, and update where it is going. This is the fulfilment status only — it says nothing about whether the order has been paid for, which only a person can decide.',
  parameters: {
    type: 'object',
    properties: {
      order_ref: { type: 'string' },
      status: { type: 'string', enum: [...ORDER_STATES] },
      delivery_location: { type: 'string', description: 'Where the order is going, if that changed.' },
    },
    required: ['order_ref'],
    additionalProperties: false,
  },
  mutates: true,

  async run(args, ctx) {
    const ref = str(args, 'order_ref', { required: true, max: 40 }).toUpperCase();
    const statusRaw = str(args, 'status', { lower: true });
    const delivery = str(args, 'delivery_location', { max: 300 });

    if (!statusRaw && !delivery) {
      throw new ToolInputError('Give a new status or a delivery location.');
    }

    const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
    // payment_status is deliberately absent. It changes only through the
    // verification route, which requires a real staff user and is enforced by a
    // database trigger independently of this code.
    if (statusRaw) patch.status = oneOf(args, 'status', ORDER_STATES, null);
    if (delivery) patch.delivery_location = delivery;

    let update = serviceClient
      .from('orders')
      .update(patch)
      .eq('tenant_id', ctx.tenantId)
      .eq('order_ref', ref);

    if (isCustomerTurn(ctx)) {
      // A customer may cancel their own order or correct where it is going.
      // Confirming and delivering are the business's call, not theirs.
      if (statusRaw && patch.status !== 'cancelled') {
        throw new ToolInputError('Only the business can confirm or deliver an order. Hand this to a person.');
      }
      const scope = await customerScope(ctx);
      if (scope.leadId !== null) update = update.eq('lead_id', scope.leadId);
      else if (scope.customerId) update = update.eq('customer_id', scope.customerId);
      else throw new ToolInputError(`There is no order ${ref}.`);
    }

    const { data, error } = await update
      .select('order_ref, status, payment_status, delivery_location')
      .maybeSingle();

    if (error) throw new Error(error.message);
    if (!data) throw new ToolInputError(`There is no order ${ref}.`);
    return { updated: data };
  },
};

export const recordPaymentClaim: Tool = {
  name: 'record_payment_claim',
  description:
    'Write down what a customer says about a payment they have made, so a person can check it. This does NOT mean the money arrived — it goes onto a list for your team to verify. Always tell the customer someone will confirm shortly; never tell them the payment is confirmed.',
  parameters: {
    type: 'object',
    properties: {
      amount: { type: 'number', description: 'The amount the customer says they sent.' },
      transaction_code: { type: 'string', description: 'The reference they gave you, exactly as they gave it.' },
      payment_method: { type: 'string', description: 'How they say they paid.' },
      order_ref: { type: 'string', description: 'The order it is for, if there is one.' },
      lead_id: { type: 'number' },
    },
    required: ['transaction_code'],
    additionalProperties: false,
  },
  mutates: true,

  async run(args, ctx) {
    const code = str(args, 'transaction_code', { required: true, max: 80 });
    const amount = num(args, 'amount');
    if (amount !== null && amount < 0) throw new ToolInputError('amount cannot be negative.');

    const customer = await resolveCustomer(args, ctx).catch(() => null);
    const ref = str(args, 'order_ref', { max: 40 }).toUpperCase();

    // Which order is this for? A reference is used when it finds one of the
    // customer's orders. When it finds nothing - a mistyped or embellished
    // reference - the claim is still recorded rather than refused: the money
    // may well have moved, and a claim nobody sees is the worst outcome.
    let orderId: string | null = null;
    let orderRef: string | null = null;
    if (ref) {
      // On a customer turn the search itself is limited to their own orders.
      const order = isCustomerTurn(ctx)
        ? (customer?.leadId != null ? await findOrderByRef(ctx.tenantId, ref, customer.leadId) : null)
        : await findOrderByRef(ctx.tenantId, ref);
      const theirs = order && (!isCustomerTurn(ctx) || (customer && ownedBy(order, customer)));
      if (theirs) { orderId = order.id; orderRef = order.order_ref; }
      else if (!isCustomerTurn(ctx)) throw new ToolInputError(`There is no order ${ref}.`);
    }
    // No usable reference: it is for the order they have just placed. The
    // newest unpaid one, preferring one whose total matches what they sent.
    if (!orderId && customer && customer.leadId !== null && customer.leadId !== undefined) {
      const { data: open } = await serviceClient
        .from('orders').select('id, order_ref, total')
        .eq('tenant_id', ctx.tenantId).eq('lead_id', customer.leadId)
        .eq('payment_status', 'unpaid').neq('status', 'cancelled')
        .order('created_at', { ascending: false }).limit(5);
      const list = Array.isArray(open) ? open : [];
      const match = (amount !== null ? list.find((o: any) => Number(o.total) === amount) : null) ?? list[0];
      if (match) { orderId = match.id; orderRef = match.order_ref; }
    }

    // The same reference twice from the same customer is them repeating
    // themselves, not a second payment.
    const { data: existing } = await serviceClient
      .from('payments')
      .select('id, verification_status, lead_id, customer_id, order_id')
      .eq('tenant_id', ctx.tenantId)
      .eq('transaction_code', code)
      .maybeSingle();

    if (existing) {
      const sameCustomer = customer ? ownedBy(existing, customer) : !isCustomerTurn(ctx);
      if (sameCustomer) {
        // Link it to the order now if it was recorded without one.
        if (!existing.order_id && orderId && existing.verification_status === 'unverified') {
          await serviceClient.from('payments').update({ order_id: orderId })
            .eq('tenant_id', ctx.tenantId).eq('id', existing.id);
        }
        return {
          recorded: false,
          already_known: true,
          note: 'That reference is already on the list for this customer. Tell them it is being checked.',
        };
      }

      // A reference already used for a different customer's payment. It cannot
      // go on the list twice, and the agent must not decide what it means, so
      // it is put in front of a person as a ticket instead.
      await serviceClient.from('support_tickets').insert({
        tenant_id: ctx.tenantId,
        lead_id: customer?.leadId ?? null,
        conversation_id: ctx.conversationId,
        customer_id: customer?.customerId ?? null,
        customer_name: customer?.customerName ?? null,
        subject: `Payment reference ${code} was already used for another customer`,
        body: `A customer sent transaction code ${code}${amount !== null ? ` for ${amount}` : ''}${orderRef ? ` against order ${orderRef}` : ''}, but that code is already recorded for a different customer's payment. Check the statement before releasing anything.`,
        priority: 'high',
        opened_by_agent: ctx.agentRole,
      });
      await notify({
        tenantId: ctx.tenantId,
        kind: 'needs_human',
        title: 'Payment reference used twice',
        body: `${customer?.customerName || 'A customer'} sent ref ${code}, which is already recorded for another payment. Check before releasing anything.`,
        link: ctx.conversationId ? `/inbox/${ctx.conversationId}` : '/support',
        refId: `${code}:${ctx.conversationId ?? ''}`,
      });
      return {
        recorded: false,
        reference_already_used: true,
        note: 'This reference is already recorded against a different payment, so it could NOT be added to the list. A ticket has been opened for a colleague. Do not tell the customer it is noted or being verified: tell them the reference could not be matched to a new payment, ask them to check they sent the right M-Pesa message, and say a colleague will follow up.',
      };
    }

    const { data: tenant } = await serviceClient
      .from('tenants').select('currency').eq('id', ctx.tenantId).single();

    const { data, error } = await serviceClient
      .from('payments')
      .insert({
        tenant_id: ctx.tenantId,
        lead_id: customer?.leadId ?? null,
        order_id: orderId,
        // With no order named, an open invoice for this customer is what they are paying.
        invoice_id: orderId ? null : await findInvoiceForClaim(ctx.tenantId, customer?.leadId, amount).catch(() => null),
        conversation_id: ctx.conversationId,
        customer_id: customer?.customerId ?? null,
        transaction_code: code,
        amount,
        currency: (tenant?.currency || 'KES').toUpperCase().slice(0, 3),
        payment_method: str(args, 'payment_method', { max: 60 }) || null,
        // Both fixed. An agent records a claim; it never records an outcome.
        // verified_by and verified_at stay null, which the database trigger
        // requires for any row that is not verified.
        payment_status: 'claimed',
        verification_status: 'unverified',
      })
      .select('id, transaction_code, amount, currency, verification_status')
      .single();

    if (error) throw new Error(error.message);

    await notify({
      tenantId: ctx.tenantId,
      kind: 'payment_claim',
      title: 'Payment to verify',
      body: `${customer?.customerName || 'A customer'} says they paid${amount !== null ? ` ${data.currency} ${amount.toLocaleString('en-US')}` : ''}${orderRef ? ` for ${orderRef}` : ''} (ref ${code}).`,
      link: '/payments',
      refId: data.id,
    });

    return {
      recorded: true,
      claim: data,
      for_order: orderRef,
      note: orderRef
        ? `On the list for a person to verify, against order ${orderRef}. Do not tell the customer it is confirmed.`
        : 'On the list for a person to verify. No order could be matched to it. Do not tell the customer it is confirmed.',
    };
  },
};
