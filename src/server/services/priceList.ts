/**
 * Turning "Haircut KES 500, braiding KES 1,500" into catalogue rows.
 *
 * A price is only read when a currency is written with it, so "iPhone 13" is a
 * name and never a price of 13. Anything unclear is left out: the assistant
 * still has the owner's own words, and a wrong price is worse than none.
 */

export interface PricedItem { name: string; price: number; currency: string | null }

const CURRENCIES: Record<string, string> = {
  kes: 'KES', ksh: 'KES', kshs: 'KES', usd: 'USD', $: 'USD', gbp: 'GBP', '£': 'GBP',
};
const MARK = '(kshs|ksh|kes|usd|gbp|\\$|£)';
const BEFORE = new RegExp(`^(.*?)[\\s\\-–:@=]*${MARK}\\.?\\s*(\\d+(?:\\.\\d{1,2})?)\\s*(?:/[-=])?$`, 'i');
const SHILLINGS = /^(.*?)[\s\-–:@=]*(\d+(?:\.\d{1,2})?)\s*(?:\/[-=]|bob)$/i;

export function pricedItems(text: string): PricedItem[] {
  const parts = String(text || '')
    // "1,500" is one number, so join thousands before splitting on commas.
    .replace(/(\d),(?=\d{3}(?!\d))/g, '$1')
    .split(/[,;\n]+|\.\s+(?=[A-Z])/);

  const items: PricedItem[] = [];
  const seen = new Set<string>();
  for (const raw of parts) {
    const part = raw.trim().replace(/\.$/, '');
    const marked = part.match(BEFORE);
    const plain = marked ? null : part.match(SHILLINGS);
    const match = marked ?? plain;
    if (!match) continue;

    const name = match[1].replace(/^and\s+/i, '').trim().slice(0, 120);
    const price = Number(marked ? match[3] : match[2]);
    if (!name || !(price > 0) || seen.has(name.toLowerCase())) continue;

    seen.add(name.toLowerCase());
    items.push({
      name: name[0].toUpperCase() + name.slice(1),
      price,
      currency: marked ? CURRENCIES[match[2].toLowerCase()] : 'KES',
    });
    if (items.length === 30) break;
  }
  return items;
}

/** Kinds of business whose price list is things you book rather than buy. */
export const SELLS_SERVICES = /health|wellness|beauty|professional|education|travel/i;
