import { request } from '../api/client';
import { buildRequest, type ActionArgs } from './catalog';

/** Fired after the guide changes something, so the page on screen reads it again. */
export const DATA_CHANGED = 'shwari:data-changed';

/** A transcript entry, in the shape the model client takes. */
export type GuideMessage =
  | { role: 'user'; content: string }
  | { role: 'assistant'; content: string | null; toolCalls?: Array<{ id: string; name: string; argumentsJson: string }> }
  | { role: 'tool'; toolCallId: string; content: string };

export interface GuideButton { label: string; say?: string; to?: string }

export type GuideStep =
  | { type: 'reply'; message: string; buttons: GuideButton[] }
  | { type: 'call'; call: { id: string; name: string; argumentsJson: string }; args: Record<string, any> };

export const guideStep = (path: string, messages: GuideMessage[], signal: AbortSignal) =>
  request<GuideStep>('/guide/step', { method: 'POST', body: { path, messages }, signal });

/**
 * Run one action through the ordinary API, as the signed-in person. The header
 * only marks the activity log, so what the guide did can be told apart.
 */
export async function runAction(args: ActionArgs): Promise<unknown> {
  const { action, path, body } = buildRequest(args);
  let payload: unknown = body;
  if (action.merge === 'booking-website') {
    const current = await request<{ booking_slug: string; business_name: string; site: Record<string, unknown> }>('/booking-website');
    payload = { business_name: current.business_name, ...current.site, booking_slug: current.booking_slug, ...body };
  }
  const result = await request<unknown>(path, {
    method: action.method,
    body: action.method === 'GET' || action.method === 'DELETE' ? undefined : payload ?? {},
    headers: { 'x-shwari-guide': '1' },
  });
  if (action.method !== 'GET') window.dispatchEvent(new Event(DATA_CHANGED));
  return result;
}

/** Remember what each id is called, so a Confirm card can name the record. */
export function collectNames(value: unknown, into: Map<string, string>, depth = 0): void {
  if (depth > 4 || !value || typeof value !== 'object') return;
  if (Array.isArray(value)) {
    value.slice(0, 200).forEach((v) => collectNames(v, into, depth + 1));
    return;
  }
  const row = value as Record<string, unknown>;
  if (row.id !== undefined) {
    const name = ['name', 'customer_name', 'invoice_no', 'order_ref', 'subject', 'email', 'service_name', 'display_name', 'label', 'caption', 'transaction_code']
      .map((k) => row[k])
      .find((v) => typeof v === 'string' && v.trim()) as string | undefined;
    if (name) into.set(String(row.id), name.slice(0, 80));
  }
  Object.values(row).forEach((v) => collectNames(v, into, depth + 1));
}
