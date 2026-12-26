import { syncPaymentFact } from '../ai/tools/business.js';
import { syncHoursFromSettings } from '../ai/hours.js';
import { Router } from 'express';
import multer from 'multer';
import { requireAuth, requireWrite, requireAdmin, handler } from '../auth.js';
import { uploadPublicImage } from './bookingWebsite.js';

const productUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 25 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    cb(null, ['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'video/mp4', 'video/webm', 'video/quicktime'].includes(file.mimetype));
  },
});

export const catalogRouter = Router();

// ---------------------------------------------------------------------------
// Products
// ---------------------------------------------------------------------------
// The AI quotes exclusively from this table (n8n "Product Tool"), so price is
// stored as a number and never as free text. There is no path by which the
// agent can introduce a product or a price.

catalogRouter.get(
  '/products',
  requireAuth,
  handler(async (req, res) => {
    const { data, error } = await req.ctx!.db
      .from('products')
      .select('*')
      .eq('tenant_id', req.ctx!.tenantId)
      .order('created_at', { ascending: false });
    if (error) return res.status(400).json({ error: error.message });
    res.json({ products: data ?? [] });
  })
);

/** The keys of a request body that were actually sent. */
function definedOnly(body: unknown): Record<string, unknown> {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return {};
  return Object.fromEntries(
    Object.entries(body as Record<string, unknown>).filter(([, v]) => v !== undefined)
  );
}

function productPayload(body: any, tenantId: string, currencyFallback: string) {
  const price = body.price === '' || body.price == null ? null : Number(body.price);
  if (price != null && (!Number.isFinite(price) || price < 0)) {
    throw Object.assign(new Error('price must be a non-negative number'), { status: 400 });
  }
  const name = String(body.name || '').trim();
  if (!name) throw Object.assign(new Error('name is required'), { status: 400 });

  return {
    tenant_id: tenantId,
    name,
    sku: body.sku ? String(body.sku).trim() : null,
    description: body.description ? String(body.description) : null,
    price,
    currency: String(body.currency || currencyFallback).toUpperCase().slice(0, 3),
    variant: body.variant && typeof body.variant === 'object' ? body.variant : {},
    payment_options:
      body.payment_options && typeof body.payment_options === 'object' ? body.payment_options : {},
    in_stock: body.in_stock === undefined ? true : Boolean(body.in_stock),
    image_url: body.image_url ? String(body.image_url).trim().slice(0, 500) : null,
    video_url: body.video_url ? String(body.video_url).trim().slice(0, 500) : null,
    gallery: Array.isArray(body.gallery) ? body.gallery.slice(0, 20) : [],
  };
}

catalogRouter.post(
  '/products/image',
  requireAuth,
  requireAdmin,
  productUpload.single('file'),
  handler(async (req, res) => {
    const file = req.file;
    if (!file) return res.status(400).json({ error: 'Please upload a PNG, JPG, or WebP image (max 5MB).' });
    const url = await uploadPublicImage('product-images', req.ctx!.tenantId, file);
    res.json({ url });
  })
);

catalogRouter.post(
  '/products',
  requireAuth,
  requireAdmin,
  handler(async (req, res) => {
    const ctx = req.ctx!;
    const { data: tenant } = await ctx.db
      .from('tenants').select('currency').eq('id', ctx.tenantId).single();

    let payload;
    try {
      payload = productPayload(req.body, ctx.tenantId, tenant?.currency || 'KES');
    } catch (e: any) {
      return res.status(e.status || 400).json({ error: e.message });
    }

    const { data, error } = await ctx.db.from('products').insert(payload).select('*').single();
    if (error) return res.status(400).json({ error: error.message });
    res.status(201).json(data);
  })
);

