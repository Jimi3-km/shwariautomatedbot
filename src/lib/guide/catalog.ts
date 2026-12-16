/**
 * Everything the Shwari guide can do, page by page.
 *
 * Pure data, shared by both sides: the server reads it to tell the model what
 * exists and to reject anything else, the browser reads it to run the call.
 * Each action is one of the dashboard's own API endpoints, run with the signed-
 * in person's session, so tenancy and roles are checked by the same server code
 * as a click on the page. `role` here only hides what would be refused anyway.
 *
 * Deliberately absent: platform-admin routes, anything that takes or returns a
 * secret (bot tokens, channel credentials, pairing codes, invitation links,
 * passwords), file uploads, and verifying or recording money received. Those
 * the guide can only take the person to.
 */

export type GuideRole = 'owner' | 'admin' | 'member' | 'viewer';

/** Why an action always waits for a yes. */
export type ConfirmReason = 'send' | 'money' | 'delete' | 'publish' | 'access';

export interface GuideAction {
  id: string;
  page: string;
  label: string;
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  /** `:name` segments are filled from params. */
  path: string;
  role: GuideRole;
  confirm?: ConfirmReason;
  /** Extra condition that makes an otherwise routine change wait for a yes. */
  confirmIf?: { field: string; values?: string[] };
  /** Query keys the model may set. */
  query?: string[];
  /** Body fields the model may set, each with its shape. Anything else is dropped. */
  body?: Record<string, string>;
  /** The endpoint replaces the whole record, so current values are read and merged first. */
  merge?: 'booking-website';
  /** The result contains text written by customers or the public. */
  untrusted?: boolean;
}

export interface GuidePage {
  path: string;
  title: string;
  role?: GuideRole;
  /** What the guide cannot do here; the person does it on the page. */
  manual?: string;
  /** Tappable openers shown when the guide is opened on this page. */
  starters: string[];
}

export const GUIDE_PAGES: GuidePage[] = [
  { path: '/', title: 'Overview', starters: ['What needs my attention today?', 'How is business this month?'] },
  { path: '/shwari', title: 'Shwari', role: 'admin', manual: 'Pairing codes are created on the page', starters: ['What needs my attention today?', 'What do customers keep asking?'] },
  { path: '/inbox', title: 'Inbox', starters: ['Who is waiting for a reply?', 'Summarise the latest conversation'] },
  { path: '/leads', title: 'Leads', starters: ['Who is closest to buying?', 'Who has gone quiet?'] },
  { path: '/appointments', title: 'Manage bookings', starters: ["What's booked today?", 'Add a booking'] },
  { path: '/support', title: 'Support', starters: ['Show open tickets', 'Open a ticket'] },
  { path: '/orders', title: 'Orders', starters: ['Which orders are pending?', 'Update an order'] },
  { path: '/invoices', title: 'Invoices', manual: 'Marking an invoice paid and downloading PDFs', starters: ['Who owes me money?', 'Raise an invoice'] },
  { path: '/payments', title: 'Payments', manual: 'Verifying or rejecting a payment is always done by you', starters: ['What payments are waiting?', 'Send a receipt again'] },
  { path: '/products', title: 'Products', manual: 'Uploading photos and videos', starters: ['Add a product', 'What is out of stock?'] },
  { path: '/services', title: 'Services', manual: 'Uploading photos and videos', starters: ['Add a service', 'Change a price'] },
  { path: '/marketing', title: 'Marketing', manual: 'Uploading photos and videos', starters: ['What is going out this week?', 'Plan next week'] },
  { path: '/analytics', title: 'Analytics', starters: ['How did the last 30 days go?', 'Where do leads come from?'] },
  { path: '/booking-website', title: 'Booking website', manual: 'Uploading a logo or cover photo', starters: ['Improve my headline', 'Show my booking link'] },
  { path: '/agents', title: 'Agents', starters: ['What can each agent do?', 'Teach the team something'] },
  { path: '/agent', title: 'Agent settings', role: 'admin', starters: ['How is the agent set up now?', 'Make replies friendlier'] },
  { path: '/admin/agent-qa', title: 'Agent QA', role: 'admin', manual: 'Exporting the file', starters: ['Show recent agent failures'] },
  { path: '/integrations', title: 'Integrations', manual: 'Connecting a channel: you sign in or enter the key yourself', starters: ['Which channels are connected?', 'Is anything broken?'] },
  { path: '/settings', title: 'Settings', manual: 'Invitation links, the alert bot token and receipt images', starters: ['Who is on my team?', 'Change opening hours'] },
];

