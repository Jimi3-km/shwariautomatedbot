/**
 * The online browser the reel agent applies with: Browser Use Cloud, API v4.
 *
 * A run is one stretch of work in a session. The session's browser stays open
 * between runs, so a person can take over in the live view and the next run
 * carries on from the same page. Logins are kept in a profile.
 */

const API = 'https://api.browser-use.com/api/v4';
/**
 * How long the page waits for the person. Free accounts get two minutes
 * whatever is asked for here.
 */
const KEEP_OPEN_SECONDS = 60 * 60;

export interface RunInput {
  task: string;
  outputSchema: Record<string, unknown>;
  profileId: string;
  sessionId: string | null;
  /** Typed by the service on that host only. The browser agent sees a stand-in. */
  secret?: { alias: string; value: string; host: string };
}

export type RunResult =
  | { state: 'working' }
  | { state: 'done'; output: unknown }
  | { state: 'failed' };

export interface Browser {
  createProfile(): Promise<string>;
  start(input: RunInput): Promise<{ runId: string; sessionId: string }>;
  result(runId: string): Promise<RunResult>;
  cancel(runId: string): Promise<void>;
  /** Where a person can see and use the page, or null once it has closed. */
  liveUrl(sessionId: string): Promise<string | null>;
}

/** Saved in Vercel as USE_API_KEY; the service's own name for it works too. */
export const browserKey = () =>
  (process.env.BROWSER_USE_API_KEY ?? '').trim() || (process.env.USE_API_KEY ?? '').trim();

async function call(method: string, path: string, body?: unknown): Promise<any> {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: {
      'X-Browser-Use-API-Key': browserKey(),
      ...(body ? { 'content-type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(20_000),
  });
  // The answer can repeat the request, which holds personal details.
  if (!res.ok) throw new Error(`the online browser answered HTTP ${res.status} to ${method} ${path.split(/[/?]/)[1]}`);
  return res.json();
}

const budget = () => Number(process.env.REEL_AGENT_MAX_COST_USD) || 2;

export const cloudBrowser: Browser = {
  async createProfile() {
    return String((await call('POST', '/profiles', { name: 'Reel agent' })).id);
  },

  async start(input) {
    const run = await call('POST', '/runs', {
      task: input.task,
      outputSchema: input.outputSchema,
      keepAlive: KEEP_OPEN_SECONDS,
      agentmail: false,
      ...(input.sessionId
        ? { sessionId: input.sessionId }
        : {
            maxCostUsd: budget(),
            browserSettings: {
              profileId: input.profileId,
              proxyCountryCode: (process.env.REEL_AGENT_COUNTRY ?? '').trim().toLowerCase() || 'ke',
              // A "prove you are human" check is for the person to do.
              solveCaptchas: false,
            },
          }),
      ...(input.secret
        ? {
            secureTokens: [{
              alias: input.secret.alias,
              category: 'token',
              source: { type: 'inline', value: input.secret.value },
              allowedDomains: [input.secret.host],
            }],
          }
        : {}),
    });
    return { runId: String(run.id), sessionId: String(run.sessionId) };
  },

  async result(runId) {
    const { status } = await call('GET', `/runs/${encodeURIComponent(runId)}/status`);
    if (status === 'completed') {
      return { state: 'done', output: (await call('GET', `/runs/${encodeURIComponent(runId)}`)).output };
    }
    return { state: status === 'failed' || status === 'cancelled' ? 'failed' : 'working' };
  },

  async cancel(runId) {
    await call('POST', `/runs/${encodeURIComponent(runId)}/cancel`);
  },

  async liveUrl(sessionId) {
    const query = new URLSearchParams({ agentSessionId: sessionId, filterBy: 'active' });
    const url = (await call('GET', `/browsers?${query}`)).items?.[0]?.liveUrl;
    return typeof url === 'string' && /^https:\/\/[a-z0-9.-]+\.browser-use\.com\//.test(url) ? url : null;
  },
};
