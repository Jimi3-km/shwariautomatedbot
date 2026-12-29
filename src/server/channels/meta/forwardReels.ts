/**
 * Passes one Instagram account's messages to a separate personal agent.
 *
 * A Meta app delivers every Instagram message to one address: this server.
 * One account on the app belongs to a personal agent rather than to a business
 * here, so its entries are sent on and removed, and never reach a tenant.
 *
 * Off unless all three REEL_AGENT_* settings are present. Call it only after
 * the signature check: it trusts the body it is given.
 */

const ATTEMPTS = 2;
/** Two tries must fit well inside the 60-second function limit. */
const TIMEOUT_MS = 20_000;

/** Returns the body without the forwarded entries; the same object when there are none. Never throws. */
export async function forwardReels(body: unknown): Promise<unknown> {
  const id = (process.env.REEL_AGENT_IG_ID ?? '').trim();
  const url = (process.env.REEL_AGENT_URL ?? '').trim();
  const secret = (process.env.REEL_AGENT_SECRET ?? '').trim();
  const root = body as { object?: unknown; entry?: unknown } | null;
  if (!id || !url || !secret || root?.object !== 'instagram' || !Array.isArray(root.entry)) return body;

  const isMine = (entry: { id?: unknown } | null) => String(entry?.id) === id;
  const mine = root.entry.filter(isMine);
  if (!mine.length) return body;

  await send(url, JSON.stringify({ secret, event: { entry: mine } }));
  return { ...root, entry: root.entry.filter((entry) => !isMine(entry)) };
}

async function send(url: string, body: string): Promise<void> {
  for (let attempt = 1; attempt <= ATTEMPTS; attempt++) {
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body,
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      const reply = (await res.json()) as { ok?: boolean } | null;
      // A refusal means the settings do not match; trying again cannot help.
      if (!reply?.ok) console.warn('[webhooks/meta] the reel agent refused a message');
      return;
    } catch {
      // The error can carry the address, which is private, so it is not logged.
      console.warn(`[webhooks/meta] the reel agent did not answer (attempt ${attempt} of ${ATTEMPTS})`);
    }
  }
}