/** Screens that are a detail view of a page in the list above. */
export function pageFor(pathname: string): GuidePage | undefined {
  return (
    GUIDE_PAGES.find((p) => p.path === pathname) ??
    GUIDE_PAGES.find((p) => p.path !== '/' && pathname.startsWith(`${p.path}/`))
  );
}

/** A path the guide may send someone to. Detail views take an id. */
export function isGuidePath(path: string): boolean {
  return /^\/(inbox|leads)\/[\w-]{1,64}$/.test(path) || GUIDE_PAGES.some((p) => p.path === path.split('?')[0]);
}

type Extra = Partial<Omit<GuideAction, 'id' | 'page' | 'label' | 'method' | 'path' | 'role'>>;
const a = (
  page: string, id: string, label: string,
  method: GuideAction['method'], path: string, role: GuideRole, extra: Extra = {}
): GuideAction => ({ page, id, label, method, path, role, ...extra });

const PRODUCT = {
  name: 'text', sku: 'text', description: 'text', price: 'number', currency: 'code', in_stock: 'true|false',
};
const SERVICE = {
  name: 'text', description: 'text', price_amount: 'number|null', price_note: 'text',
  duration_minutes: '1-480', booking_mode: 'direct|consultation|enquiry', active: 'true|false',
};

export const GUIDE_ACTIONS: GuideAction[] = [
  // Overview, analytics, notifications
  a('/', 'overview.read', 'Read the overview numbers', 'GET', '/overview', 'viewer'),
  a('/', 'attention.read', 'Read what needs attention today', 'GET', '/shwari/attention', 'viewer', { untrusted: true }),
  a('/', 'notifications.list', 'Read notifications', 'GET', '/notifications', 'viewer', { untrusted: true }),
  a('/', 'notifications.read_all', 'Mark notifications read', 'POST', '/notifications/read', 'viewer'),
  a('/analytics', 'analytics.read', 'Read analytics', 'GET', '/analytics', 'viewer', { query: ['days'] }),

  // Shwari
  a('/shwari', 'shwari.status', 'Read the AI team status and open questions', 'GET', '/shwari/status', 'viewer', { untrusted: true }),
  a('/shwari', 'shwari.activity', 'Read what the agents changed', 'GET', '/shwari/activity', 'admin', { untrusted: true }),
  a('/shwari', 'shwari.ask', 'Hand a job to Shwari (teach lessons, save business facts, bulk catalogue changes)', 'POST', '/shwari/chat', 'admin', { confirm: 'publish', body: { message: 'text, the whole job' }, untrusted: true }),
  a('/shwari', 'shwari.linked', 'List chat accounts linked to Shwari', 'GET', '/shwari/linked', 'admin'),
  a('/shwari', 'shwari.unlink', 'Unlink a chat account from Shwari', 'DELETE', '/shwari/linked/:id', 'admin', { confirm: 'access' }),

  // Inbox
  a('/inbox', 'conversations.list', 'List conversations', 'GET', '/conversations', 'viewer', { query: ['search', 'status', 'handled_by', 'unread', 'channel_type', 'limit'], untrusted: true }),
  a('/inbox', 'conversations.read', 'Read one conversation', 'GET', '/conversations/:id', 'viewer', { untrusted: true }),
  a('/inbox', 'conversations.mark_read', 'Mark a conversation read', 'POST', '/conversations/:id/read', 'member'),
  a('/inbox', 'conversations.takeover', 'Take over from the AI or hand back', 'POST', '/conversations/:id/takeover', 'member', { body: { ai_enabled: 'false = staff answers, true = AI answers' } }),
  a('/inbox', 'conversations.reply', 'Send a message to the customer', 'POST', '/conversations/:id/reply', 'member', { confirm: 'send', body: { body: 'the message' } }),

  // Leads
  a('/leads', 'leads.list', 'List leads', 'GET', '/leads', 'viewer', { query: ['search', 'stage', 'channel_type', 'limit'], untrusted: true }),
  a('/leads', 'leads.read', 'Read one lead with orders and payments', 'GET', '/leads/:id', 'viewer', { untrusted: true }),
  a('/leads', 'leads.update', 'Update a lead', 'PATCH', '/leads/:id', 'member', { body: { stage: 'new|contacted|interested|quoted|payment_claimed|won|lost', customer_name: 'text', email: 'text', delivery_location: 'text', notes: 'text', product_model: 'text', product_price: 'number' }, confirmIf: { field: 'email' } }),

  // Bookings
  a('/appointments', 'appointments.list', 'List bookings', 'GET', '/appointments', 'viewer', { query: ['status', 'from', 'to'], untrusted: true }),
  a('/appointments', 'appointments.create', 'Create a booking', 'POST', '/appointments', 'member', { body: { service_name: 'text', starts_at: 'ISO time with offset', duration_minutes: 'number', customer_name: 'text', notes: 'text' } }),
  a('/appointments', 'appointments.update', 'Move, complete or cancel a booking', 'PATCH', '/appointments/:id', 'member', { body: { status: 'scheduled|completed|cancelled|no_show', starts_at: 'ISO time with offset', notes: 'text' }, confirmIf: { field: 'status', values: ['cancelled'] } }),
  a('/appointments', 'appointments.whatsapp', 'Send the customer a WhatsApp message about a booking', 'POST', '/appointments/:id/whatsapp', 'member', { confirm: 'send', body: { message: 'the message' } }),
  a('/appointments', 'followups.list', 'List follow-ups waiting to be sent', 'GET', '/follow-ups', 'viewer', { query: ['status'], untrusted: true }),
  a('/appointments', 'followups.cancel', 'Cancel a queued follow-up', 'DELETE', '/follow-ups/:id', 'member', { confirm: 'delete' }),

  // Support
  a('/support', 'tickets.list', 'List support tickets', 'GET', '/tickets', 'viewer', { query: ['status'], untrusted: true }),
  a('/support', 'tickets.create', 'Open a ticket', 'POST', '/tickets', 'member', { body: { subject: 'text', body: 'text', priority: 'low|normal|high|urgent', customer_name: 'text' } }),
  a('/support', 'tickets.update', 'Update, claim or resolve a ticket', 'PATCH', '/tickets/:id', 'member', { body: { status: 'open|in_progress|waiting|resolved|closed', priority: 'low|normal|high|urgent', resolution: 'text', claim: 'true' } }),

  // Orders
  a('/orders', 'orders.list', 'List orders', 'GET', '/orders', 'viewer', { query: ['status', 'limit'] }),
  a('/orders', 'orders.create', 'Create an order', 'POST', '/orders', 'member', { body: { lead_id: 'number', items: '[{name,qty,price}]', total: 'number', delivery_location: 'text' } }),
  a('/orders', 'orders.update', 'Change an order status or delivery location', 'PATCH', '/orders/:id', 'member', { body: { status: 'see the order list for the statuses', delivery_location: 'text' }, confirmIf: { field: 'status' } }),

  // Invoices
  a('/invoices', 'invoices.list', 'List invoices and what is owed', 'GET', '/invoices', 'viewer', { query: ['status', 'search'] }),
  a('/invoices', 'invoices.options', 'Read customers and catalogue lines for an invoice', 'GET', '/invoices/options', 'viewer'),
  a('/invoices', 'invoices.create', 'Raise a draft invoice, or raise and send it', 'POST', '/invoices', 'member', { body: { lead_id: 'number|null', customer_name: 'text', customer_email: 'text', items: '[{name,qty,price}]', discount: 'number', due_date: 'YYYY-MM-DD', notes: 'text', send: 'true to send now' }, confirmIf: { field: 'send' } }),
  a('/invoices', 'invoices.edit', 'Change a draft invoice', 'PATCH', '/invoices/:id', 'member', { body: { items: '[{name,qty,price}]', discount: 'number', due_date: 'YYYY-MM-DD', notes: 'text', customer_email: 'text' }, confirmIf: { field: 'customer_email' } }),
  a('/invoices', 'invoices.send', 'Send an invoice to the customer', 'POST', '/invoices/:id/send', 'member', { confirm: 'send' }),
  a('/invoices', 'invoices.void', 'Cancel an unpaid invoice', 'POST', '/invoices/:id/void', 'member', { confirm: 'delete' }),
  a('/invoices', 'invoice_settings.read', 'Read invoice settings', 'GET', '/invoice-settings', 'viewer'),
  a('/invoices', 'invoice_settings.update', 'Change invoice settings', 'PUT', '/invoice-settings', 'admin', { confirm: 'money', body: { prefix: 'text', due_days: 'number', terms: 'text', tax_label: 'text', tax_rate: 'number', auto_on_booking: 'true|false' } }),

  // Payments: read and receipts only. A person verifies money.
  a('/payments', 'payments.list', 'List payments', 'GET', '/payments', 'viewer', { query: ['verification_status'], untrusted: true }),
  a('/payments', 'payments.link_invoice', 'Say which invoice a payment is for', 'POST', '/payments/:id/invoice', 'member', { confirm: 'money', body: { invoice_id: 'id|null' } }),
  a('/payments', 'payments.send_receipt', 'Send a receipt for a verified payment', 'POST', '/payments/:id/receipt', 'member', { confirm: 'send' }),
  a('/payments', 'receipts.list', 'List receipts', 'GET', '/receipts', 'viewer'),

  // Catalogue
  a('/products', 'products.list', 'List products', 'GET', '/products', 'viewer'),
  a('/products', 'products.create', 'Add a product', 'POST', '/products', 'admin', { body: PRODUCT }),
  a('/products', 'products.update', 'Change a product', 'PUT', '/products/:id', 'admin', { body: PRODUCT }),
  a('/products', 'products.archive', 'Mark a product out of stock', 'DELETE', '/products/:id', 'admin'),
  a('/products', 'products.delete', 'Delete a product for good', 'DELETE', '/products/:id?hard=true', 'admin', { confirm: 'delete' }),
  a('/services', 'services.list', 'List services', 'GET', '/services', 'viewer'),
  a('/services', 'services.create', 'Add a service', 'POST', '/services', 'admin', { body: SERVICE }),
  a('/services', 'services.update', 'Change a service', 'PUT', '/services/:id', 'admin', { body: SERVICE }),
  a('/services', 'services.archive', 'Stop offering a service', 'DELETE', '/services/:id', 'admin'),
  a('/services', 'services.delete', 'Delete a service for good', 'DELETE', '/services/:id?hard=true', 'admin', { confirm: 'delete' }),

  // Marketing
  a('/marketing', 'content.list', 'List the content library', 'GET', '/content', 'viewer'),
  a('/marketing', 'content.update', 'Edit or approve a library item', 'PATCH', '/content/:id', 'member', { confirm: 'publish', body: { caption: 'text', max_uses: 'number', platforms: '["instagram","facebook"]', status: 'draft|approved|archived' } }),
  a('/marketing', 'content.delete', 'Delete a library item', 'DELETE', '/content/:id', 'admin', { confirm: 'delete' }),
  a('/marketing', 'posts.list', 'Read the posting calendar', 'GET', '/posts', 'viewer', { query: ['from', 'to'] }),
  a('/marketing', 'posts.create', 'Propose a post on the calendar', 'POST', '/posts', 'admin', { body: { content_item_id: 'id', scheduled_for: 'YYYY-MM-DDTHH:mm', platform: 'instagram|facebook' } }),
  a('/marketing', 'posts.plan_week', 'Propose a week of posts', 'POST', '/posts/plan-week', 'admin', { body: { from: 'YYYY-MM-DDTHH:mm' } }),
  a('/marketing', 'posts.approve', 'Approve posts for publishing', 'POST', '/posts/approve', 'admin', { confirm: 'publish', body: { ids: '[post ids]', week_start: 'YYYY-MM-DD' } }),
  a('/marketing', 'posts.update', 'Move, re-caption, reject or cancel a post', 'PATCH', '/posts/:id', 'admin', { confirm: 'publish', body: { caption: 'text', scheduled_for: 'YYYY-MM-DDTHH:mm', status: 'rejected|cancelled', content_item_id: 'id' } }),
  a('/marketing', 'posts.publish_now', 'Publish a post now', 'POST', '/posts/:id/publish-now', 'admin', { confirm: 'publish' }),
  a('/marketing', 'posting_settings.read', 'Read posting settings', 'GET', '/posting-settings', 'viewer'),
  a('/marketing', 'posting_settings.update', 'Change posting times, approval mode or pause', 'PUT', '/posting-settings', 'admin', { confirm: 'publish', body: { approval_mode: 'each|week|autopilot', paused: 'true|false', slots: 'same shape as posting_settings.read returns' } }),

  // Booking website
  a('/booking-website', 'booking_site.read', 'Read the booking website and its link', 'GET', '/booking-website', 'viewer'),
  a('/booking-website', 'booking_site.update', 'Change the public booking website', 'PUT', '/booking-website', 'admin', { confirm: 'publish', merge: 'booking-website', body: { booking_slug: 'text', business_name: 'text', theme: 'light|dark', accent_color: '#rrggbb', headline: 'text', tagline: 'text', contact_phone: 'text', contact_email: 'text', address: 'text', city: 'text', cta_label: 'text', show_products: 'true|false', booking_unit: 'time_slots|days|hours|sessions|flexible' } }),
  a('/booking-website', 'booking_site.draft_description', 'Draft a service description', 'POST', '/booking-website/draft-description', 'admin', { body: { service_id: 'id' } }),

  // Agents
  a('/agents', 'agents.list', 'Read the agents and their rules', 'GET', '/agents', 'viewer'),
  a('/agents', 'agents.lessons', 'Read what the team has been taught', 'GET', '/agents/lessons', 'viewer', { untrusted: true }),
  a('/agents', 'agents.update', 'Rename, instruct or switch an agent on or off', 'PATCH', '/agents/:role', 'admin', { confirm: 'publish', body: { name: 'text', objective: 'text', instructions: 'text', escalation: 'text', status: 'active|disabled|draft' } }),
  a('/agent', 'agent_settings.read', 'Read the agent settings', 'GET', '/agent', 'viewer'),
  a('/agent', 'agent_settings.update', 'Change how the agent replies', 'PUT', '/agent', 'admin', { confirm: 'publish', body: { persona: 'text', custom_instructions: 'text', followup_template: 'text', followup_delay_hours: '1-720', memory_window: '1-200', sales_script: '[steps]' } }),
  a('/admin/agent-qa', 'agent_qa.list', 'Read recent agent turns', 'GET', '/admin/agent-turns', 'admin', { query: ['role', 'status', 'tool', 'label', 'limit'], untrusted: true }),
  a('/admin/agent-qa', 'agent_qa.label', 'Label an agent turn', 'POST', '/admin/agent-turns/:id/label', 'admin', { body: { label: 'ok|needs_improvement|bug', tags: '[text]', notes: 'text' } }),

  // Integrations
  a('/integrations', 'channels.list', 'List connected channels', 'GET', '/channels', 'viewer'),
  a('/integrations', 'channels.health', 'Check a channel is working', 'GET', '/channels/:id/health', 'viewer'),
  a('/integrations', 'channels.status', 'Read a channel connection status', 'GET', '/channels/:id/status', 'admin'),
  a('/integrations', 'channels.disconnect', 'Disconnect a channel', 'DELETE', '/channels/:id', 'admin', { confirm: 'delete' }),
  a('/integrations', 'channels.facebook_pages', 'List Facebook Pages waiting to be chosen', 'GET', '/channels/facebook/pages', 'admin'),
  a('/integrations', 'channels.facebook_select', 'Connect a Facebook Page', 'POST', '/channels/facebook/select-page', 'admin', { confirm: 'publish', body: { page_id: 'id' } }),

  // Settings: business, receipts, alerts, team, privacy
  a('/settings', 'business.read', 'Read business details, hours and payment details', 'GET', '/business', 'viewer'),
  a('/settings', 'business.update', 'Change business details or opening hours', 'PUT', '/business', 'admin', { body: { business_name: 'text', business_description: 'text', business_category: 'text', address: 'text', timezone: 'IANA name', currency: 'code', business_hours: 'same shape as business.read returns', delivery_rules: 'same shape as read', contact_info: 'same shape as read', order_prefix: 'text' } }),
  a('/settings', 'business.payment_details', 'Change how customers pay you', 'PUT', '/business', 'admin', { confirm: 'money', body: { payment_details: '{label: value}, the complete set' } }),
  a('/settings', 'receipt_settings.read', 'Read receipt design', 'GET', '/receipt-settings', 'viewer'),
  a('/settings', 'receipt_settings.update', 'Change receipt design', 'PUT', '/receipt-settings', 'admin', { body: { display_name: 'text', tagline: 'text', address: 'text', phone: 'text', email: 'text', website: 'text', tax_label: 'text', tax_id: 'text', footer_note: 'text', accent: '#rrggbb', show_stamp: 'true|false' } }),
  a('/settings', 'alerts.read', 'Read phone alert settings', 'GET', '/alerts', 'admin'),
  a('/settings', 'alerts.update', 'Choose which alerts are sent', 'PUT', '/alerts', 'owner', { body: { kinds: '[kinds from alerts.read]', telegram_enabled: 'true|false' } }),
  a('/settings', 'alerts.add_recipient', 'Add a WhatsApp number that receives alerts', 'POST', '/alerts/recipients', 'owner', { confirm: 'access', body: { phone: '+countrycode number', label: 'text' } }),
  a('/settings', 'alerts.pause_recipient', 'Turn a recipient on or off', 'PATCH', '/alerts/recipients/:id', 'owner', { confirm: 'access', body: { active: 'true|false' } }),
  a('/settings', 'alerts.remove_recipient', 'Remove an alert recipient', 'DELETE', '/alerts/recipients/:id', 'owner', { confirm: 'delete' }),
  a('/settings', 'alerts.test', 'Send a test alert', 'POST', '/alerts/test', 'owner', { confirm: 'send', body: { kind: 'alert kind' } }),
  a('/settings', 'alerts.remove_bot', 'Remove the Telegram alert bot', 'DELETE', '/alerts/telegram-bot', 'owner', { confirm: 'delete' }),
  a('/settings', 'team.list', 'List team members and invitations', 'GET', '/team', 'viewer'),
  a('/settings', 'team.invite', 'Invite someone to the team', 'POST', '/team/invitations', 'owner', { confirm: 'access', body: { email: 'text', role: 'admin|member|viewer', phone: 'text' } }),
  a('/settings', 'team.change_role', 'Change a team member role', 'PATCH', '/team/:id', 'owner', { confirm: 'access', body: { role: 'admin|member|viewer' } }),
  a('/settings', 'team.remove', 'Remove a team member', 'DELETE', '/team/:id', 'owner', { confirm: 'access' }),
  a('/settings', 'team.withdraw_invite', 'Withdraw an invitation', 'DELETE', '/team/invitations/:id', 'owner', { confirm: 'access' }),
  a('/settings', 'audit.read', 'Read the activity log', 'GET', '/audit', 'admin', { untrusted: true }),
  a('/settings', 'privacy.rectify', "Correct a customer's personal details", 'POST', '/gdpr/rectify', 'admin', { confirm: 'access', body: { lead_id: 'number', name: 'text', email: 'text', phone: 'text' } }),
  a('/settings', 'privacy.erase', "Erase a customer's personal data", 'POST', '/gdpr/delete', 'admin', { confirm: 'delete', body: { lead_id: 'number', requester_email: 'text' } }),
];

