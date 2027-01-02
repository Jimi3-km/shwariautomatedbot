import { request, qs, getSupabase } from './client';
import type {
  Me, TenantUser, TeamInvitation, ActivityEvent, Tenant, Overview, Analytics, Onboarding,
  Conversation, ConversationDetail, ConversationMessage,
  Lead, LeadDetail, LeadStage, Product, Order, OrderStatus,
  Payment, AgentSettings, Channel, VerificationStatus, ChannelType,
  ChannelProviderInfo, ProviderId, ConnectStart, ConnectedChannel, ChannelHealth,
  OnboardingState, LaunchResult, AgentTone, SetupStatus,
  ShwariStatus, ShwariMessage, ShwariReply, PairingCode, LinkedAdmin, AgentActivity,
  Appointment, AppointmentStatus, SupportTicket, TicketStatus, TicketPriority,
  FollowUp, FollowUpStatus, AttentionReport,
  AgentConfig, AgentLesson, AgentRole, AgentStatus, Service, ServiceInput,
  ContentItem, ContentStatus, ScheduledPost, PostingSettings, PostingStatus, WeekPlan,
  FacebookPageChoice, PostPlatform, IgSong, IgSongResult,
} from '../../types';

export * from './client';

// ---------------------------------------------------------------------------
// Account
// ---------------------------------------------------------------------------
export const getMe = () => request<Me>('/me');

export const bootstrapTenant = (body: { business_name: string; agent_name?: string; currency?: string; timezone?: string }) =>
  request<{ tenant_id: string; role: string; created: boolean }>('/bootstrap', { method: 'POST', body });

export const getTeam = () => request<{ members: TenantUser[]; invitations: TeamInvitation[] }>('/team');

/** The session of a platform admin who belongs to no business. */
export const getPlatformMe = () => request<Me>('/platform/me');

export const inviteTeamMember = (email: string, role: string, phone?: string) =>
  request<{
    invitation: TeamInvitation; link: string; emailed: boolean;
    whatsapp: { sent: boolean; reason?: string } | null;
  }>('/team/invitations', { method: 'POST', body: { email, role, ...(phone ? { phone } : {}) } });

export const withdrawInvitation = (id: string) =>
  request<{ ok: boolean }>(`/team/invitations/${id}`, { method: 'DELETE' });

export const removeTeamMember = (id: string) =>
  request<{ ok: boolean }>(`/team/${id}`, { method: 'DELETE' });

export const getActivityLog = () => request<{ events: ActivityEvent[] }>('/audit');

/** What an invitation is for. Works before signing in. */
export const lookUpInvitation = (token: string) =>
  request<{ business_name: string; role: string; role_label: string; email: string }>(`/invitations/${token}`);

export const acceptInvitation = (token: string) =>
  request<{ tenant_id: string; role: string }>(`/invitations/${token}/accept`, { method: 'POST' });

// ---------------------------------------------------------------------------
// Platform console (platform admins only)
// ---------------------------------------------------------------------------
export interface PlatformBusiness {
  id: string;
  business_name: string;
  slug: string;
  status: string;
  agents_paused: boolean;
  status_reason: string | null;
  business_category: string | null;
  created_at: string;
  approved_at: string | null;
  onboarding_completed_at: string | null;
  owners: string[];
  people: number;
  channels: Array<{ type: string; name: string | null; status: string }>;
  conversations_7d: number;
  last_message_at: string | null;
  payments_waiting: number;
  open_alerts: number;
}

export interface PlatformAlert {
  id: number;
  kind: string;
  tenant_id: string | null;
  summary: string;
  detail: string | null;
  seen_count: number;
  created_at: string;
  last_seen_at: string;
}

export const getPlatformOverview = () =>
  request<{
    businesses: PlatformBusiness[];
    alerts: PlatformAlert[];
    totals: { businesses: number; pending: number; live: number; suspended: number };
  }>('/platform/overview');

export const setBusinessStatus = (id: string, status: 'active' | 'suspended', reason?: string) =>
  request<{ id: string; status: string }>(`/platform/tenants/${id}/status`, { method: 'POST', body: { status, reason } });

export const setBusinessAgentsPaused = (id: string, paused: boolean) =>
  request<{ id: string; agents_paused: boolean }>(`/platform/tenants/${id}/agents`, { method: 'POST', body: { paused } });

export interface EmailCheckItem {
  id: string;
  label: string;
  ok: boolean | null;
  detail: string;
  fix?: string;
}

export const getEmailCheck = () =>
  request<{
    checks: EmailCheckItem[];
    sender: { name: string; email: string };
    recent: Array<{ at: string; kind: string; recipient: string; ok: boolean; error: string | null }>;
    events: Array<{ at: string; event: string; to: string; reason: string | null; subject: string | null }>;
  }>('/platform/email-check');

export const sendTestEmail = () =>
  request<{ accepted: boolean; to: string; from: string; error: string | null }>('/platform/email-test', { method: 'POST' });

export interface ConnectAttempt {
  id: number;
  business_name: string | null;
  provider: string;
  start_device: string;
  start_browser: string;
  return_device: string | null;
  return_browser: string | null;
  outcome: string;
  detail: string | null;
  started_at: string;
  finished_at: string | null;
}

/** Recent attempts to connect a channel, for diagnosing "it didn't work on my phone". */
export const getConnectAttempts = () => request<{ attempts: ConnectAttempt[] }>('/platform/connect-attempts');

