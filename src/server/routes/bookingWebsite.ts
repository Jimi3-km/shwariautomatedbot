import { Router } from 'express';
import crypto from 'node:crypto';
import multer from 'multer';
import { requireAuth, requireAdmin, handler } from '../auth.js';
import { serviceClient } from '../supabase.js';
import { noteResult } from '../services/resultBilling.js';
import { notify, notifyBooking } from '../services/notify.js';
import { sendAppointmentConfirmation } from '../services/brevo.js';
import { dueOn, payLink } from '../services/collect.js';
import { takesOnline } from '../services/takesOnline.js';
import { complete, sanitizeCompletionText } from '../ai/llm.js';
import { rateLimit } from '../channels/webchat/rateLimit.js';
import { RESERVED_SLUGS, publicSiteUrl, pingSearchEngines } from '../seo/hosts.js';
import { parseInTimezone } from '../ai/time.js';
import { syncAppointment, ownerBusy } from '../services/google/sync.js';

const BOOKING_UNITS = ['time_slots', 'days', 'hours', 'sessions', 'flexible'];
const clip = (v: unknown, n: number) => String(v ?? '').trim().slice(0, n);

/** Per-business booking style: how dates, guests and pricing behave on the public page. */
function bookingStyle(src: Record<string, any>) {
  return {
    booking_unit: BOOKING_UNITS.includes(String(src.booking_unit)) ? String(src.booking_unit) : 'time_slots',
    min_units: Math.min(365, Math.max(1, Math.floor(Number(src.min_units)) || 1)),
    ask_guests: Boolean(src.ask_guests),
    guests_label: clip(src.guests_label, 30) || 'Guests',
    max_guests: Math.min(500, Math.max(1, Math.floor(Number(src.max_guests)) || 10)),
    ask_location: Boolean(src.ask_location),
    location_label: clip(src.location_label, 40) || 'Pickup location',
    show_price_estimate: src.show_price_estimate !== false,
    cta_label: clip(src.cta_label, 40),
    address: clip(src.address, 160),
    city: clip(src.city, 60),
    // Off-platform steps the owner has ticked in the search checklist.
    seo_done: (Array.isArray(src.seo_done) ? src.seo_done : []).map((v: unknown) => clip(v, 20)).slice(0, 10),
  };
}

export const publicBookingRouter = Router();
export const bookingWebsiteRouter = Router();

const BUCKET = 'public-assets';
const MAX_BYTES = 25 * 1024 * 1024;
const ALLOWED_MIME = new Set([
  'image/png', 'image/jpeg', 'image/webp', 'image/gif',
  'video/mp4', 'video/webm', 'video/quicktime',
]);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_BYTES },
  fileFilter: (_req, file, cb) => {
    cb(null, ALLOWED_MIME.has(file.mimetype));
  },
});

async function ensureBucket() {
  const { data } = await serviceClient.storage.getBucket(BUCKET);
  if (!data) {
    await serviceClient.storage.createBucket(BUCKET, { public: true }).catch(() => undefined);
  }
}

