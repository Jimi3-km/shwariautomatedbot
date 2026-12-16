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

export const price = (currency: Money, n: number) => `${currency} ${n.toLocaleString('en-US')}`;

export const currencyForCountry = (country: string | null | undefined): Money =>
  country === 'KE' ? 'KES' : country === 'GB' ? 'GBP' : 'USD';