catalogRouter.put(
  '/products/:id',
  requireAuth,
  requireAdmin,
  handler(async (req, res) => {
    const ctx = req.ctx!;
    const { data: tenant } = await ctx.db
      .from('tenants').select('currency').eq('id', ctx.tenantId).single();

    // A PUT that names only some fields changes only those fields. The payload
    // builder fills defaults for anything absent, so it is fed the stored row
    // overlaid with the request rather than the request alone -- otherwise a
    // "rename" would silently put the product back in stock and clear its SKU.
    const { data: current, error: readErr } = await ctx.db
      .from('products')
      .select('name, sku, description, price, currency, variant, payment_options, in_stock, image_url, video_url, gallery')
      .eq('id', req.params.id)
      .eq('tenant_id', ctx.tenantId)
      .maybeSingle();
    if (readErr) return res.status(400).json({ error: readErr.message });
    if (!current) return res.status(404).json({ error: 'Product not found' });

    let payload;
    try {
      payload = productPayload(
        { ...current, ...definedOnly(req.body) },
        ctx.tenantId,
        tenant?.currency || 'KES'
      );
    } catch (e: any) {
      return res.status(e.status || 400).json({ error: e.message });
    }
    // tenant_id is never updatable.
    const { tenant_id: _drop, ...updates } = payload;

    const { data, error } = await ctx.db
      .from('products')
      .update(updates)
      .eq('id', req.params.id)
      .eq('tenant_id', ctx.tenantId)
      .select('*')
      .maybeSingle();
    if (error) return res.status(400).json({ error: error.message });
    if (!data) return res.status(404).json({ error: 'Product not found' });
    res.json(data);
  })
);

/** Archive by default (reversible); ?hard=true deletes, admin only. */
catalogRouter.delete(
  '/products/:id',
  requireAuth,
  requireAdmin,
  handler(async (req, res) => {
    const ctx = req.ctx!;
    if (req.query.hard === 'true') {
      if (!['owner', 'admin'].includes(ctx.role)) {
        return res.status(403).json({ error: 'Permanent delete requires admin' });
      }
      const { error } = await ctx.db
        .from('products').delete().eq('id', req.params.id).eq('tenant_id', ctx.tenantId);
      if (error) return res.status(400).json({ error: error.message });
      return res.json({ deleted: true });
    }
    const { data, error } = await ctx.db
      .from('products')
      .update({ in_stock: false })
      .eq('id', req.params.id)
      .eq('tenant_id', ctx.tenantId)
      .select('id')
      .maybeSingle();
    if (error) return res.status(400).json({ error: error.message });
    if (!data) return res.status(404).json({ error: 'Product not found' });
    res.json({ archived: true });
  })
);

// ---------------------------------------------------------------------------
// Agent settings
// ---------------------------------------------------------------------------

catalogRouter.get(
  '/agent',
  requireAuth,
  handler(async (req, res) => {
    const ctx = req.ctx!;
    const { data, error } = await ctx.db
      .from('agent_settings').select('*').eq('tenant_id', ctx.tenantId).maybeSingle();
    if (error) return res.status(400).json({ error: error.message });
    res.json({ agent: data });
  })
);

/** Model ids a tenant may select: the ones this deployment is configured for. */
function allowedModels(): Set<string> {
  const fromEnv = [
    process.env.SHWARI_ALLOWED_MODELS,
    process.env.SHWARI_MODEL,
    process.env.SHWARI_PRIMARY_MODEL,
    process.env.SHWARI_FAST_MODEL,
    process.env.SHWARI_FALLBACK_MODEL,
  ]
    .flatMap((v) => (v ?? '').split(','))
    .map((v) => v.trim())
    .filter(Boolean);
  return new Set(['nvidia/nemotron-3-ultra-550b-a55b', ...fromEnv]);
}