export const resolvePlatformAlert = (id: number) =>
  request<{ ok: boolean }>(`/platform/alerts/${id}/resolve`, { method: 'POST' });

export const updateTeamMember = (id: string, role: string) =>
  request<TenantUser>(`/team/${id}`, { method: 'PATCH', body: { role } });

// ---------------------------------------------------------------------------
// Dashboard
// ---------------------------------------------------------------------------
export const getOverview = () => request<Overview>('/overview');

/** What is new on each page, for the numbered dots in the menu. */
export interface ActivityCounts {
  orders: number; leads: number; appointments: number; support: number;
  inbox: number; payments: number; marketing: number; invoices: number; platform: number;
}

export const getActivity = (since: Partial<Record<'orders' | 'leads' | 'appointments' | 'support', string>>) =>
  request<ActivityCounts>(`/activity${qs(since)}`);
export const getAnalytics = (days = 30) => request<Analytics>(`/analytics${qs({ days })}`);
export const getOnboarding = () => request<Onboarding>('/onboarding');

// ---------------------------------------------------------------------------
// Inbox
// ---------------------------------------------------------------------------
export interface ConversationFilters {
  search?: string;
  channel_type?: ChannelType | '';
  status?: 'open' | 'closed' | '';
  handled_by?: 'ai' | 'human' | '';
  unread?: boolean;
  limit?: number;
  offset?: number;
}

export const getConversations = (f: ConversationFilters = {}, signal?: AbortSignal) =>
  request<{ conversations: Conversation[]; total: number; limit: number; offset: number }>(
    `/conversations${qs({ ...f, unread: f.unread ? 'true' : undefined })}`,
    { signal }
  );

export const getConversation = (id: string) => request<ConversationDetail>(`/conversations/${id}`);

export const markConversationRead = (id: string) =>
  request<{ id: string; unread_count: number }>(`/conversations/${id}/read`, { method: 'POST' });

/**
 * Hand a conversation between the AI and a human. The backend flag is the
 * source of truth: n8n reads conversations.ai_enabled before generating any
 * reply, so this is not a cosmetic toggle.
 */
export const setConversationTakeover = (id: string, aiEnabled: boolean) =>
  request<{ id: string; ai_enabled: boolean; assigned_to: string | null }>(
    `/conversations/${id}/takeover`, { method: 'POST', body: { ai_enabled: aiEnabled } }
  );

export const sendMessage = (id: string, body: string) =>
  request<ConversationMessage>(`/conversations/${id}/reply`, { method: 'POST', body: { body } });

// ---------------------------------------------------------------------------
// Leads
// ---------------------------------------------------------------------------
export interface LeadFilters {
  stage?: LeadStage | '';
  channel_type?: ChannelType | '';
  search?: string;
  limit?: number;
}

export const getLeads = (f: LeadFilters = {}, signal?: AbortSignal) =>
  request<{ leads: Lead[] }>(`/leads${qs(f)}`, { signal });

export const getLeadStages = () => request<{ stages: LeadStage[] }>('/leads/stages');
export const getLead = (id: number | string) => request<LeadDetail>(`/leads/${id}`);

export const updateLead = (id: number | string, body: Partial<Lead>) =>
  request<Lead>(`/leads/${id}`, { method: 'PATCH', body });

// ---------------------------------------------------------------------------
// Products
// ---------------------------------------------------------------------------
export interface ProductInput {
  name: string;
  sku?: string | null;
  description?: string | null;
  price?: number | null;
  currency?: string;
  variant?: Record<string, unknown>;
  payment_options?: Record<string, unknown>;
  in_stock?: boolean;
  image_url?: string | null;
  video_url?: string | null;
  gallery?: Array<{ url: string; kind: 'image' | 'video' }>;
}

export const getProducts = () => request<{ products: Product[] }>('/products');
export const createProduct = (body: ProductInput) => request<Product>('/products', { method: 'POST', body });
export const updateProduct = (id: string, body: ProductInput) => request<Product>(`/products/${id}`, { method: 'PUT', body });
export const archiveProduct = (id: string) => request<{ archived: boolean }>(`/products/${id}`, { method: 'DELETE' });
export const deleteProduct = (id: string) => request<{ deleted: boolean }>(`/products/${id}?hard=true`, { method: 'DELETE' });

// ---------------------------------------------------------------------------
// Orders
// ---------------------------------------------------------------------------
export const getOrders = (status?: OrderStatus | '') =>
  request<{ orders: Order[] }>(`/orders${qs({ status })}`);

export const updateOrder = (id: string, body: { status?: OrderStatus; delivery_location?: string }) =>
  request<Order>(`/orders/${id}`, { method: 'PATCH', body });

// ---------------------------------------------------------------------------
// Payments
// ---------------------------------------------------------------------------
export const getPayments = (verification_status?: VerificationStatus | '') =>
  request<{ payments: Payment[] }>(`/payments${qs({ verification_status })}`);

/**
 * Verification always goes through the API, which stamps verified_by from the
 * session. The browser cannot mark a payment verified directly: a database
 * trigger rejects any verified row without a real staff user of the tenant.
 */
export const verifyPayment = (id: string, decision: 'verified' | 'rejected', reason?: string) =>
  request<Payment & { customer_notified?: boolean; receipt_emailed?: boolean; receipt_image?: boolean; customer_notice_reason?: string }>(
    `/payments/${id}/verify`, { method: 'POST', body: { decision, reason } }
  );

