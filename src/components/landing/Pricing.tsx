import React, { useEffect, useState } from 'react';
import { ADS_ADDON, FREE_UNDER, MONTHLY_CAP, RATES, currencyForCountry, price, type Money } from '../../shared/pricing';

const KEY = 'shwari.currency';
const CURRENCIES: Money[] = ['KES', 'USD', 'GBP'];

/** The visitor's currency by where they are, unless they have chosen one. */
function useCurrency(): [Money, (c: Money) => void] {
  const [currency, setCurrency] = useState<Money>('KES');
  useEffect(() => {
    let saved: string | null = null;
    try { saved = localStorage.getItem(KEY); } catch { /* storage unavailable */ }
    if (CURRENCIES.includes(saved as Money)) { setCurrency(saved as Money); return; }
    fetch('/api/geo')
      .then((r) => r.json())
      .then((geo) => { if (geo?.country) setCurrency(currencyForCountry(geo.country)); })
      .catch(() => { /* keep shillings */ });
  }, []);
  return [currency, (c) => {
    setCurrency(c);
    try { localStorage.setItem(KEY, c); } catch { /* storage unavailable */ }
  }];
}

export function PricingTable() {
  const [currency, choose] = useCurrency();
  return (
    <section className="lp-section">
      <div className="lp-w" style={{ maxWidth: 760 }}>
        <div role="group" aria-label="Currency" style={{ display: 'flex', gap: 8, marginBottom: 20 }}>
          {CURRENCIES.map((c) => (
            <button key={c} type="button" aria-pressed={c === currency} onClick={() => choose(c)}
              className={c === currency ? 'lp-primary-btn lp-sm' : 'lp-outline-btn lp-sm'}>{c}</button>
          ))}
        </div>

        <h2 className="lp-h3">Fee for each booking or order Shwari takes</h2>
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <tbody>
            {RATES.filter((r) => r.fee[currency] > 0).reverse().map((r) => (
              <tr key={r.id} style={{ borderBottom: '1px solid rgba(128,128,128,0.25)' }}>
                <th scope="row" style={{ textAlign: 'left', fontWeight: 500, padding: '12px 0' }}>{r.label}</th>
                <td style={{ textAlign: 'right' }}><strong>{price(currency, r.fee[currency])}</strong> per {r.unit}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="lp-p">Never more than {price(currency, MONTHLY_CAP[currency])} in fees in a calendar month. Setup is free.</p>

        <h2 className="lp-h3">What counts</h2>
        <ul className="lp-p">
          <li>A booking or order made by an agent in a chat, or by a customer on your booking page.</li>
          <li>Not one your staff type in, and not one cancelled before a booking starts or within two days of an order.</li>
          <li>The same customer is charged once for the same thing within a week.</li>
          <li>Orders under {price(currency, FREE_UNDER[currency])} are free.</li>
        </ul>

        <h2 className="lp-h3">How you pay</h2>
        <p className="lp-p">
          Add credit by M-Pesa or card in your dashboard. Each fee comes off the balance and shows in your history.
          If it runs out, your agents keep answering. Your customers&rsquo; money never passes through us.
          {currency === 'GBP' ? ' Pound prices are a guide: UK accounts are billed in US dollars at the dollar price.' : ''}
        </p>

        <h2 className="lp-h3">Optional: ad videos</h2>
        <p className="lp-p">Four short ad videos a month for {price(currency, ADS_ADDON[currency])}. Ask us to add it.</p>
      </div>
    </section>
  );
}
