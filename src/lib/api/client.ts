import { createClient, SupabaseClient } from '@supabase/supabase-js';

let supabase: SupabaseClient | null = null;
let initPromise: Promise<SupabaseClient> | null = null;

/**
 * The browser receives only the project URL and the publishable anon key,
 * fetched from the server at boot. The service-role key never leaves the
 * server, and no channel secret or bot token is ever sent to the browser.
 *
 * This is the ONLY place a browser Supabase client is constructed. The
 * in-flight promise is memoised, not just the resolved client: there is an
 * await between the guard and the assignment, so two concurrent callers
 * (React StrictMode double-invokes effects in development) would otherwise
 * each construct a client. That produced "Multiple GoTrueClient instances
 * detected in the same browser context", and — worse — two clients racing to
 * consume the same single-use token from an email confirmation link, so one
 * of them would fail and could overwrite the stored session.
 */
export function initSupabase(): Promise<SupabaseClient> {
  if (supabase) return Promise.resolve(supabase);
  if (initPromise) return initPromise;

  initPromise = (async () => {
    const r = await fetch('/api/public-config', { cache: 'no-store' });
    if (!r.ok) throw new Error('Could not load application configuration');
    const cfg = (await r.json()) as { supabase_url?: string; supabase_anon_key?: string };
    if (!cfg.supabase_url || !cfg.supabase_anon_key) {
      throw new Error('The server is not configured yet. Set the Supabase environment variables.');
    }

    // If the configured project URL changed, clear any stale session from the previous project
    try {
      const lastUrl = localStorage.getItem('shwari-dashboard-supabase-url');
      if (lastUrl && lastUrl !== cfg.supabase_url) {
        localStorage.removeItem('shwari-dashboard-auth');
      }
      localStorage.setItem('shwari-dashboard-supabase-url', cfg.supabase_url);
    } catch {
      // LocalStorage might be disabled or unavailable
    }

    supabase = createClient(cfg.supabase_url, cfg.supabase_anon_key, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        // Consume the token on the email-confirmation / password-reset link.
        detectSessionInUrl: true,
        // One explicit storage key, so a second instance could never quietly
        // read or write a different slot.
        storageKey: 'shwari-dashboard-auth',
      },
    });
    return supabase;
  })();

  // A failed init must not poison every later attempt.
  initPromise.catch(() => { initPromise = null; });
  return initPromise;
}

/** Whether Google sign-in is switched on, and the client id for this domain. */
export async function googleSignIn(): Promise<{ enabled: boolean; clientId: string }> {
  try {
    const cfg = await (await fetch('/api/public-config')).json();
    const r = await fetch(`${cfg.supabase_url}/auth/v1/settings`, { headers: { apikey: cfg.supabase_anon_key } });
    return { enabled: Boolean((await r.json())?.external?.google), clientId: cfg.google_signin_client_id || '' };
  } catch {
    return { enabled: false, clientId: '' };
  }
}

export function getSupabase(): SupabaseClient {
  if (!supabase) throw new Error('Supabase has not been initialised');
  return supabase;
}

export class ApiError extends Error {
  readonly status: number;
  readonly code?: string;
  constructor(message: string, status: number, code?: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
  /** True when the session is gone and the user should be sent back to sign-in. */
  get isAuthError() { return this.status === 401; }
  get isForbidden() { return this.status === 403; }
}

/** Raised when the request never reached the server. */
export class NetworkError extends Error {
  constructor() {
    super('Could not reach the server. Check your connection and try again.');
    this.name = 'NetworkError';
  }
}

let onAuthFailure: (() => void) | null = null;
export function setAuthFailureHandler(fn: () => void) { onAuthFailure = fn; }

/** The tenant chosen when a user belongs to more than one business. */
const TENANT_STORAGE_KEY = 'shwari-dashboard-active-tenant';

function readStoredTenant(): string | null {
  try { return localStorage.getItem(TENANT_STORAGE_KEY); } catch { return null; }
}

/**
 * Persisted, because switching business does a full page reload: an in-memory
 * value would be wiped by that reload and the server would fall back to the
 * user's first membership. The server still verifies membership on every
 * request, so a stale or tampered value can only ever produce a 403.
 */
let activeTenantId: string | null = readStoredTenant();
export function setActiveTenant(id: string | null) {
  activeTenantId = id;
  try {
    if (id) localStorage.setItem(TENANT_STORAGE_KEY, id);
    else localStorage.removeItem(TENANT_STORAGE_KEY);
  } catch { /* storage unavailable: the choice lasts for this page only */ }
}
export function getActiveTenant() { return activeTenantId; }

/** The current session's bearer token, for the rare call that cannot use request(). */
export async function getAccessToken(): Promise<string | null> {
  const { data } = await getSupabase().auth.getSession();
  return data.session?.access_token ?? null;
}

/**
 * Downloads an authenticated file. A plain link or window.open cannot do this:
 * the API authenticates with a bearer header, which a navigation never sends.
 */
export async function downloadFile(path: string, fallbackName: string): Promise<void> {
  const token = await getAccessToken();
  const headers: Record<string, string> = {};
  if (token) headers.authorization = `Bearer ${token}`;
  if (activeTenantId) headers['x-tenant-id'] = activeTenantId;

  let res: Response;
  try {
    res = await fetch(`/api${path}`, { headers });
  } catch {
    throw new NetworkError();
  }
  if (!res.ok) {
    let message = defaultMessage(res.status);
    try {
      const j = (await res.json()) as { error?: unknown };
      if (typeof j.error === 'string' && j.error.length < 300) message = j.error;
    } catch { /* non-JSON error body */ }
    if (res.status === 401) onAuthFailure?.();
    throw new ApiError(message, res.status);
  }
  const disposition = res.headers.get('content-disposition') ?? '';
  const match = /filename\*?=(?:UTF-8'')?"?([^";]+)"?/i.exec(disposition);
  const name = match ? decodeURIComponent(match[1]) : fallbackName;
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  signal?: AbortSignal;
  headers?: Record<string, string>;
}