catalogRouter.put(
  '/agent',
  requireAuth,
  requireAdmin,
  handler(async (req, res) => {
    const ctx = req.ctx!;
    const b = req.body ?? {};
    const memoryWindow = b.memory_window == null ? undefined : Number(b.memory_window);
    if (memoryWindow !== undefined && (!Number.isInteger(memoryWindow) || memoryWindow < 1 || memoryWindow > 200)) {
      return res.status(400).json({ error: 'memory_window must be an integer between 1 and 200' });
    }
    const delay = b.followup_delay_hours == null ? undefined : Number(b.followup_delay_hours);
    if (delay !== undefined && (!Number.isInteger(delay) || delay < 1 || delay > 720)) {
      return res.status(400).json({ error: 'followup_delay_hours must be an integer between 1 and 720' });
    }

    const updates: Record<string, unknown> = { updated_at: new Date().toISOString() };

    // Free text that ends up in a prompt: strings only, and bounded.
    for (const key of ['persona', 'custom_instructions', 'followup_template'] as const) {
      if (b[key] === undefined) continue;
      if (b[key] !== null && typeof b[key] !== 'string') {
        return res.status(400).json({ error: `${key} must be text` });
      }
      if (typeof b[key] === 'string' && b[key].length > 8000) {
        return res.status(400).json({ error: `${key} is too long (8000 characters at most)` });
      }
      updates[key] = b[key];
    }

    // The model is chosen from a server-side list. A tenant must not be able to
    // point its agent at an arbitrary (and arbitrarily expensive) model id, so
    // a value outside the list is ignored rather than stored.
    if (typeof b.model === 'string' && allowedModels().has(b.model.trim())) {
      updates.model = b.model.trim();
    }

    if (memoryWindow !== undefined) updates.memory_window = memoryWindow;
    if (delay !== undefined) updates.followup_delay_hours = delay;

    if (b.sales_script !== undefined) {
      const ok =
        Array.isArray(b.sales_script) &&
        b.sales_script.length <= 40 &&
        b.sales_script.every((x: unknown) => typeof x === 'string' && x.length <= 1000);
      if (!ok) return res.status(400).json({ error: 'sales_script must be a list of short text steps' });
      updates.sales_script = b.sales_script;
    }
    if (b.escalation_rules !== undefined) {
      const v = b.escalation_rules;
      const ok = v === null || (typeof v === 'object' && JSON.stringify(v).length <= 8000);
      if (!ok) return res.status(400).json({ error: 'escalation_rules must be a small object or list' });
      updates.escalation_rules = v;
    }
    if (b.upsell_catalogue !== undefined) {
      updates.upsell_catalogue = Array.isArray(b.upsell_catalogue) ? b.upsell_catalogue : [];
    }

    // upsert so a tenant without a settings row still works.
    const { data, error } = await ctx.db
      .from('agent_settings')
      .upsert({ tenant_id: ctx.tenantId, ...updates }, { onConflict: 'tenant_id' })
      .select('*')
      .single();
    if (error) return res.status(400).json({ error: error.message });
    res.json(data);
  })
);

// ---------------------------------------------------------------------------
// Business settings (the tenants row)
// ---------------------------------------------------------------------------

const TENANT_EDITABLE = [
  'business_name', 'business_description', 'business_category', 'agent_name', 'address', 'timezone',
  'currency', 'business_hours', 'delivery_rules', 'payment_details', 'branding',
  'languages', 'contact_info', 'order_prefix', 'notification_channel', 'notification_target',
] as const;

catalogRouter.get(
  '/business',
  requireAuth,
  handler(async (req, res) => {
    const ctx = req.ctx!;
    // Explicit column list: api_key_hash is never selected or returned.
    const { data, error } = await ctx.db
      .from('tenants')
      .select(`id, slug, status, created_at, ${TENANT_EDITABLE.join(', ')}`)
      .eq('id', ctx.tenantId)
      .single();
    if (error) return res.status(400).json({ error: error.message });
    res.json({ business: data });
  })
);