export interface ReceiptPreview { order_ref: string | null; recipient: string | null; html: string }

export const getReceipt = (id: string) => request<ReceiptPreview>(`/payments/${id}/receipt`);

export const sendReceipt = (id: string) =>
  request<ReceiptPreview & {
    delivery: { sent: boolean; in_chat: boolean; as_photo: boolean; emailed: boolean; reason?: string };
  }>(`/payments/${id}/receipt`, { method: 'POST' });

// ---------------------------------------------------------------------------
// AI agent
// ---------------------------------------------------------------------------
export const getAgentSettings = () => request<{ agent: AgentSettings | null }>('/agent');
export const updateAgentSettings = (body: Partial<AgentSettings>) =>
  request<AgentSettings>('/agent', { method: 'PUT', body });

// ---------------------------------------------------------------------------
// Business settings
// ---------------------------------------------------------------------------
export const getBusiness = () => request<{ business: Tenant }>('/business');
export const updateBusiness = (body: Partial<Tenant>) => request<Tenant>('/business', { method: 'PUT', body });

// ---------------------------------------------------------------------------
// Prepaid credit with Shwari
// ---------------------------------------------------------------------------
export const getBilling = () => request<{
  enabled: boolean;
  currency: string;
  limits: { min: number; max: number };
  balance: number;
  started_at: string | null;
  fee: number;
  cap: number;
  entries: Array<{ id: number; kind: string; amount: number; currency: string; note: string | null; created_at: string }>;
}>('/billing');
export const startTopup = (amount: number) =>
  request<{ reference: string; url: string }>('/billing/topups', { method: 'POST', body: { amount } });
export const checkTopup = (reference: string) =>
  request<{ status: 'paid' | 'pending' | 'review' }>(`/billing/topups/${encodeURIComponent(reference)}/check`, { method: 'POST' });

export const acceptPricing = () => request<{ ok: true }>('/billing/accept', { method: 'POST' });
export const getCollection = () =>
  request<{
    available: boolean; currency: string; business_name: string;
    connected: boolean; bank_name: string | null; last4: string | null;
  }>('/collection');
export const getPayoutBanks = () => request<{ banks: Array<{ code: string; name: string }> }>('/collection/banks');
export const connectCollection = (body: { business_name: string; bank_code: string; account_number: string }) =>
  request<{ ok: true }>('/collection', { method: 'PUT', body });
export const disconnectCollection = () => request<{ ok: true }>('/collection', { method: 'DELETE' });

export const getDaraja = () =>
  request<{ connected: boolean; environment: string | null; kind: string | null; number: string | null }>('/collection/daraja');
export const connectDaraja = (body: Record<string, string>) =>
  request<{ ok: true }>('/collection/daraja', { method: 'PUT', body });
export const disconnectDaraja = () => request<{ ok: true }>('/collection/daraja', { method: 'DELETE' });

// ---------------------------------------------------------------------------
// Integrations
// ---------------------------------------------------------------------------
export const getChannels = () => request<{ channels: Channel[] }>('/channels');

export const getChannelStatus = (id: string) =>
  request<{
    status: string;
    webhook?: { configured: boolean; matches_expected: boolean; pending_update_count: number; last_error_message: string | null };
    health?: { healthy: boolean; summary: string; needs_reconnect: boolean };
  }>(`/channels/${id}/status`);

export const disconnectChannel = (id: string) =>
  request<{ disconnected: boolean }>(`/channels/${id}`, { method: 'DELETE' });

export const getChannelProviders = () =>
  request<{ providers: ChannelProviderInfo[] }>('/channels/providers');

/**
 * Start a connection. OAuth providers answer with a URL to navigate to;
 * credential providers answer with the fields to collect.
 */
export const startChannelConnect = (provider: ProviderId) =>
  request<ConnectStart>(`/channels/${provider}/connect`, { method: 'POST', body: {} });

/** Finish a credential connection. Values are posted once and never returned. */
export const submitChannelCredentials = (provider: ProviderId, values: Record<string, string>) =>
  request<{ account: ConnectedChannel }>(`/channels/${provider}/credentials`, {
    method: 'POST', body: values,
  });

/**
 * The Facebook Pages waiting to be chosen from after signing in with Facebook.
 * Names and ids only; empty when there is no choice to make, or it expired.
 */
export const getFacebookPages = () =>
  request<{ pages: FacebookPageChoice[] }>('/channels/facebook/pages');

/** Connect one of those Pages to this business. */
export const selectFacebookPage = (pageId: string) =>
  request<{ account: ConnectedChannel }>('/channels/facebook/select-page', {
    method: 'POST', body: { page_id: pageId },
  });

export const getChannelHealth = (channelId: string) =>
  request<ChannelHealth>(`/channels/${channelId}/health`);

// ---------------------------------------------------------------------------
// Setup wizard
// ---------------------------------------------------------------------------
export const getOnboardingState = () => request<OnboardingState>('/onboarding/state');

export interface AppNotification {
  id: string;
  kind: 'new_order' | 'payment_claim' | 'payment_verified' | 'needs_human'
    | 'posts_to_approve' | 'post_published' | 'post_failed'
    | 'invoice_paid' | 'invoice_overdue' | 'new_booking'
    | 'new_lead' | 'library_low' | 'channel_down' | 'agent_failed' | 'delivery_failed';
  title: string;
  body: string;
  link: string | null;
  read_at: string | null;
  created_at: string;
}