export async function uploadPublicImage(
  folder: string,
  tenantId: string,
  file: Express.Multer.File
): Promise<string> {
  await ensureBucket();
  const ext = file.mimetype === 'image/png' ? 'png'
    : file.mimetype === 'image/webp' ? 'webp'
    : file.mimetype === 'image/gif' ? 'gif'
    : file.mimetype === 'video/mp4' ? 'mp4'
    : file.mimetype === 'video/webm' ? 'webm'
    : file.mimetype === 'video/quicktime' ? 'mov'
    : 'jpg';
  const path = `${folder}/${tenantId}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
  const { error } = await serviceClient.storage
    .from(BUCKET)
    .upload(path, file.buffer, { contentType: file.mimetype, upsert: true });
  if (error) throw new Error(error.message);
  const { data } = serviceClient.storage.from(BUCKET).getPublicUrl(path);
  return data.publicUrl;
}

function sanitizeSlug(raw: string): string {
  return raw
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
}

/** Already in the diary, or in the owner's Google Calendar. */
async function slotTaken(tenantId: string, start: Date, minutes: number): Promise<boolean> {
  const end = new Date(start.getTime() + minutes * 60_000);
  const { data } = await serviceClient.from('appointments')
    .select('starts_at, duration_minutes')
    .eq('tenant_id', tenantId)
    .eq('status', 'scheduled')
    .gte('starts_at', new Date(start.getTime() - 8 * 3600_000).toISOString())
    .lte('starts_at', end.toISOString());
  const inDiary = (data ?? []).some((a) => {
    const from = new Date(a.starts_at).getTime();
    return from < end.getTime() && from + (a.duration_minutes ?? 30) * 60_000 > start.getTime();
  });
  if (inDiary) return true;
  return Boolean((await ownerBusy(tenantId, start.toISOString(), end.toISOString()))?.length);
}

// ---------------------------------------------------------------------------
// Public endpoints (no auth required)
// ---------------------------------------------------------------------------

publicBookingRouter.get(
  '/public/booking/:slug',
  handler(async (req, res) => {
    const slug = sanitizeSlug(req.params.slug || '');
    if (!slug) return res.status(404).json({ error: 'Booking page not found.' });

    const { data: tenant, error } = await serviceClient
      .from('tenants')
      .select('id, business_name, booking_slug, booking_site')
      .ilike('booking_slug', slug)
      .maybeSingle();

    if (error || !tenant) {
      return res.status(404).json({ error: 'Booking page not found.' });
    }

    const site = (tenant.booking_site && typeof tenant.booking_site === 'object')
      ? tenant.booking_site
      : {};

    const [{ data: services }, { data: products }, { data: webchat }] = await Promise.all([
      serviceClient
        .from('services')
        .select('*')
        .eq('tenant_id', tenant.id)
        .eq('active', true)
        .order('name', { ascending: true }),
      serviceClient
        .from('products')
        .select('id, name, description, price, currency, image_url, video_url, gallery, in_stock')
        .eq('tenant_id', tenant.id)
        .eq('in_stock', true)
        .order('name', { ascending: true }),
      serviceClient
        .from('channels')
        .select('channel_account_id')
        .eq('tenant_id', tenant.id)
        .eq('channel_type', 'webchat')
        .eq('status', 'active')
        .maybeSingle(),
    ]);

    let siteKey = webchat?.channel_account_id ?? null;
    if (!siteKey) {
      siteKey = `wc_${crypto.randomBytes(12).toString('hex')}`;
      const secret = crypto.randomBytes(24).toString('hex');
      try {
        await serviceClient.from('channels').insert({
          tenant_id: tenant.id,
          channel_type: 'webchat',
          channel_account_id: siteKey,
          display_name: 'Booking Website Chat',
          secret_token: secret,
          status: 'active',
        });
      } catch { /* ignore if already exists */ }
    }

    res.json({
      business: {
        name: site.business_name || tenant.business_name,
        slug: tenant.booking_slug,
      },
      site: {
        theme: site.theme === 'dark' ? 'dark' : 'light',
        accent_color: site.accent_color || '#4f46e5',
        headline: site.headline || site.business_name || tenant.business_name || 'Welcome',
        tagline: site.tagline || 'Choose a service and pick a time that works for you.',
        logo_url: site.logo_url || '',
        hero_image_url: site.hero_image_url || '',
        contact_phone: site.contact_phone || '',
        contact_email: site.contact_email || '',
        ...bookingStyle(site),
        show_products: site.show_products !== false,
      },
      // Picked by name: this answer is public.
      services: (services ?? []).map((s: any) => ({
        id: s.id, name: s.name, description: s.description, price_amount: s.price_amount,
        price_note: s.price_note, duration_minutes: s.duration_minutes, booking_mode: s.booking_mode,
        image_url: s.image_url, video_url: s.video_url, gallery: s.gallery,
        online_meeting: Boolean(s.online_meeting),
      })),
      products: products ?? [],
      webchat_site_key: siteKey,
    });
  })
);

publicBookingRouter.post(
  '/public/booking/:slug',
  handler(async (req, res) => {
    const slug = sanitizeSlug(req.params.slug || '');
    if (!slug) return res.status(404).json({ error: 'Booking page not found.' });

    const { data: tenant } = await serviceClient
      .from('tenants')
      .select('id, business_name, booking_site, timezone')
      .ilike('booking_slug', slug)
      .maybeSingle();

    if (!tenant) return res.status(404).json({ error: 'Booking page not found.' });

    const { service_id, customer_name, customer_email, customer_phone, appointment_date, end_date, notes } = req.body ?? {};
    if (!service_id || !customer_name) {
      return res.status(400).json({ error: 'Service and your name are required.' });
    }
    if (!customer_email && !customer_phone) {
      return res.status(400).json({ error: 'Please provide an email address or phone number.' });
    }

    // What the visitor picked is the business's own clock, not the server's UTC.
    const raw = String(appointment_date ?? '').trim();
    const dt = raw ? parseInTimezone(raw, tenant.timezone) : new Date();
    if (!dt) {
      return res.status(400).json({ error: 'Invalid appointment date.' });
    }
    // A date with no time is a whole day, or a stay until the second date.
    let endsAt: Date | null = null;
    if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
      const last = /^\d{4}-\d{2}-\d{2}$/.test(String(end_date ?? '')) ? parseInTimezone(String(end_date), tenant.timezone) : null;
      endsAt = last && last > dt ? last : new Date(dt.getTime() + 86_400_000);
    }

    const { data: service } = await serviceClient
      .from('services')
      .select('*')
      .eq('id', service_id)
      .eq('tenant_id', tenant.id)
      .eq('active', true)
      .maybeSingle();

    if (!service) {
      return res.status(404).json({ error: 'Selected service is no longer available.' });
    }

    if (service.online_meeting && !customer_email) {
      return res.status(400).json({ error: 'This is an online meeting. Please give an email address so we can send you the link.' });
    }

    // Timed bookings only: rentals and stays can overlap, and an enquiry holds no slot.
    const unit = bookingStyle((tenant.booking_site ?? {}) as Record<string, any>).booking_unit;
    const holdsSlot = raw && !endsAt && service.booking_mode !== 'enquiry'
      && ['time_slots', 'hours', 'sessions'].includes(unit);
    if (holdsSlot && await slotTaken(tenant.id, dt, service.duration_minutes ?? 60)) {
      return res.status(409).json({ error: 'That time is already taken. Please choose another.' });
    }

    const contact = [customer_phone, customer_email].filter(Boolean).join(' · ');
    const { data: appointment, error: insertErr } = await serviceClient
      .from('appointments')
      .insert({
        tenant_id: tenant.id,
        customer_id: contact,
        customer_name: String(customer_name).trim(),
        channel_type: 'booking_website',
        service_name: service.name,
        starts_at: dt.toISOString(),
        ...(endsAt ? { ends_at: endsAt.toISOString() } : {}),
        duration_minutes: service.duration_minutes ?? 60,
        status: 'scheduled',
        notes: notes ? String(notes).trim() : null,
        booked_by_agent: null,
      })
      .select('id, service_name, starts_at, status')
      .single();

    if (insertErr) {
      console.error('[public/booking] insert failed:', insertErr.message);
      return res.status(500).json({ error: 'Could not save your booking. Please try again.' });
    }

    await noteResult({ tenantId: tenant.id, kind: 'booking', recordId: appointment.id, source: 'website' });
    // The calendar first, so the owner's notice and the customer's email can carry the Meet link.
    const calendar = await syncAppointment(tenant.id, appointment.id);
    await notifyBooking({
      tenantId: tenant.id, bookingId: appointment.id, customer: String(customer_name).trim(),
      service: appointment.service_name, startsAt: appointment.starts_at, meetLink: calendar.meetLink,
    });

    // One email each: the meeting-link email already carries the booking. An
    // enquiry is not a booking yet. Anyone can post this form, so the address is
    // limited, and nothing the visitor typed but their name goes into the mail.
    const to = String(customer_email ?? '').trim().toLowerCase();
    if (to && !calendar.emailed && service.booking_mode !== 'enquiry'
      && rateLimit(`booking-mail:${to}`, 3, 60 * 60_000).allowed) {
      await sendAppointmentConfirmation({
        customerEmail: to,
        customerName: String(customer_name).trim().slice(0, 80),
        serviceName: appointment.service_name,
        startsAt: appointment.starts_at,
        endsAt: endsAt?.toISOString(),
        durationMinutes: service.duration_minutes ?? 60,
        businessName: tenant.business_name || undefined,
        meetLink: calendar.meetLink,
        tenantId: tenant.id,
      }).catch((e) => console.error('[public/booking] confirmation email failed:', e));
    }
    const online = await takesOnline(tenant.id);
    const due = online ? await dueOn('booking', String(appointment.id)).catch(() => null) : null;

    res.status(201).json({
      meet_link: calendar.meetLink,
      appointment: {
        id: appointment.id,
        service_name: appointment.service_name,
        scheduled_at: appointment.starts_at,
        status: appointment.status,
      },
      pay_url: due ? payLink('booking', appointment.id) : null,
    });
  })
);

publicBookingRouter.post(
  '/public/booking/:slug/order',
  handler(async (req, res) => {
    const slug = sanitizeSlug(req.params.slug || '');
    if (!slug) return res.status(404).json({ error: 'Booking page not found.' });

    const { data: tenant } = await serviceClient
      .from('tenants')
      .select('id, business_name, currency, payment_details, booking_slug')
      .ilike('booking_slug', slug)
      .maybeSingle();

    if (!tenant) return res.status(404).json({ error: 'Booking page not found.' });

    const { product_id, quantity, customer_name, customer_email, customer_phone, notes } = req.body ?? {};
    if (!product_id || !customer_name || (!customer_email && !customer_phone)) {
      return res.status(400).json({ error: 'Product, your name, and an email or phone number are required.' });
    }

    const qty = Math.max(1, Math.min(99, parseInt(String(quantity ?? '1'), 10) || 1));
    const { data: product } = await serviceClient
      .from('products')
      .select('id, name, price, currency')
      .eq('id', product_id)
      .eq('tenant_id', tenant.id)
      .eq('in_stock', true)
      .maybeSingle();

    if (!product) return res.status(404).json({ error: 'Selected product is no longer available.' });

    const total = product.price != null ? Number(product.price) * qty : null;
    const contact = [customer_phone, customer_email].filter(Boolean).join(' · ');
    const orderRef = `ORD-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;

    const { data: order, error: insertErr } = await serviceClient
      .from('orders')
      .insert({
        tenant_id: tenant.id,
        order_ref: orderRef,
        customer_id: `${String(customer_name).trim()} (${contact})`,
        channel_type: 'booking_website',
        items: [{ product_id: product.id, name: product.name, quantity: qty, price: product.price }],
        subtotal: total,
        total,
        currency: product.currency || tenant.currency || 'KES',
        status: 'pending',
        delivery_location: notes ? String(notes).trim() : null,
      })
      .select('id, order_ref, total, currency, status')
      .single();

    if (insertErr) {
      console.error('[public/booking/order] insert failed:', insertErr.message);
      return res.status(500).json({ error: 'Could not place your order. Please try again.' });
    }

    await noteResult({ tenantId: tenant.id, kind: 'order', recordId: order.id, source: 'website' });
    await notify({
      tenantId: tenant.id,
      kind: 'new_order',
      title: `New order ${order.order_ref}`,
      body: `${String(customer_name).trim()} ordered ${qty} x ${product.name} on your website. Unpaid.`,
      link: '/orders',
      refId: order.id,
    });
    const payUrl = total && await takesOnline(tenant.id) ? payLink('order', order.id) : null;

    let invoiceSent = false;
    if (customer_email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(customer_email).trim())) {
      try {
        const { isBrevoConfigured, sendBrevoEmail, esc } = await import('../services/brevo.js');
        if (isBrevoConfigured()) {
          const bName = tenant.business_name || 'Our Business';
          const supportUrl = `https://ai.tryavora.space/b/${tenant.booking_slug || slug}`;
          const payDetails = tenant.payment_details && typeof tenant.payment_details === 'object'
            ? Object.entries(tenant.payment_details as Record<string, unknown>)
                .filter(([, v]) => v != null && String(v).trim() !== '')
                .map(([k, v]) => `<li><strong>${esc(k)}:</strong> ${esc(v)}</li>`)
                .join('')
            : '';
          const totalStr = total != null ? `${esc(product.currency || tenant.currency || 'KES')} ${total.toLocaleString()}` : 'To be confirmed';
          const confirmPayUrl = `https://ai.tryavora.space/api/public/booking/${encodeURIComponent(tenant.booking_slug || slug)}/confirm-payment?order_id=${encodeURIComponent(order.id)}`;
          const html = `
            <div style="font-family:Arial,sans-serif;max-width:560px;margin:0 auto;padding:24px;color:#111827">
              <h2 style="margin:0 0 8px">${esc(bName)} — Order Invoice</h2>
              <p style="font-size:14px;color:#4b5563;margin:0 0 20px">Thank you for your order, ${esc(customer_name)}.</p>
              <div style="background:#f9fafb;border:1px solid #e5e7eb;border-radius:10px;padding:16px;margin-bottom:20px;font-size:14px">
                <div><strong>Order ID:</strong> ${esc(order.order_ref || order.id)}</div>
                <div><strong>Item:</strong> ${qty} × ${esc(product.name)}</div>
                <div><strong>Total:</strong> ${totalStr}</div>
              </div>
              ${payDetails ? `<h3 style="font-size:15px;margin:0 0 8px">How to pay</h3><ul style="font-size:14px;padding-left:18px;margin:0 0 20px">${payDetails}</ul>` : ''}
              ${payUrl ? `<p style="margin:0 0 12px"><a href="${esc(payUrl)}" style="display:inline-block;background:#111827;color:#ffffff;text-decoration:none;font-size:14px;font-weight:600;padding:12px 22px;border-radius:8px">Pay now (M-Pesa or card)</a></p>` : ''}
              <p style="margin:0 0 20px">
                <a href="${esc(confirmPayUrl)}" style="display:inline-block;background:#4f46e5;color:#ffffff;text-decoration:none;font-size:14px;font-weight:600;padding:12px 22px;border-radius:8px">
                  I have paid — Confirm Payment
                </a>
              </p>
              <p style="font-size:13.5px;color:#4b5563">Need help or want to confirm your payment? <a href="${esc(supportUrl)}" style="color:#4f46e5;font-weight:600">Chat with our Support Agent</a>.</p>
            </div>`;
          const r = await sendBrevoEmail({
            to: [{ email: String(customer_email).trim(), name: String(customer_name).trim() }],
            subject: `Invoice for your order — ${bName}`,
            htmlContent: html,
            senderName: bName,
            tenantId: tenant.id,
            tags: ['order-invoice'],
          });
          invoiceSent = r.success;
        }
      } catch (e) {
        console.warn('[public/booking/order] invoice email failed:', e instanceof Error ? e.message : e);
      }
    }

    res.status(201).json({ order, invoice_sent: invoiceSent, pay_url: payUrl });
  })
);

