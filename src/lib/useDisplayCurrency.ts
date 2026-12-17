import { useEffect, useState } from 'react';
import { DISPLAY_CURRENCIES, displayCurrencyFor, type Rates } from '../shared/currency';

/** Shared with the pricing page, so one choice holds on both. */
const KEY = 'shwari.currency';

/** The visitor's chosen currency, else the one where they are; null keeps the business's own. */
export function useDisplayCurrency() {
  const [rates, setRates] = useState<Rates | null>(null);
  const [currency, setCurrency] = useState<string | null>(null);

  useEffect(() => {
    let saved: string | null = null;
    try { saved = localStorage.getItem(KEY); } catch { /* storage unavailable */ }
    const known = (DISPLAY_CURRENCIES as readonly string[]).includes(saved ?? '');
    if (known) setCurrency(saved);
    else {
      fetch('/api/geo')
        .then((r) => r.json())
        .then((geo) => setCurrency((c) => c ?? displayCurrencyFor(geo?.country)))
        .catch(() => { /* keep the business's own currency */ });
    }
    fetch('/api/rates')
      .then((r) => (r.ok ? r.json() : null))
      .then((body) => setRates(body?.rates ?? null))
      .catch(() => { /* no rates: prices stay as set */ });
  }, []);

  const choose = (c: string) => {
    setCurrency(c);
    try { localStorage.setItem(KEY, c); } catch { /* storage unavailable */ }
  };
  return { rates, currency, choose };
}