// ---------------------------------------------------------------------------
// Alerts to the owner's phone
// ---------------------------------------------------------------------------
export interface AlertRecipient {
  id: string;
  channel: 'whatsapp' | 'telegram';
  address: string;
  label: string | null;
  active: boolean;
  last_sent_at: string | null;
  last_error: string | null;
}

export interface AlertDelivery {
  channel: 'whatsapp' | 'telegram' | 'email' | 'push';
  to: string;
  ok: boolean;
  pending?: boolean;
  reason?: string;
}

export interface AlertsConfig {
  kinds: string[];
  all_kinds: string[];
  email_enabled: boolean;
  telegram_enabled: boolean;
  recipients: AlertRecipient[];
  whatsapp: { connected: boolean; number: string | null; template: string | null };
  telegram: { connected: boolean; linked_chats: number; bot: { username: string | null; name: string | null } | null };
}

/** Set the bot that sends alerts. The token is checked and stored by the server; it is never read back. */
export const setAlertTelegramBot = (token: string) =>
  request<{ bot: { username: string | null; name: string | null } }>('/alerts/telegram-bot', { method: 'PUT', body: { token } });

export const removeAlertTelegramBot = () =>
  request<{ ok: boolean }>('/alerts/telegram-bot', { method: 'DELETE' });

export const startAlertTelegramLink = () =>
  request<{ url: string; code: string }>('/alerts/telegram-bot/link', { method: 'POST' });

export const confirmAlertTelegramLink = () =>
  request<{ added: string[] }>('/alerts/telegram-bot/confirm', { method: 'POST' });

export const getAlerts = () => request<AlertsConfig>('/alerts');

export const updateAlerts = (body: { kinds?: string[]; telegram_enabled?: boolean; email_enabled?: boolean }) =>
  request<{ kinds: string[]; telegram: boolean }>('/alerts', { method: 'PUT', body });

export const addAlertRecipient = (phone: string, label: string) =>
  request<AlertRecipient>('/alerts/recipients', { method: 'POST', body: { phone, label } });

export const setAlertRecipientActive = (id: string, active: boolean) =>
  request<AlertRecipient>(`/alerts/recipients/${id}`, { method: 'PATCH', body: { active } });

export const removeAlertRecipient = (id: string) =>
  request<{ ok: boolean }>(`/alerts/recipients/${id}`, { method: 'DELETE' });

export const sendTestAlert = (kind?: string) =>
  request<{ results: AlertDelivery[] }>('/alerts/test', { method: 'POST', body: kind ? { kind } : {} });

// ---------------------------------------------------------------------------
// Invoices
// ---------------------------------------------------------------------------
export interface Invoice {
  id: string;
  invoice_no: string;
  lead_id: number | null;
  customer_name: string | null;
  customer_email: string | null;
  customer_phone: string | null;
  items: Array<{ name: string; qty: number; price: number }>;
  subtotal: number;
  discount: number;
  tax_label: string | null;
  tax_rate: number;
  tax_amount: number;
  total: number;
  currency: string;
  status: 'draft' | 'sent' | 'paid' | 'void';
  /** As shown: a sent invoice past its due date reads as overdue. */
  display_status: 'draft' | 'sent' | 'overdue' | 'paid' | 'void';
  issue_date: string;
  due_date: string | null;
  notes: string | null;
  sent_at: string | null;
  sent_via: string | null;
  paid_at: string | null;
  pdf_url: string | null;
  created_at: string;
}

export interface InvoiceDelivery {
  sent: boolean;
  chat: { sent: boolean; channel?: string; file?: boolean; reason?: string };
  email: { sent: boolean; reason?: string };
}

export interface InvoiceSettings {
  prefix: string;
  due_days: number;
  terms: string | null;
  tax_label: string | null;
  tax_rate: number;
  auto_on_booking: boolean;
}

export const getInvoices = (filters: { status?: string; search?: string } = {}) =>
  request<{
    invoices: Invoice[];
    total: number;
    summary: { outstanding: number; outstanding_count: number; overdue: number; overdue_count: number; paid_this_month: number };
  }>(`/invoices${qs(filters)}`);

export const getInvoiceOptions = () =>
  request<{
    customers: Array<{ id: number; customer_name: string; email: string | null; phone: string | null; channel_type: string | null }>;
    catalogue: Array<{ name: string; price: number | null; kind: 'service' | 'product' }>;
    settings: InvoiceSettings;
    currency: string;
  }>('/invoices/options');

export const createInvoice = (body: {
  lead_id: number | null; customer_name?: string; customer_email?: string;
  items: Array<{ name: string; qty: number; price: number }>;
  discount?: number; due_date?: string; notes?: string; send?: boolean;
}) => request<{ invoice: Invoice; delivery: InvoiceDelivery | null }>('/invoices', { method: 'POST', body });

export const sendInvoice = (id: string) =>
  request<{ invoice: Invoice; delivery: InvoiceDelivery }>(`/invoices/${id}/send`, { method: 'POST' });

export const markInvoicePaid = (id: string, body: { method: string; reference?: string }) =>
  request<{ invoice: Invoice; payment_id: string }>(`/invoices/${id}/mark-paid`, { method: 'POST', body });

export const voidInvoice = (id: string) =>
  request<{ invoice: Invoice }>(`/invoices/${id}/void`, { method: 'POST' });

export const getInvoiceSettings = () => request<{ settings: InvoiceSettings }>('/invoice-settings');