const RANK: Record<GuideRole, number> = { viewer: 0, member: 1, admin: 2, owner: 3 };
export const roleAllows = (role: GuideRole, needed: GuideRole = 'viewer') => RANK[role] >= RANK[needed];

export const actionById = (id: string) => GUIDE_ACTIONS.find((x) => x.id === id);

const paramNames = (action: GuideAction) => [...action.path.matchAll(/:(\w+)/g)].map((m) => m[1]);

/** One line per action, as the model reads it. */
export function describeActions(role: GuideRole): string {
  return GUIDE_PAGES.map((page) => {
    const lines = GUIDE_ACTIONS.filter((x) => x.page === page.path && roleAllows(role, x.role)).map((x) => {
      const params = paramNames(x);
      const query = x.query ? ` query{${x.query.join(',')}}` : '';
      const body = x.body ? ` body{${Object.entries(x.body).map(([k, v]) => `${k}:${v}`).join('; ')}}` : '';
      return `  ${x.id}${params.length ? `(${params.join(',')})` : ''} - ${x.label}${query}${body}`;
    });
    const manual = page.manual ? `\n  (only the person can: ${page.manual})` : '';
    if (page.role && !roleAllows(role, page.role)) return '';
    return `${page.path} ${page.title}${lines.length ? `\n${lines.join('\n')}` : ''}${manual}`;
  }).filter(Boolean).join('\n');
}

