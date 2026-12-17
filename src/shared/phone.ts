/**
 * The phone number on a booking, as WhatsApp wants it: digits with the country
 * code. Website visitors type it the local way ("0712 345 678"), so a leading 0
 * is completed from the business's currency.
 */
const DIAL_CODE: Record<string, string> = {
  KES: '254', UGX: '256', TZS: '255', RWF: '250', NGN: '234', GHS: '233', ZAR: '27',
};

export function whatsappNumber(contact: string | null | undefined, currency?: string | null): string | null {
  // A booking's contact is "phone · email"; digits inside an email are not a phone.
  const raw = String(contact ?? '').split('·').map((p) => p.trim()).find((p) => p && !p.includes('@'));
  if (!raw) return null;
  let digits = raw.replace(/\D/g, '');
  if (digits.startsWith('00')) digits = digits.slice(2);
  else if (digits.startsWith('0')) {
    const code = DIAL_CODE[String(currency ?? 'KES').toUpperCase()];
    if (!code) return null;
    digits = code + digits.slice(1);
  }
  return digits.length >= 8 && digits.length <= 15 ? digits : null;
}

export function emailOf(contact: string | null | undefined): string | null {
  return String(contact ?? '').split('·').map((p) => p.trim()).find((p) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(p)) ?? null;
}