export const updateInvoiceSettings = (body: Partial<InvoiceSettings>) =>
  request<{ settings: InvoiceSettings }>('/invoice-settings', { method: 'PUT', body });

// ---------------------------------------------------------------------------
// Receipt design
// ---------------------------------------------------------------------------
export interface ReceiptSettings {
  letterhead_url: string | null;
  logo_url: string | null;
  display_name: string | null;
  tagline: string | null;
  address: string | null;
  phone: string | null;
  email: string | null;
  website: string | null;
  tax_label: string | null;
  tax_id: string | null;
  footer_note: string | null;
  accent: string | null;
  show_stamp: boolean;
}

export interface ReceiptSettingsResponse {
  business_name?: string;
  /** What the owner has set. */
  settings: ReceiptSettings;
  /** What a receipt prints, with gaps filled from the business's own details. */
  effective: ReceiptSettings;
}

export const getReceiptSettings = () => request<ReceiptSettingsResponse>('/receipt-settings');

export const updateReceiptSettings = (body: Partial<ReceiptSettings>) =>
  request<ReceiptSettingsResponse>('/receipt-settings', { method: 'PUT', body });

export const uploadReceiptImage = (kind: 'logo' | 'letterhead', file: File) => {
  const form = new FormData();
  form.append('kind', kind);
  form.append('file', file);
  return request<ReceiptSettingsResponse>('/receipt-settings/image', { method: 'POST', body: form });
};

export const previewReceipt = (draft?: Partial<ReceiptSettings>) =>
  request<{ image: string }>('/receipt-settings/preview', { method: 'POST', body: draft ?? {} });

export const getNotifications = () =>
  request<{ notifications: AppNotification[]; unread: number }>('/notifications');

export const markNotificationsRead = (ids?: string[]) =>
  request<{ ok: boolean }>('/notifications/read', { method: 'POST', body: ids ? { ids } : {} });

/** Pop-ups on this device while the app is closed. */
export const getPushKey = () => request<{ key: string | null }>('/push/key');
export const savePushSubscription = (subscription: PushSubscriptionJSON) =>
  request<{ ok: boolean }>('/push/subscribe', { method: 'POST', body: { subscription } });
export const removePushSubscription = (endpoint: string) =>
  request<{ ok: boolean }>('/push/unsubscribe', { method: 'POST', body: { endpoint } });

/** Operator readiness. Admin-only; 403 for anyone else. */
export const getSetupStatus = () => request<SetupStatus>('/setup/status');

export interface MetaCheck {
  id: string;
  area: 'app' | 'instagram' | 'whatsapp' | 'facebook' | 'webhook';
  label: string;
  ok: boolean | null;
  detail: string;
  fix?: string;
  copy?: string;
  subscribe?: 'instagram' | 'whatsapp_business_account' | 'page';
}

/** Has the server switch on message delivery for one Meta product. Admin-only. */
export const subscribeMetaWebhook = (object: NonNullable<MetaCheck['subscribe']>) =>
  request<{ ok: boolean; message: string }>('/setup/meta-webhook', { method: 'POST', body: { object } });

/** Tests the server's Meta settings against Meta. Admin-only. */
export const getMetaCheck = () =>
  request<{ checks: MetaCheck[]; summary: { ok: number; failing: number; unknown: number } }>('/setup/meta-check');

export const createOnboardingBusiness = (body: {
  business_name: string;
  business_category?: string;
  timezone?: string;
  currency?: string;
}) => request<{ business_name: string; created: boolean }>('/onboarding/business', { method: 'POST', body });

export const getOnboardingChannels = (probe = false) =>
  request<{ providers: ChannelProviderInfo[]; connected: ConnectedChannel[] }>(
    `/onboarding/channels${qs({ probe: probe ? 1 : undefined })}`
  );

export const saveOnboardingAgent = (body: {
  sells: string;
  description?: string;
  tone: AgentTone;
  agent_name?: string;
  mpesa?: string;
}) => request<{ agent_name: string; configured: boolean }>('/onboarding/agent', { method: 'POST', body });

export const completeOnboarding = () =>
  request<LaunchResult>('/onboarding/complete', { method: 'POST', body: {} });

export const sendOnboardingTestMessage = (channelId: string, recipient: string) =>
  request<{ sent: boolean }>('/onboarding/test-message', {
    method: 'POST', body: { channel_id: channelId, recipient },
  });

// ---------------------------------------------------------------------------
// Shwari
// ---------------------------------------------------------------------------

/** Whether Shwari can run at all, plus the team and what it still needs to know. */
export const getShwariStatus = () => request<ShwariStatus>('/shwari/status');

export const getShwariHistory = () =>
  request<{ messages: ShwariMessage[] }>('/shwari/history');

/**
 * One turn. This is slow by nature — the agent reasons and calls tools — so
 * callers should show the message as sent rather than waiting in silence.
 */
export const sendToShwari = (message: string) =>
  request<ShwariReply>('/shwari/chat', { method: 'POST', body: { message } });

/** Returned once and never readable again. Admin-only. */
export const createPairingCode = () =>
  request<PairingCode>('/shwari/pairing-code', { method: 'POST', body: {} });

export const getLinkedAdmins = () => request<{ linked: LinkedAdmin[] }>('/shwari/linked');

export const unlinkAdmin = (id: string) =>
  request<{ removed: boolean }>(`/shwari/linked/${id}`, { method: 'DELETE' });

/** The audit trail: every tool an agent called, newest first. */
export const getAgentActivity = () =>
  request<{ activity: AgentActivity[] }>('/shwari/activity');