/** A small page shown to a customer outside the app. */
const payPage = (title: string, inner: string) =>
  `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body style="font-family:Inter,Arial,sans-serif;background:#090a0f;color:#f8fafc;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;padding:24px;text-align:center">
    <div style="max-width:420px;background:#12141c;border:1px solid rgba(255,255,255,0.1);border-radius:16px;padding:32px">
      <h2 style="margin:0 0 10px">${title}</h2>
      <div style="color:#94a3b8;font-size:14px;line-height:1.6">${inner}</div>
    </div>
  </body></html>`;

// Opening the link only asks. Email scanners open every link in a message, so
// a claim recorded on a plain visit would be one nobody made.
publicBookingRouter.get(
  '/public/booking/:slug/confirm-payment',
  handler(async (req, res) => {
    const orderId = String(req.query.order_id || '').trim();
    if (!/^[0-9a-f-]{36}$/i.test(orderId)) return res.status(400).send('Missing order_id.');
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.send(payPage('Have you paid?', `
      <p>Press the button only after you have sent the money. The business will check it.</p>
      <form method="post" action="?order_id=${orderId}">
        <button type="submit" style="background:#4f46e5;color:#fff;border:0;font-size:14px;font-weight:600;padding:12px 22px;border-radius:8px;cursor:pointer">Yes, I have paid</button>
      </form>`));
  })
);

