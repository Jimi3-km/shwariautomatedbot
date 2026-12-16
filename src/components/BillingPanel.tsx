import React, { useEffect, useState } from 'react';
import { acceptPricing, checkTopup, getBilling, startTopup } from '../lib/api';
import { useAsync, useMutation } from '../hooks';
import { useSession } from '../app/SessionContext';
import { Button, Card, ErrorState, Field, InlineError, Input, LoadingState, StatTile, useToast } from './ui';
import { formatDateTime, formatMoney } from '../lib/format';

const KIND: Record<string, string> = { topup: 'Top-up', result: 'Booking or order', adjustment: 'Adjustment' };

/** Prepaid credit with Shwari: what is left, what was used, and adding more. */
export function BillingPanel() {
  const { isAdmin, isOwner } = useSession();
  const accept = useMutation(() => acceptPricing());
  const toast = useToast();
  const state = useAsync(() => getBilling(), []);
  const [amount, setAmount] = useState('');
  const pay = useMutation((value: number) => startTopup(value));

  // Back from checkout: Paystack puts the reference in the address.
  useEffect(() => {
    const url = new URL(window.location.href);
    const reference = url.searchParams.get('reference');
    if (!reference) return;
    url.searchParams.delete('reference');
    url.searchParams.delete('trxref');
    window.history.replaceState(null, '', url.pathname + url.search);
    checkTopup(reference)
      .then(({ status }) => {
        if (status === 'paid') toast.push('success', 'Credit added');
        else toast.push('info', 'Payment not confirmed yet. It will show here once it is.');
        state.reload();
      })
      .catch(() => toast.push('error', 'Could not check the payment'));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (state.loading && !state.data) return <LoadingState />;
  if (state.error || !state.data) {
    return <ErrorState message={state.error ?? 'Could not load billing'} onRetry={state.reload} />;
  }
  const { balance, currency, limits, entries, enabled, started_at, fee, cap } = state.data;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const started = await pay.run(Number(amount));
    if (started) window.location.assign(started.url);
  };

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <StatTile label="Credit balance" value={formatMoney(balance, currency)} />
      <Card>
        <div className="field-label">What credit is for</div>
        <p>
          Credit pays Shwari's fee when an agent or your booking page takes a booking or order for you:{' '}
          <strong>{formatMoney(fee, currency)}</strong> each, never more than {formatMoney(cap, currency)} a month.
          You add it in advance because M-Pesa cannot be charged without you approving each payment.
          What your customers pay you does not come through here. <a href="/pricing">Full pricing</a>.
        </p>
        {started_at ? <p>Charging started {formatDateTime(started_at)}.</p> : (
          <>
            <p>Nothing is charged until the owner agrees. Bookings and orders taken before then are free.</p>
            {accept.error && <InlineError message={accept.error} />}
            {isOwner && (
              <Button variant="solid" loading={accept.busy} onClick={async () => { if (await accept.run()) state.reload(); }}>
                Agree and start paying per booking
              </Button>
            )}
          </>
        )}
        {balance < 0 && <p><strong>Your balance is below zero.</strong> Please add credit. Your agents keep answering.</p>}
      </Card>
      {isAdmin && enabled && (
        <Card>
          <form onSubmit={submit} style={{ display: 'grid', gap: 12 }}>
            <Field label={`Add credit (${currency})`} htmlFor="topup" hint={`${limits.min} to ${limits.max}. You pay on Paystack's page.`}>
              <Input id="topup" type="number" min={limits.min} max={limits.max} step="0.01" required
                value={amount} onChange={(e) => setAmount(e.target.value)} />
            </Field>
            {pay.error && <InlineError message={pay.error} />}
            <div><Button type="submit" variant="solid" loading={pay.busy}>Pay with Paystack</Button></div>
          </form>
        </Card>
      )}
      {!enabled && <Card>Online top-up is not set up yet.</Card>}
      <Card>
        <div className="field-label">History</div>
        {entries.length === 0 ? <p>Nothing yet.</p> : entries.map((row) => (
          <div key={row.id} style={{ display: 'flex', justifyContent: 'space-between', gap: 12, padding: '8px 0' }}>
            <span>{KIND[row.kind] ?? row.kind} · {formatDateTime(row.created_at)}</span>
            <strong>{formatMoney(Number(row.amount), row.currency)}</strong>
          </div>
        ))}
      </Card>
    </div>
  );
}