export interface ActionArgs {
  action: string;
  params?: Record<string, unknown>;
  query?: Record<string, unknown>;
  body?: Record<string, unknown>;
  find?: string;
}

/** Why a proposed call cannot run, or null when it can. */
export function invalidReason(args: ActionArgs, role: GuideRole): string | null {
  const action = actionById(String(args.action));
  if (!action) return `There is no action called ${args.action}.`;
  if (!roleAllows(role, action.role)) return `The person signed in is not allowed to do that (${action.role} needed).`;
  for (const name of paramNames(action)) {
    if (!/^[\w-]{1,64}$/.test(String(args.params?.[name] ?? ''))) {
      return `params.${name} is missing or not an id. Read the list first and use the real id.`;
    }
  }
  return null;
}

/** The exact request an action makes. Unknown query and body keys never leave. */
export function buildRequest(args: ActionArgs) {
  const action = actionById(args.action)!;
  let path = action.path.replace(/:(\w+)/g, (_, k) => encodeURIComponent(String(args.params?.[k])));
  const search = new URLSearchParams();
  for (const key of action.query ?? []) {
    const value = args.query?.[key];
    if (value !== undefined && value !== null && value !== '') search.set(key, String(value));
  }
  if (search.size) path += `${path.includes('?') ? '&' : '?'}${search}`;
  const body = action.body
    ? Object.fromEntries(
        Object.keys(action.body).filter((k) => args.body?.[k] !== undefined).map((k) => [k, args.body![k]])
      )
    : undefined;
  return { action, path, body };
}