publicBookingRouter.post(
  '/public/booking/:slug/confirm-payment',
  handler(async (req, res) => {
    const { esc } = await import('../services/brevo.js');
    const orderId = String(req.query.order_id || '').trim();
    if (!orderId) return res.status(400).send('Missing order_id.');

    const { data: order } = await serviceClient
      .from('orders')
      .select('id, tenant_id, order_ref, total, currency, customer_id')
      .eq('id', orderId)
      .maybeSingle();

    if (!order) return res.status(404).send('Order not found.');

    // Pressed twice is one claim.
    const { data: earlier } = await serviceClient.from('payments').select('id')
      .eq('tenant_id', order.tenant_id).eq('order_id', order.id).eq('transaction_code', order.order_ref).limit(1);
    // A claim, never a payment: verification_status starts as 'unverified'.
    const { error: payErr } = earlier?.length ? { error: null } : await serviceClient.from('payments').insert({
      tenant_id: order.tenant_id,
      order_id: order.id,
      transaction_code: order.order_ref,
      amount: order.total ?? 0,
      currency: order.currency || 'KES',
      customer_id: order.customer_id,
    });
    if (payErr) console.error('[confirm-payment] payments insert failed:', payErr.message);

    // 'payment' was never an allowed kind, so this used to be refused unseen.
    await notify({
      tenantId: order.tenant_id,
      kind: 'payment_claim',
      title: `Payment confirmation for ${order.order_ref}`,
      body: `A customer says they have paid ${order.currency || 'KES'} ${order.total ?? 0} for this order.${payErr ? ' It could not be added to Payments, so note it yourself.' : ''}`,
      link: '/payments',
      refId: order.id,
    });

    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    if (payErr) {
      return res.status(500).send(payPage('Not recorded', `<p>We could not record it just now. We have told the business, or you can try again in a moment.</p>`));
    }
    res.send(payPage('Payment confirmation received',
      `<p>Thank you. We have recorded your payment confirmation for <strong>${esc(order.order_ref)}</strong>. The business will check it and confirm.</p>`));
  })
);