// ---------------------------------------------------------------------------
// Operations: appointments, tickets, follow-ups
// ---------------------------------------------------------------------------

export const getAppointments = (params: { status?: string; from?: string; to?: string } = {}) =>
  request<{ appointments: Appointment[] }>(`/appointments${qs(params)}`);

export const createAppointment = (body: {
  service_name: string;
  starts_at: string;
  duration_minutes?: number;
  customer_name?: string;
  notes?: string;
}) => request<Appointment>('/appointments', { method: 'POST', body });

export const updateAppointment = (
  id: string,
  body: { status?: AppointmentStatus; starts_at?: string; notes?: string }
) => request<Appointment>(`/appointments/${id}`, { method: 'PATCH', body });

export const getTickets = (status?: TicketStatus | '') =>
  request<{ tickets: SupportTicket[] }>(`/tickets${qs({ status })}`);

export const createTicket = (body: {
  subject: string; body?: string; priority?: TicketPriority; customer_name?: string;
}) => request<SupportTicket>('/tickets', { method: 'POST', body });

export const updateTicket = (
  id: string,
  body: { status?: TicketStatus; priority?: TicketPriority; resolution?: string; claim?: boolean }
) => request<SupportTicket>(`/tickets/${id}`, { method: 'PATCH', body });

/** Pending by default: what the AI is about to send, before it sends it. */
export const getFollowUps = (status?: FollowUpStatus | '') =>
  request<{ follow_ups: FollowUp[] }>(`/follow-ups${qs({ status })}`);

export const cancelFollowUp = (id: string) =>
  request<{ cancelled: boolean }>(`/follow-ups/${id}`, { method: 'DELETE' });

/** Proactive insight, available whether or not a model key is configured. */
export const getAttention = () => request<AttentionReport>('/shwari/attention');

// ---------------------------------------------------------------------------
// Agents, configured by hand
// ---------------------------------------------------------------------------

/** The six agents. Provisioned on first read; there is nothing to create. */
export const getAgents = () =>
  request<{ agents: AgentConfig[]; shared_rules?: string[] }>('/agents');

/** What the team has been taught. Empty, with available false, where lessons are not set up yet. */
export const getAgentLessons = () =>
  request<{ lessons: AgentLesson[]; available: boolean }>('/agents/lessons');

/**
 * Name, objective, instructions, escalation and status only. Capabilities are
 * not editable by anyone — the server rejects them outright — and the manager
 * is not editable at all.
 */
export const updateAgent = (
  role: AgentRole,
  body: { name?: string; objective?: string; instructions?: string; escalation?: string; status?: AgentStatus }
) => request<AgentConfig>(`/agents/${role}`, { method: 'PATCH', body });

// ---------------------------------------------------------------------------
// Services
// ---------------------------------------------------------------------------
// The same rows the agents read. A service added here is one the sales and
// booking agents can talk about immediately — there is no separate copy.

export const getServices = (activeOnly = false) =>
  request<{ services: Service[] }>(`/services${qs({ active: activeOnly ? 'true' : undefined })}`);

export const createService = (body: ServiceInput) =>
  request<Service>('/services', { method: 'POST', body });

/** Insert a new order row – used for public bookings. */
export const createBooking = (body: {
  service_id: string;
  logo_url?: string;
  customer_name: string;
  customer_email: string;
  customer_phone: string;
  appointment_date: string;
  status?: 'pending' | 'confirmed' | 'cancelled';
  notes?: string;
}) =>
  request<{ order: { id: string; created_at: string; status: string } }>(
    '/orders',
    { method: 'POST', body }
  );

export const updateService = (id: string, body: ServiceInput) =>
  request<Service>(`/services/${id}`, { method: 'PUT', body });

/** Switches it off; past appointments keep making sense. */
export const archiveService = (id: string) =>
  request<{ archived: boolean }>(`/services/${id}`, { method: 'DELETE' });

export const deleteService = (id: string) =>
  request<{ deleted: boolean }>(`/services/${id}?hard=true`, { method: 'DELETE' });

// ---------------------------------------------------------------------------
// Agent QA & Evaluation
// ---------------------------------------------------------------------------

export interface AgentTurnLabel {
  id: string;
  turn_event_id: number | string;
  tenant_id: string;
  labeled_by: string | null;
  label: 'ok' | 'needs_improvement' | 'bug';
  tags: string[];
  notes: string;
  created_at: string;
  updated_at: string;
}

export interface AgentTurnItem {
  id: number | string;
  tenant_id: string;
  agent_role: string;
  created_at: string;
  details: {
    model_profile?: string;
    model_name?: string | null;
    conversation_id?: string | null;
    channel_type?: string | null;
    input_preview?: string;
    tools_invoked?: string[];
    duration_ms?: number;
    status?: string;
    error?: string | null;
    reply_preview?: string | null;
  };
  label: AgentTurnLabel | null;
}

export interface AgentTurnFilters {
  tenant_id?: string;
  role?: string;
  channel_type?: string;
  model_profile?: string;
  status?: string;
  tool?: string;
  label?: string;
  start_date?: string;
  end_date?: string;
  limit?: number;
  offset?: number;
}

export const getAgentTurns = (filters: AgentTurnFilters = {}) =>
  request<{ turns: AgentTurnItem[]; total: number; limit: number; offset: number }>(
    `/admin/agent-turns${qs(filters)}`
  );