catalogRouter.put(
  '/business',
  requireAuth,
  requireAdmin,
  handler(async (req, res) => {
    const ctx = req.ctx!;
    const updates: Record<string, unknown> = { updated_at: new Date().toISOString() };
    for (const key of TENANT_EDITABLE) {
      if (req.body?.[key] !== undefined) updates[key] = req.body[key];
    }
    if (typeof updates.currency === 'string') {
      updates.currency = updates.currency.toUpperCase().slice(0, 3);
    }
    if (updates.business_name !== undefined && !String(updates.business_name).trim()) {
      return res.status(400).json({ error: 'business_name cannot be empty' });
    }

    const { data, error } = await ctx.db
      .from('tenants')
      .update(updates)
      .eq('id', ctx.tenantId)
      .select(`id, slug, status, ${TENANT_EDITABLE.join(', ')}`)
      .maybeSingle();
    if (error) return res.status(400).json({ error: error.message });
    if (!data) return res.status(403).json({ error: 'Not permitted to update this business' });

    // Payment details edited on the Settings page are what the agents quote.
    if (req.body?.payment_details !== undefined) {
      const details: Record<string, string> = {};
      for (const [k, v] of Object.entries((req.body.payment_details ?? {}) as Record<string, unknown>)) {
        if (String(k).trim() && v !== null && v !== undefined && String(v).trim()) details[String(k).trim()] = String(v).trim();
      }
      await syncPaymentFact(ctx.tenantId, details).catch((e) => {
        console.warn('[catalog] could not sync payment details:', e instanceof Error ? e.message : e);
      });
    }

    // Hours edited on the Settings page are the hours the agents must use.
    if (req.body?.business_hours !== undefined) {
      await syncHoursFromSettings(ctx.tenantId, req.body.business_hours).catch((e) => {
        console.warn('[catalog] could not sync opening hours:', e instanceof Error ? e.message : e);
      });
    }
    res.json(data);
  })
);

// ---------------------------------------------------------------------------
// Services
// ---------------------------------------------------------------------------
// What the business *does*, as opposed to what it sells. Agents read this table
// constantly — it is how they answer "do you do braces?" and how the booking
// agent knows a service needs a consultation before it can be booked outright.
//
// It has existed since the agent layer landed but only agents could reach it.
// These routes give the owner the same view, so a service can be added by hand
// or by asking Shwari, and both end up in the same row.

const BOOKING_MODES = ['direct', 'consultation', 'enquiry'] as const;

function servicePayload(body: any, tenantId: string) {
  const name = String(body.name || '').trim();
  if (!name) throw Object.assign(new Error('A service name is required'), { status: 400 });

  const price =
    body.price_amount === '' || body.price_amount == null ? null : Number(body.price_amount);
  if (price != null && (!Number.isFinite(price) || price < 0)) {
    throw Object.assign(new Error('Price must be a non-negative number'), { status: 400 });
  }

  const duration =
    body.duration_minutes === '' || body.duration_minutes == null
      ? null
      : Number(body.duration_minutes);
  if (duration != null && (!Number.isFinite(duration) || duration <= 0 || duration > 480)) {
    throw Object.assign(new Error('Length must be between 1 and 480 minutes'), { status: 400 });
  }

  const mode = String(body.booking_mode || 'enquiry');
  if (!(BOOKING_MODES as readonly string[]).includes(mode)) {
    throw Object.assign(
      new Error(`booking_mode must be one of: ${BOOKING_MODES.join(', ')}`),
      { status: 400 }
    );
  }

  return {
    tenant_id: tenantId,
    name: name.slice(0, 120),
    description: String(body.description || '').slice(0, 2000),
    // Null is meaningful: it means the price genuinely is not fixed, and agents
    // are required to say so rather than estimate.
    price_amount: price,
    price_note: body.price_note ? String(body.price_note).slice(0, 200) : null,
    duration_minutes: duration == null ? null : Math.round(duration),
    booking_mode: mode,
    // Only sent when set, so saving works before migration 0046 is applied.
    ...(body.online_meeting === undefined ? {} : { online_meeting: Boolean(body.online_meeting) }),
    active: body.active === undefined ? true : Boolean(body.active),
    image_url: body.image_url ? String(body.image_url).trim().slice(0, 500) : null,
    video_url: body.video_url ? String(body.video_url).trim().slice(0, 500) : null,
    gallery: Array.isArray(body.gallery) ? body.gallery.slice(0, 20) : [],
    updated_at: new Date().toISOString(),
  };
}