// ---------------------------------------------------------------------------
// Authenticated builder endpoints
// ---------------------------------------------------------------------------

bookingWebsiteRouter.get(
  '/booking-website',
  requireAuth,
  handler(async (req, res) => {
    const ctx = req.ctx!;
    const { data: tenant, error } = await serviceClient
      .from('tenants')
      .select('id, business_name, slug, booking_slug, booking_site')
      .eq('id', ctx.tenantId)
      .single();

    if (error) return res.status(400).json({ error: error.message });

    let slug = tenant.booking_slug;
    if (!slug) {
      const base = sanitizeSlug(tenant.slug || tenant.business_name || 'my-business') || 'my-business';
      const { data: taken } = await serviceClient
        .from('tenants')
        .select('id')
        .ilike('booking_slug', base)
        .neq('id', ctx.tenantId)
        .maybeSingle();
      slug = taken ? `${base}-${ctx.tenantId.slice(0, 4)}` : base;
      await serviceClient.from('tenants').update({ booking_slug: slug }).eq('id', ctx.tenantId);
    }

    const site = (tenant.booking_site && typeof tenant.booking_site === 'object') ? tenant.booking_site : {};

    res.json({
      public_url: publicSiteUrl(slug || ''),
      booking_slug: slug,
      business_name: tenant.business_name,
      site: {
        business_name: site.business_name || tenant.business_name || '',
        theme: site.theme === 'dark' ? 'dark' : 'light',
        accent_color: site.accent_color || '#4f46e5',
        headline: site.headline || tenant.business_name || 'Welcome',
        tagline: site.tagline || 'Choose a service and pick a time that works for you.',
        logo_url: site.logo_url || '',
        hero_image_url: site.hero_image_url || '',
        contact_phone: site.contact_phone || '',
        contact_email: site.contact_email || '',
        ...bookingStyle(site),
        show_products: site.show_products !== false,
      },
    });
  })
);

