/**
 * The online browser the reel agent applies with: Browser Use Cloud, API v4.
 *
 * A run is one stretch of work in a session, and a session has one browser.
 * Logins are kept in a profile.
 *
 * The person does their step in that same browser, so nothing typed or signed
 * in to is lost. Free accounts close it two minutes after the last run, so a
 * run that only waits keeps it open while the person is busy.
 */

const API = 'https://api.browser-use.com/api/v4';
/** How long the browser stays after a run. Free accounts always get two minutes. */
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
  /** Where a person can see and use the session's browser, or null while it is closed. */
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
  if (!res.ok) {
    throw Object.assign(
      new Error(`the online browser answered HTTP ${res.status} to ${method} ${path.split(/[/?]/)[1]}`),
      { status: res.status }
    );
  }
  return res.json();
}

const budget = () => Number(process.env.REEL_AGENT_MAX_COST_USD) || 2;
const country = () => (process.env.REEL_AGENT_COUNTRY ?? '').trim().toLowerCase() || 'ke';

/** The address when it is the service's own, otherwise null. */
export function serviceUrl(value: unknown): string | null {
  try {
    const { protocol, hostname } = new URL(String(value));
    return protocol === 'https:' && hostname.endsWith('.browser-use.com') ? String(value) : null;
  } catch {
    return null;
  }
}

/** A session takes one run at a time, and a cancelled one needs a moment to let go. */
async function startRun(body: unknown): Promise<any> {
  for (let tries = 1; ; tries++) {
    try {
      return await call('POST', '/runs', body);
    } catch (e) {
      if ((e as { status?: number }).status !== 409 || tries >= 10) throw e;
      await new Promise((resolve) => setTimeout(resolve, 2000));
    }
  }
}

export const cloudBrowser: Browser = {
  async createProfile() {
    return String((await call('POST', '/profiles', { name: 'Reel agent' })).id);
  },

  async start(input) {
    const run = await startRun({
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
              proxyCountryCode: country(),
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
    return serviceUrl((await call('GET', `/browsers?${query}`)).items?.[0]?.liveUrl);
  },
};
