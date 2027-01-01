/**
 * The online browser the reel agent applies with: Browser Use Cloud, API v4.
 *
 * A run is one stretch of work in a session. Logins are kept in a profile.
 *
 * A step for the person happens in a separate browser with the same profile.
 * Free accounts close the agent's own page two minutes after a run, often
 * before the person has even been told about it.
 */

const API = 'https://api.browser-use.com/api/v4';
/** How long the agent's page waits for the next run. Free accounts always get two minutes. */
const KEEP_OPEN_SECONDS = 60 * 60;
/** How long the person's page stays open. It is closed sooner when they say they are done. */
export const PERSON_MINUTES = 30;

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
  /** Opens a browser for the person, with the agent's saved logins, on the given page. */
  openPage(profileId: string, url: string): Promise<{ id: string; liveUrl: string }>;
  /** Where the person can use that browser, or null once it has closed. */
  pageUrl(id: string): Promise<string | null>;
  closePage(id: string): Promise<void>;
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

/** Sends a new browser's first tab to a page. */
async function goTo(cdpUrl: string, url: string): Promise<void> {
  const res = await fetch(`${cdpUrl.replace(/\/$/, '')}/json/version`, { signal: AbortSignal.timeout(10_000) });
  const address = (await res.json() as { webSocketDebuggerUrl?: string }).webSocketDebuggerUrl;
  if (!address) throw new Error('no control address');
  const socket = new WebSocket(address);
  const waiting = new Map<number, (message: any) => void>();
  let id = 0;
  let timer: NodeJS.Timeout | undefined;
  const ask = (method: string, params: object, sessionId?: string) => new Promise<any>((resolve, reject) => {
    waiting.set(++id, (m) => (m.error ? reject(new Error(`${method} was refused`)) : resolve(m.result)));
    socket.send(JSON.stringify({ id, method, params, sessionId }));
  });
  const work = async () => {
    await new Promise<void>((resolve, reject) => {
      socket.onopen = () => resolve();
      socket.onerror = () => reject(new Error('could not connect'));
    });
    socket.onmessage = (event) => {
      const message = JSON.parse(String(event.data));
      waiting.get(message.id)?.(message);
      waiting.delete(message.id);
    };
    const { targetInfos } = await ask('Target.getTargets', {});
    const tab = targetInfos.find((t: { type: string }) => t.type === 'page');
    if (!tab) return void await ask('Target.createTarget', { url });
    const { sessionId } = await ask('Target.attachToTarget', { targetId: tab.targetId, flatten: true });
    await ask('Page.navigate', { url }, sessionId);
  };
  try {
    await Promise.race([work(), new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error('took too long')), 20_000);
    })]);
  } finally {
    clearTimeout(timer);
    socket.close();
  }
}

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

  async openPage(profileId, url) {
    const made = await call('POST', '/browsers', {
      profileId, proxyCountryCode: country(), timeout: PERSON_MINUTES, solveCaptchas: false,
    });
    const id = String(made.id);
    const liveUrl = serviceUrl(made.liveUrl);
    if (!liveUrl) {
      await this.closePage(id).catch(() => undefined);
      throw new Error('the online browser gave no address to open');
    }
    try {
      const cdpUrl = serviceUrl(made.cdpUrl);
      if (!cdpUrl) throw new Error('no control address');
      await goTo(cdpUrl, url);
    } catch (e) {
      // Still usable: the message names the page, and they can type it in.
      console.warn('[reels] the browser opened without its page:', e instanceof Error ? e.name : 'unknown');
    }
    return { id, liveUrl };
  },

  async pageUrl(id) {
    const browser = await call('GET', `/browsers/${encodeURIComponent(id)}`);
    return browser.status === 'active' ? serviceUrl(browser.liveUrl) : null;
  },

  async closePage(id) {
    await call('PATCH', `/browsers/${encodeURIComponent(id)}`, { action: 'stop' });
  },
};
