/** Daily exchange rates for showing prices. Never used to charge anyone. */
import { pickRates, type Rates } from '../../shared/currency.js';

const SOURCE = 'https://open.er-api.com/v6/latest/USD';
const FRESH_MS = 12 * 60 * 60 * 1000;
const MAX_AGE_MS = 3 * 24 * 60 * 60 * 1000;
const RETRY_MS = 20 * 60 * 1000;

let cached: { rates: Rates; at: number } | null = null;
let triedAt = 0;

/** Today's rates, the last good ones for up to three days, or null. */
export async function getRates(now = Date.now()): Promise<Rates | null> {
  if (cached && now - cached.at < FRESH_MS) return cached.rates;
  if (!triedAt || now - triedAt >= RETRY_MS) {
    triedAt = now;
    try {
      const res = await fetch(SOURCE, { signal: AbortSignal.timeout(5000) });
      const rates = res.ok ? pickRates(await res.json()) : null;
      if (rates) cached = { rates, at: now };
    } catch (e) {
      console.warn('[rates] fetch failed:', e instanceof Error ? e.message : e);
    }
  }
  return cached && now - cached.at < MAX_AGE_MS ? cached.rates : null;
}