bookingWebsiteRouter.put(
  '/booking-website',
  requireAuth,
  requireAdmin,
  handler(async (req, res) => {
    const ctx = req.ctx!;
    const body = req.body ?? {};
    const slug = sanitizeSlug(String(body.booking_slug || ''));
    if (!slug || slug.length < 2 || RESERVED_SLUGS.has(slug)) {
      return res.status(400).json({ error: 'Please choose a valid URL slug (at least 2 characters).' });
    }

    // Check uniqueness
    const { data: existing } = await serviceClient
      .from('tenants')
      .select('id')
      .ilike('booking_slug', slug)
      .neq('id', ctx.tenantId)
      .maybeSingle();

    if (existing) {
      return res.status(409).json({ error: 'That booking URL is already taken. Please choose another.' });
    }

    const site = {
      business_name: String(body.business_name || '').trim().slice(0, 100),
      theme: body.theme === 'dark' ? 'dark' : 'light',
      accent_color: /^#[0-9a-fA-F]{6}$/.test(String(body.accent_color || '')) ? body.accent_color : '#4f46e5',
      headline: String(body.headline || '').trim().slice(0, 140),
      tagline: String(body.tagline || '').trim().slice(0, 300),
      logo_url: String(body.logo_url || '').trim().slice(0, 500),
      hero_image_url: String(body.hero_image_url || '').trim().slice(0, 500),
      contact_phone: String(body.contact_phone || '').trim().slice(0, 40),
      contact_email: String(body.contact_email || '').trim().slice(0, 120),
      ...bookingStyle(body),
      show_products: Boolean(body.show_products),
    };

    const { error } = await serviceClient
      .from('tenants')
      .update({ booking_slug: slug, booking_site: site })
      .eq('id', ctx.tenantId);

    if (error) return res.status(400).json({ error: error.message });
    await pingSearchEngines(publicSiteUrl(slug));
    res.json({ booking_slug: slug, site, public_url: publicSiteUrl(slug) });
  })
);