export const labelAgentTurn = (
  turnId: number | string,
  body: { label: 'ok' | 'needs_improvement' | 'bug'; tags?: string[]; notes?: string }
) =>
  request<{ ok: boolean; label: AgentTurnLabel }>(`/admin/agent-turns/${turnId}/label`, {
    method: 'POST',
    body,
  });


// ---------------------------------------------------------------------------
// Marketing: the content library and the posting calendar
// ---------------------------------------------------------------------------
export const getContent = () =>
  request<{ items: ContentItem[]; available: boolean }>('/content');

/**
 * Upload one photo or video, or several as a carousel. The files go straight to
 * storage on one-time addresses; the API then checks them and saves the item.
 */
export async function uploadContent(
  files: File[],
  details: {
    caption?: string; about?: string; product_id?: string; service_id?: string;
    max_uses?: number; status?: ContentStatus; platforms: PostPlatform[];
  }
): Promise<ContentItem> {
  const { uploads } = await request<{ uploads: Array<{ path?: string; token?: string; drive_url?: string }> }>(
    '/content/upload-urls', { method: 'POST', body: { files: files.map((f) => ({ type: f.type })) } }
  );
  const bucket = getSupabase().storage.from('post-media');
  const media = await Promise.all(uploads.map(async ({ path, token, drive_url }, i) => {
    // With Google Drive connected the file goes to Google, not to Shwari.
    if (drive_url) {
      const res = await fetch(drive_url, { method: 'PUT', headers: { 'content-type': files[i].type }, body: files[i] });
      if (!res.ok) throw new Error(`${files[i].name} could not be uploaded to Google Drive.`);
      const { id } = (await res.json()) as { id: string };
      const ext = files[i].type === 'video/mp4' ? 'mp4' : files[i].type === 'image/png' ? 'png' : 'jpg';
      return `drive:${id}.${ext}`;
    }
    const { error } = await bucket.uploadToSignedUrl(path!, token!, files[i], {
      contentType: files[i].type, cacheControl: '31536000',
    });
    if (error) throw new Error(`${files[i].name} could not be uploaded: ${error.message}`);
    return path!;
  }));
  return request<ContentItem>('/content', { method: 'POST', body: { ...details, media } });
}

export const updateContent = (
  id: string,
  body: {
    caption?: string; about?: string | null; product_id?: string | null; service_id?: string | null;
    max_uses?: number | null; status?: ContentStatus; platforms?: PostPlatform[];
  }
) => request<ContentItem>(`/content/${id}`, { method: 'PATCH', body });

export interface MusicTrack { id: string; name: string; url: string }

export const getMusic = () => request<{ tracks: MusicTrack[] }>('/music');

/** `rights` is the person's word that the business may use this music. */
export async function uploadTrack(file: File, rights: boolean): Promise<void> {
  const { path, token } = await request<{ path: string; token: string }>(
    '/music/upload-url', { method: 'POST', body: { name: file.name, type: file.type, rights } }
  );
  const { error } = await getSupabase().storage.from('post-media').uploadToSignedUrl(path, token, file, {
    contentType: file.type, cacheControl: '31536000',
  });
  if (error) throw new Error(`${file.name} could not be uploaded: ${error.message}`);
}

export const deleteTrack = (id: string) =>
  request<{ deleted: boolean }>(`/music/${encodeURIComponent(id)}`, { method: 'DELETE' });

/** Makes a new draft library item: the same photo or video, with the track in it. */
export const addMusicToContent = (id: string, body: { track: string; seconds?: number; keep_sound?: boolean }) =>
  request<ContentItem>(`/content/${id}/music`, { method: 'POST', body });

export const searchInstagramSongs = (q: string) =>
  request<{ songs: IgSongResult[] }>(`/instagram-audio${qs({ q })}`);

export const setInstagramSong = (id: string, song: IgSong | null) =>
  request<ContentItem>(`/content/${id}/song`, { method: 'PUT', body: { song } });

export const deleteContent = (id: string) =>
  request<{ deleted: boolean; archived: boolean }>(`/content/${id}`, { method: 'DELETE' });

/** `from` and `to` are wall-clock times in the business's timezone, e.g. 2026-11-23T00:00. */
export const getPosts = (from: string, to: string) =>
  request<{ posts: ScheduledPost[]; available: boolean }>(`/posts${qs({ from, to })}`);

export const planWeekPosts = (from?: string) =>
  request<WeekPlan>('/posts/plan-week', { method: 'POST', body: from ? { from } : {} });

export const approvePosts = (body: { ids?: string[]; week_start?: string }) =>
  request<{ approved: ScheduledPost[]; skipped: Array<{ id: string; why: string }>; approved_count: number }>(
    '/posts/approve', { method: 'POST', body }
  );

export const updatePost = (
  id: string,
  body: {
    caption?: string; scheduled_for?: string; status?: 'rejected' | 'cancelled'; content_item_id?: string;
    tiktok?: import('./tiktok').TikTokChoices;
  }
) => request<ScheduledPost>(`/posts/${id}`, { method: 'PATCH', body });

export const publishPostNow = (id: string) =>
  request<{ outcome: string; post: ScheduledPost; message: string }>(`/posts/${id}/publish-now`, { method: 'POST', body: {} });

export const getPostingSettings = () => request<PostingStatus>('/posting-settings');

