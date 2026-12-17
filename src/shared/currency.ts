/**
 * Showing a price in the visitor's own currency. Display only: orders,
 * invoices and payments always use the currency the business set.
 */
export const DISPLAY_CURRENCIES = ['KES', 'USD', 'EUR', 'GBP'] as const;

/** Units of each currency per one US dollar. */
export type Rates = Record<string, number>;

const EURO_COUNTRIES = new Set([
  'AT', 'BE', 'BG', 'CY', 'DE', 'EE', 'ES', 'FI', 'FR', 'GR', 'HR', 'IE', 'IT',
  'LT', 'LU', 'LV', 'MT', 'NL', 'PT', 'SI', 'SK',
]);

/** The currency to start on, or null to leave prices as the business set them. */
export const displayCurrencyFor = (country: string | null | undefined): string | null => {
  if (country === 'US') return 'USD';
  if (country === 'GB') return 'GBP';
  return country && EURO_COUNTRIES.has(country) ? 'EUR' : null;
};

/** The rates we show, or null if the answer is missing any of them. */
export function pickRates(body: unknown): Rates | null {
  const b = body as { result?: string; base_code?: string; rates?: Rates } | null;
  if (b?.result !== 'success' || b.base_code !== 'USD' || !b.rates) return null;
  const rates: Rates = {};
  for (const [code, n] of Object.entries(b.rates)) {
    if (Number.isFinite(n) && n > 0) rates[code] = n;
  }
  return DISPLAY_CURRENCIES.every((c) => rates[c]) ? rates : null;
}

export const canConvert = (from: string, to: string | null, rates: Rates | null): boolean =>
  !!to && to !== from && !!rates?.[from] && !!rates?.[to];

/** "KES 15,000" as set, or "≈ USD 115" when shown in another currency. */
export function showPrice(amount: number, from: string, to: string | null, rates: Rates | null): string {
  if (!canConvert(from, to, rates)) return `${from} ${amount.toLocaleString()}`;
  if (amount === 0) return `${to} 0`;
  const n = (amount / rates![from]) * rates![to!];
  const digits = n < 100 ? 2 : 0;
  return `≈ ${to} ${n.toLocaleString(undefined, { minimumFractionDigits: digits, maximumFractionDigits: digits })}`;
}