catalogRouter.post(
  '/services/media',
  requireAuth,
  requireAdmin,
  productUpload.single('file'),
  handler(async (req, res) => {
    const file = req.file;
    if (!file) return res.status(400).json({ error: 'Please upload a PNG, JPG, WebP, MP4, or WebM file (max 25MB).' });
    const url = await uploadPublicImage('service-media', req.ctx!.tenantId, file);
    res.json({ url, kind: file.mimetype.startsWith('video/') ? 'video' : 'image' });
  })
);

catalogRouter.get(
  '/services',
  requireAuth,
  handler(async (req, res) => {
    const ctx = req.ctx!;
    let q = ctx.db
      .from('services')
      .select('*')
      .eq('tenant_id', ctx.tenantId)
      .order('name');

    if (req.query.active === 'true') q = q.eq('active', true);

    const { data, error } = await q;
    if (error) return res.status(400).json({ error: error.message });
    res.json({ services: data ?? [] });
  })
);

catalogRouter.post(
  '/services',
  requireAuth,
  requireAdmin,
  handler(async (req, res) => {
    const ctx = req.ctx!;
    let payload;
    try {
      payload = servicePayload(req.body ?? {}, ctx.tenantId);
    } catch (e: any) {
      return res.status(e.status || 400).json({ error: e.message });
    }
    const { data, error } = await ctx.db.from('services').insert(payload).select('*').single();

    if (error) {
      // The unique index is on lower(name), so a near-duplicate is caught by
      // the database rather than by a case-sensitive check up here.
      if (error.code === '23505') {
        return res.status(409).json({ error: 'You already offer a service with that name.' });
      }
      return res.status(400).json({ error: error.message });
    }
    res.status(201).json(data);
  })
);

catalogRouter.put(
  '/services/:id',
  requireAuth,
  requireAdmin,
  handler(async (req, res) => {
    const ctx = req.ctx!;
    // Same rule as products: only the fields that were sent change.
    const { data: current, error: readErr } = await ctx.db
      .from('services')
      .select('name, description, price_amount, price_note, duration_minutes, booking_mode, active, image_url, video_url, gallery')
      .eq('id', req.params.id)
      .eq('tenant_id', ctx.tenantId)
      .maybeSingle();
    if (readErr) return res.status(400).json({ error: readErr.message });
    if (!current) return res.status(404).json({ error: 'Service not found' });

    let payload;
    try {
      payload = servicePayload({ ...current, ...definedOnly(req.body) }, ctx.tenantId);
    } catch (e: any) {
      return res.status(e.status || 400).json({ error: e.message });
    }
    const { tenant_id: _drop, ...updates } = payload;

    const { data, error } = await ctx.db
      .from('services')
      .update(updates)
      .eq('id', req.params.id)
      .eq('tenant_id', ctx.tenantId)
      .select('*')
      .maybeSingle();

    if (error) {
      if (error.code === '23505') {
        return res.status(409).json({ error: 'You already offer a service with that name.' });
      }
      return res.status(400).json({ error: error.message });
    }
    if (!data) return res.status(404).json({ error: 'Service not found' });
    res.json(data);
  })
);

/**
 * Switch a service off rather than delete it, so past appointments still make
 * sense. ?hard=true removes it for good, admin only — and only when nothing
 * references it.
 */
catalogRouter.delete(
  '/services/:id',
  requireAuth,
  requireAdmin,
  handler(async (req, res) => {
    const ctx = req.ctx!;

    if (req.query.hard === 'true') {
      if (!['owner', 'admin'].includes(ctx.role)) {
        return res.status(403).json({ error: 'Permanent delete requires admin' });
      }
      const { error } = await ctx.db
        .from('services').delete().eq('id', req.params.id).eq('tenant_id', ctx.tenantId);
      if (error) return res.status(400).json({ error: error.message });
      return res.json({ deleted: true });
    }

    const { data, error } = await ctx.db
      .from('services')
      .update({ active: false, updated_at: new Date().toISOString() })
      .eq('id', req.params.id)
      .eq('tenant_id', ctx.tenantId)
      .select('id')
      .maybeSingle();

    if (error) return res.status(400).json({ error: error.message });
    if (!data) return res.status(404).json({ error: 'Service not found' });
    res.json({ archived: true });
  })
);