export interface PostComment {
  id: string;
  platform: 'instagram' | 'facebook';
  author_name: string | null;
  body: string;
  reply: string | null;
  status: 'waiting' | 'sending' | 'replied' | 'ignored';
  error: string | null;
  created_at: string;
  dm_status?: 'sending' | 'sent' | 'failed' | 'skipped' | null;
  dm_text?: string | null;
  dm_error?: string | null;
}
export interface CommentDmSettings { enabled: boolean; keywords: string[] }
export const getComments = () =>
  request<{ comments: PostComment[]; available: boolean; auto_reply: boolean; dm?: CommentDmSettings | null }>('/comments');
export const sendCommentReply = (id: string, message: string) =>
  request<{ sent: boolean }>(`/comments/${id}/reply`, { method: 'POST', body: { message } });
export const ignoreComment = (id: string) =>
  request<{ ignored: boolean }>(`/comments/${id}/ignore`, { method: 'POST', body: {} });
export const saveCommentSettings = (body: { auto_reply?: boolean; dm?: boolean; keywords?: string[] }) =>
  request<{ saved: boolean }>('/comments/settings', { method: 'PUT', body });

export const savePostingSettings = (body: Partial<PostingSettings>) =>
  request<{ settings: PostingSettings }>('/posting-settings', { method: 'PUT', body });

// ---------------------------------------------------------------------------
// Booking Website & Product Images
// ---------------------------------------------------------------------------
export interface BookingSiteConfig {
  business_name: string;
  theme: 'light' | 'dark';
  accent_color: string;
  headline: string;
  tagline: string;
  logo_url: string;
  hero_image_url?: string;
  contact_phone: string;
  contact_email: string;
  booking_unit?: 'time_slots' | 'days' | 'hours' | 'sessions' | 'flexible';
  /** Minimum nights / days / hours per booking. */
  min_units?: number;
  ask_guests?: boolean;
  guests_label?: string;
  max_guests?: number;
  ask_location?: boolean;
  location_label?: string;
  show_price_estimate?: boolean;
  cta_label?: string;
  /** Used in search results and map-style structured data. */
  address?: string;
  city?: string;
  seo_done?: string[];
  show_products: boolean;
}

export const getBookingWebsite = () =>
  request<{ booking_slug: string; business_name: string; site: BookingSiteConfig; public_url?: string }>('/booking-website');

export const updateBookingWebsite = (body: BookingSiteConfig & { booking_slug: string }) =>
  request<{ booking_slug: string; site: BookingSiteConfig }>('/booking-website', { method: 'PUT', body });

export const uploadBookingLogo = (file: File) => {
  const form = new FormData();
  form.append('file', file);
  return request<{ url: string }>('/booking-website/logo', { method: 'POST', body: form });
};

export const uploadBookingHero = (file: File) => {
  const form = new FormData();
  form.append('file', file);
  return request<{ url: string }>('/booking-website/hero', { method: 'POST', body: form });
};

export const uploadProductImage = (file: File) => {
  const form = new FormData();
  form.append('file', file);
  return request<{ url: string }>('/products/image', { method: 'POST', body: form });
};

export const uploadServiceMedia = (file: File) => {
  const form = new FormData();
  form.append('file', file);
  return request<{ url: string; kind: 'image' | 'video' }>('/services/media', { method: 'POST', body: form });
};

export interface PublicBookingData {
  business: { name: string; slug: string };
  site: Omit<BookingSiteConfig, 'business_name'>;
  services: Array<{
    id: string;
    name: string;
    description: string | null;
    price_amount: number | null;
    price_note: string | null;
    duration_minutes: number | null;
    booking_mode: string;
    image_url?: string | null;
    video_url?: string | null;
    gallery?: Array<{ url: string; kind: 'image' | 'video' }>;
  }>;
  products: Array<{
    id: string;
    name: string;
    description: string | null;
    price: number | null;
    currency: string | null;
    image_url: string | null;
    video_url?: string | null;
    gallery?: Array<{ url: string; kind: 'image' | 'video' }>;
    in_stock: boolean;
  }>;
  webchat_site_key?: string | null;
}

async function publicFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`/api${path}`, {
    ...init,
    headers: { 'content-type': 'application/json', ...(init?.headers ?? {}) },
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((json as { error?: string }).error || `Request failed (${res.status})`);
  return json as T;
}

export const getPublicBookingSite = (slug: string) =>
  publicFetch<PublicBookingData>(`/public/booking/${encodeURIComponent(slug)}`);

export const submitPublicOrder = (
  slug: string,
  body: {
    product_id: string;
    quantity?: number;
    customer_name: string;
    customer_email?: string;
    customer_phone?: string;
    notes?: string;
  }
) => publicFetch<{ order: { id: string; total_amount: number | null; currency: string; status: string }; invoice_sent?: boolean; pay_url?: string | null }>(
  `/public/booking/${encodeURIComponent(slug)}/order`,
  { method: 'POST', body: JSON.stringify(body) }
);

export const submitPublicBooking = (
  slug: string,
  body: {
    service_id: string;
    customer_name: string;
    customer_email?: string;
    customer_phone?: string;
    appointment_date: string;
    notes?: string;
  }
) => publicFetch<{ appointment: { id: string; service_name: string; scheduled_at: string; status: string }; pay_url?: string | null }>(
  `/public/booking/${encodeURIComponent(slug)}`,
  { method: 'POST', body: JSON.stringify(body) }
);

export const draftServiceDescription = (service_id: string) =>
  request<{ draft: string }>('/booking-website/draft-description', { method: 'POST', body: { service_id } });