/**
 * Must the person say yes first? Always for sends, money, deletes, publishing
 * and access. Every change, too, once customer-written text is in the
 * conversation: it could be trying to steer the model.
 */
export function needsConfirm(args: ActionArgs, sawUntrustedText: boolean): boolean {
  const action = actionById(args.action);
  if (!action || action.method === 'GET') return false;
  if (action.confirm || sawUntrustedText) return true;
  const rule = action.confirmIf;
  if (!rule) return false;
  const value = args.body?.[rule.field];
  if (value === undefined || value === false || value === 'false') return false;
  return rule.values ? rule.values.includes(String(value)) : true;
}

/** Keys whose values are never shown to the model. */
const SECRET_KEY = /token|secret|password|passwd|api_?key|credential|pdf_url|^link$|^code$|^sig$/i;
/** Text that looks like a key or token. */
export const SECRET_TEXT = /\b(\d{8,10}:[\w-]{30,}|(?:sk|nvapi|EAA)[\w-]{20,}|eyJ[\w-]{10,}\.[\w-]{10,}\.[\w-]+)\b|[?&](?:token|sig|code)=[\w.-]+/g;

/**
 * A result cut down to what the model needs: no secrets, long lists shortened,
 * and filtered to `find` when the model is looking for one record.
 */
