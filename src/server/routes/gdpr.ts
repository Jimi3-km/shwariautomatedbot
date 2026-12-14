import { Router } from 'express';
import { requireAuth, requireAdmin, handler } from '../auth.js';
import { serviceClient } from '../supabase.js';

export const gdprPublicRouter = Router();
export const gdprRouter = Router();

const POLICY_VERSION = '2026-12-14-draft';

/** Public consent & CCPA opt-out recording (no auth required). */
gdprPublicRouter.post(
  '/gdpr/consent',
  handler(async (req, res) => {
    const { subject_id, analytics_granted, marketing_granted, ccpa_opt_out, tenant_id } = req.body ?? {};
    if (!subject_id) return res.status(400).json({ error: 'subject_id required' });
    const { error } = await serviceClient.from('consent_records').insert({
      tenant_id: tenant_id || null,
      subject_id: String(subject_id).slice(0, 120),
      policy_version: POLICY_VERSION,
      analytics_granted: Boolean(analytics_granted),
      marketing_granted: Boolean(marketing_granted),
      ccpa_opt_out: Boolean(ccpa_opt_out),
    });
    if (error) return res.status(400).json({ error: error.message });
    res.status(201).json({ ok: true, policy_version: POLICY_VERSION });
  })
);

/** Authenticated DSAR: export, rectification, deletion, and 30-day DSAR log. */
gdprRouter.get(
  '/gdpr/dsar',
  requireAuth,
  requireAdmin,
  handler(async (req, res) => {
    const { data, error } = await req.ctx!.db
      .from('dsar_requests')
      .select('*')
      .eq('tenant_id', req.ctx!.tenantId)
      .order('created_at', { ascending: false });
    if (error) return res.status(400).json({ error: error.message });
    res.json({ requests: data ?? [] });
  })
);

gdprRouter.post(
  '/gdpr/export',
  requireAuth,
  requireAdmin,
  handler(async (req, res) => {
    const ctx = req.ctx!;
    await serviceClient.from('dsar_requests').insert({
      tenant_id: ctx.tenantId,
      requester_email: ctx.email || 'admin',
      request_type: 'export',
      status: 'completed',
      completed_at: new Date().toISOString(),
    });
    const [{ data: leads }, { data: orders }, { data: appointments }] = await Promise.all([
      ctx.db.from('leads').select('*').eq('tenant_id', ctx.tenantId),
      ctx.db.from('orders').select('*').eq('tenant_id', ctx.tenantId),
      ctx.db.from('appointments').select('*').eq('tenant_id', ctx.tenantId),
    ]);
    res.json({ exported_at: new Date().toISOString(), leads: leads ?? [], orders: orders ?? [], appointments: appointments ?? [] });
  })
);

gdprRouter.post(
  '/gdpr/rectify',
  requireAuth,
  requireAdmin,
  handler(async (req, res) => {
    const ctx = req.ctx!;
    const { lead_id, name, email, phone } = req.body ?? {};
    if (!lead_id) return res.status(400).json({ error: 'lead_id required' });
    const updates: Record<string, unknown> = {};
    if (name !== undefined) updates.name = name;
    if (email !== undefined) updates.email = email;
    if (phone !== undefined) updates.phone = phone;
    const { error } = await ctx.db.from('leads').update(updates).eq('id', lead_id).eq('tenant_id', ctx.tenantId);
    if (error) return res.status(400).json({ error: error.message });
    await serviceClient.from('dsar_requests').insert({
      tenant_id: ctx.tenantId,
      requester_email: String(email || ctx.email || 'admin'),
      request_type: 'rectify',
      status: 'completed',
      completed_at: new Date().toISOString(),
    });
    res.json({ rectified: true });
  })
);

gdprRouter.post(
  '/gdpr/delete',
  requireAuth,
  requireAdmin,
  handler(async (req, res) => {
    const ctx = req.ctx!;
    const { lead_id, requester_email } = req.body ?? {};
    if (!lead_id) return res.status(400).json({ error: 'lead_id required' });
    const { error } = await ctx.db.from('leads').delete().eq('id', lead_id).eq('tenant_id', ctx.tenantId);
    if (error) return res.status(400).json({ error: error.message });
    await serviceClient.from('dsar_requests').insert({
      tenant_id: ctx.tenantId,
      requester_email: String(requester_email || ctx.email || 'admin'),
      request_type: 'delete',
      status: 'completed',
      completed_at: new Date().toISOString(),
    });
    res.json({ deleted: true });
  })
);

/** Art. 30 Record of Processing Activities (RoPA). */
gdprRouter.get(
  '/gdpr/ropa',
  requireAuth,
  requireAdmin,
  handler(async (req, res) => {
    const { data, error } = await req.ctx!.db
      .from('ropa_records')
      .select('*')
      .eq('tenant_id', req.ctx!.tenantId)
      .order('created_at', { ascending: false });
    if (error) return res.status(400).json({ error: error.message });
    res.json({ records: data ?? [] });
  })
);