/**
 * Single entry point for every API call.
 *
 * It attaches the session JWT and, when the user belongs to several
 * businesses, the selected tenant. It never sends a tenant_id in a body or
 * query string: the server derives tenancy from the token and rejects any
 * client-supplied tenant_id outright.
 */
/**
 * Reads already on their way, by address. Several parts of a page ask for the
 * same thing at the same moment (the menu and the page both want the overview;
 * a remount asks again), and each used to become its own request. The second
 * asker now shares the first one's answer. Only plain reads are shared, and
 * only while in flight: nothing is cached once it has arrived.
 */
const inFlight = new Map<string, Promise<unknown>>();

export function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const method = options.method ?? 'GET';
  if (method !== 'GET' || options.signal || options.body !== undefined) return send<T>(path, options);
  const key = `${activeTenantId ?? ''} ${path}`;
  const existing = inFlight.get(key);
  if (existing) return existing as Promise<T>;
  const started = send<T>(path, options).finally(() => { inFlight.delete(key); });
  inFlight.set(key, started);
  return started;
}

async function send<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { data } = await getSupabase().auth.getSession();
  const token = data.session?.access_token;

  // A file upload is sent as a form: the browser writes the multipart
  // content-type (with its boundary) itself, so none is set here. Everything
  // else about the call - the session token, the selected tenant - is the same.
  const isForm = typeof FormData !== 'undefined' && options.body instanceof FormData;
  const headers: Record<string, string> = isForm ? {} : { 'content-type': 'application/json' };
  if (token) headers.authorization = `Bearer ${token}`;
  if (activeTenantId) headers['x-tenant-id'] = activeTenantId;
  Object.assign(headers, options.headers);

  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method: options.method ?? 'GET',
      headers,
      body: options.body === undefined ? undefined : isForm ? (options.body as FormData) : JSON.stringify(options.body),
      signal: options.signal,
    });
  } catch (err) {
    if ((err as Error)?.name === 'AbortError') throw err;
    throw new NetworkError();
  }

  const text = await res.text();
  // Parsed response of unknown shape; callers assert via the generic.
  let json: unknown = null;
  if (text) { try { json = JSON.parse(text); } catch { /* non-JSON error page */ } }
  const asRecord = (json ?? {}) as { error?: unknown; code?: unknown };

  if (!res.ok) {
    // Never surface a raw database or stack message to the user.
    const message = typeof asRecord.error === 'string' && asRecord.error.length < 300
      ? asRecord.error
      : defaultMessage(res.status);
    if (res.status === 401) onAuthFailure?.();
    throw new ApiError(message, res.status, typeof asRecord.code === 'string' ? asRecord.code : undefined);
  }
  return json as T;
}

function defaultMessage(status: number): string {
  switch (status) {
    case 400: return 'That request was not valid.';
    case 401: return 'Your session has expired. Please sign in again.';
    case 403: return 'You do not have permission to do that.';
    case 404: return 'That item could not be found.';
    case 409: return 'That action conflicts with the current state.';
    case 413: return 'That file is too large to upload.';
    case 501: return 'That feature is not available yet.';
    case 502: return 'An upstream service rejected the request.';
    default: return status >= 500 ? 'Something went wrong on our side.' : 'The request failed.';
  }
}

// Accepts plain objects and interfaces alike: an interface without an index
// signature is not assignable to Record<string, unknown>.
export function qs(params: object): string {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== '') sp.set(k, String(v));
  }
  const s = sp.toString();
  return s ? `?${s}` : '';
}
