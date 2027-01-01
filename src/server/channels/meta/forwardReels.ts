/**
 * Passes one Instagram account's messages to a separate personal agent.
 *
 * A Meta app delivers every Instagram message to one address: this server.
 * One account on the app belongs to a personal agent rather than to a business
 * here, so its entries are sent on and removed, and never reach a tenant. An
 * account a business has connected is never sent on, whatever the settings say.
 *
 * Off unless all three REEL_AGENT_* settings are present. Call it only after
 * the signature check: it trusts the body it is given.
 */

const ATTEMPTS = 2;
/** Two tries must fit well inside the 60-second function limit. */
const TIMEOUT_MS = 20_000;

export interface Split {
  /** The body this server should handle: the same object when nothing is sent on. */
  rest: unknown;
  /** Delivery to the agent. Never rejects. Run it beside the handling of `rest`, not before. */
  sending: Promise<void>;
  /** The agent account's own entries, for its chat. Empty when nothing was taken out. */
  mine: unknown[];
}

/** Never throws. When it cannot tell whether the account is a client's, nothing is sent on. */
export async function splitReels(
  body: unknown,
  isClientAccount: (accountId: string) => Promise<boolean>,
  /** Which of the account's entries to send on, and in what form. All of them, unchanged, unless given. */
  select: (entries: unknown[]) => unknown[] | Promise<unknown[]> = (entries) => entries
): Promise<Split> {
  const keep: Split = { rest: body, sending: Promise.resolve(), mine: [] };
  const id = (process.env.REEL_AGENT_IG_ID ?? '').trim();
  const url = (process.env.REEL_AGENT_URL ?? '').trim();
  const secret = (process.env.REEL_AGENT_SECRET ?? '').trim();
  const root = body as { object?: unknown; entry?: unknown } | null;
  if (!id || !url || !secret || root?.object !== 'instagram' || !Array.isArray(root.entry)) return keep;

  const isMine = (entry: { id?: unknown } | null) => String(entry?.id) === id;
  const mine = root.entry.filter(isMine);
  if (!mine.length) return keep;

  try {
    if (await isClientAccount(id)) {
      console.warn('[webhooks/meta] REEL_AGENT_IG_ID is a connected business account; nothing was sent on');
      return keep;
    }
  } catch {
    console.warn('[webhooks/meta] could not check the reel agent account; nothing was sent on');
    return keep;
  }

  return {
    rest: { ...root, entry: root.entry.filter((entry) => !isMine(entry)) },
    sending: passOn(url, secret, () => select(mine)),
    mine,
  };
}

async function passOn(url: string, secret: string, choose: () => unknown[] | Promise<unknown[]>): Promise<void> {
  try {
    const entry = await choose();
    if (entry.length) await send(url, JSON.stringify({ secret, event: { entry } }));
  } catch {
    console.warn('[webhooks/meta] could not prepare a message for the reel agent');
  }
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