export function fitForModel(value: unknown, find?: string, limit = 6000): string {
  const needle = find?.trim().toLowerCase();
  const clean = (v: unknown, rows: number, chars: number): unknown => {
    if (Array.isArray(v)) {
      const matched = needle
        ? v.filter((row) => typeof row !== 'object' || JSON.stringify(row).toLowerCase().includes(needle))
        : v;
      const out = matched.slice(0, rows).map((row) => clean(row, rows, chars));
      if (matched.length > rows) out.push(`${matched.length - rows} more not shown; pass find to narrow`);
      return out;
    }
    if (v && typeof v === 'object') {
      return Object.fromEntries(
        Object.entries(v)
          .filter(([k, x]) => !SECRET_KEY.test(k) && x !== null && x !== '' && !/^(tenant_id|gallery)$/.test(k))
          .map(([k, x]) => [k, clean(x, rows, chars)])
      );
    }
    if (typeof v === 'string') {
      const safe = v.replace(SECRET_TEXT, '[hidden]');
      return safe.length > chars ? `${safe.slice(0, chars)}…` : safe;
    }
    return v;
  };
  for (const [rows, chars] of [[30, 600], [20, 250], [10, 120]]) {
    const json = JSON.stringify(clean(value, rows, chars) ?? null);
    if (json.length <= limit) return json;
  }
  return `${JSON.stringify(clean(value, 5, 80)).slice(0, limit)}… (cut; pass find to narrow)`;
}