bookingWebsiteRouter.post(
  '/booking-website/logo',
  requireAuth,
  requireAdmin,
  upload.single('file'),
  handler(async (req, res) => {
    const file = req.file;
    if (!file) return res.status(400).json({ error: 'Please upload a PNG, JPG, or WebP image (max 25MB).' });
    const url = await uploadPublicImage('booking-logos', req.ctx!.tenantId, file);
    const { data: t } = await serviceClient.from('tenants').select('booking_site').eq('id', req.ctx!.tenantId).single();
    const cur = (t?.booking_site && typeof t.booking_site === 'object') ? t.booking_site : {};
    await serviceClient.from('tenants').update({ booking_site: { ...cur, logo_url: url } }).eq('id', req.ctx!.tenantId);
    res.json({ url });
  })
);

bookingWebsiteRouter.post(
  '/booking-website/hero',
  requireAuth,
  requireAdmin,
  upload.single('file'),
  handler(async (req, res) => {
    const file = req.file;
    if (!file) return res.status(400).json({ error: 'Please upload a PNG, JPG, or WebP image (max 25MB).' });
    const url = await uploadPublicImage('booking-heroes', req.ctx!.tenantId, file);
    const { data: t } = await serviceClient.from('tenants').select('booking_site').eq('id', req.ctx!.tenantId).single();
    const cur = (t?.booking_site && typeof t.booking_site === 'object') ? t.booking_site : {};
    await serviceClient.from('tenants').update({ booking_site: { ...cur, hero_image_url: url } }).eq('id', req.ctx!.tenantId);
    res.json({ url });
  })
);

// A suggestion only: the owner reads it and saves it through the normal service editor.
bookingWebsiteRouter.post(
  '/booking-website/draft-description',
  requireAuth,
  requireAdmin,
  handler(async (req, res) => {
    const ctx = req.ctx!;
    if (!rateLimit(`seo-draft:${ctx.tenantId}`, 20, 60_000).allowed) {
      return res.status(429).json({ error: 'Too many drafts at once. Try again in a minute.' });
    }
    const { data: service } = await serviceClient
      .from('services')
      .select('name, description, duration_minutes')
      .eq('tenant_id', ctx.tenantId)
      .eq('id', String(req.body?.service_id || ''))
      .maybeSingle();
    if (!service) return res.status(404).json({ error: 'Service not found.' });

    const { data: tenant } = await serviceClient
      .from('tenants').select('business_name, booking_site').eq('id', ctx.tenantId).maybeSingle();
    const city = clip((tenant?.booking_site as Record<string, unknown> | null)?.city, 60);

    try {
      const out = await complete({
        profile: 'fast',
        thinking: false,
        maxTokens: 300,
        temperature: 0.6,
        timeoutMs: 20_000,
        messages: [
          { role: 'system', content: 'Write a website description of one service: 2 plain sentences, 120 to 250 characters. Use only the facts given. Never invent prices, results, awards, years or ingredients. No quotes, emojis or headings.' },
          { role: 'user', content: JSON.stringify({ business: tenant?.business_name, town: city || undefined, service: service.name, current: service.description || undefined, minutes: service.duration_minutes || undefined }) },
        ],
      });
      const draft = sanitizeCompletionText(out.text);
      if (!draft) return res.status(502).json({ error: 'No draft came back. Please try again.' });
      res.json({ draft: draft.slice(0, 400) });
    } catch {
      res.status(502).json({ error: 'Drafting is unavailable right now. You can write it yourself.' });
    }
  })
);
