/**
 * What Shwari charges. One table, read by the server that bills, the pricing
 * page and the prerendered HTML. Change a price here and nowhere else.
 */
export type Money = 'KES' | 'USD' | 'GBP';

export interface Rate {
  id: string;
  label: string;
  unit: string;
  /** Matched against the business's category. */
  match: RegExp;
  fee: Record<Money, number>;
}

/** First match wins; the last row matches everything. */
export const RATES: Rate[] = [
  { id: 'clinic', label: 'Clinics', unit: 'booking', match: /clinic|medical|dental/i, fee: { KES: 0, USD: 0, GBP: 0 } },
  { id: 'travel', label: 'Travel and events', unit: 'booking or order', match: /travel|tour/i, fee: { KES: 500, USD: 15, GBP: 12 } },
  { id: 'property', label: 'Property agents', unit: 'viewing booked', match: /real estate|property/i, fee: { KES: 500, USD: 15, GBP: 12 } },
  { id: 'home', label: 'Home and repair services', unit: 'job booked', match: /repair|cleaning|plumb|electrician|home services/i, fee: { KES: 300, USD: 10, GBP: 8 } },
  { id: 'studio', label: 'Studios, coaches and schools', unit: 'session booked', match: /education|coach|training|school|studio|fitness/i, fee: { KES: 200, USD: 6, GBP: 5 } },
  { id: 'standard', label: 'Salons, spas, shops and everyone else', unit: 'booking or order', match: /./, fee: { KES: 150, USD: 5, GBP: 4 } },
];

export const rateFor = (category: string | null | undefined): Rate =>
  RATES.find((r) => r.match.test(String(category || ''))) ?? RATES[RATES.length - 1];

/** The most result fees in one calendar month. */
export const MONTHLY_CAP: Record<Money, number> = { KES: 15_000, USD: 200, GBP: 150 };
/** Orders below this are not charged. */
export const FREE_UNDER: Record<Money, number> = { KES: 300, USD: 5, GBP: 4 };
export const ADS_ADDON: Record<Money, number> = { KES: 10_000, USD: 199, GBP: 149 };

/**
 * Shwari's own packages sold abroad at a set dollar price, not a conversion of
 * the shilling one. Matched on our booking page only, by the start of the name.
 */
const DOLLAR_PACKAGES = [{ slug: 'shwari', name: /^ads that get answered/i, usd: 199 }];

export const dollarPrice = (slug: string, serviceName: string): number | null =>
  DOLLAR_PACKAGES.find((p) => p.slug === slug && p.name.test(serviceName.trim()))?.usd ?? null;

export const price = (currency: Money, n: number) => `${currency} ${n.toLocaleString('en-US')}`;

export const currencyForCountry = (country: string | null | undefined): Money =>
  country === 'KE' ? 'KES' : country === 'GB' ? 'GBP' : 'USD';

/**
 * The day paid plans open, as '2027-04-01'. Set it in the same change that turns
 * FREE_BETA off. While it is null, nothing is charged.
 */
export const PAID_PLANS_FROM: string | null = null;

/** An account made during the beta pays nothing for the first month of paid plans. */
export function freeForBetaAccount(accountCreated: string, resultCreated: string, paidFrom = PAID_PLANS_FROM): boolean {
  if (!paidFrom) return true;
  const opens = new Date(paidFrom);
  if (new Date(accountCreated) >= opens) return false;
  const monthLater = new Date(opens);
  monthLater.setUTCMonth(monthLater.getUTCMonth() + 1);
  return new Date(resultCreated) < monthLater;
}
