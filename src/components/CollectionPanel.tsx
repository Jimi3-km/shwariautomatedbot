import React, { useState } from 'react';
import { connectCollection, disconnectCollection, getCollection, getPayoutBanks } from '../lib/api';
import { useAsync, useMutation } from '../hooks';
import { useSession } from '../app/SessionContext';
import { Button, Card, Field, InlineError, Input, Select, useToast } from './ui';

/**
 * Online payments, set up without leaving Shwari: say where you want the money,
 * check it, done. Nothing to sign up for and no keys.
 */
export function CollectionPanel() {
  const { isOwner } = useSession();
  const toast = useToast();
  const state = useAsync(() => getCollection(), []);
  const [open, setOpen] = useState(false);
  if (!state.data) return null;
  const { connected, available, currency, bank_name, last4, business_name } = state.data;

  return (
    <Card>
      <div className="field-label">Get paid online</div>
      {connected ? (
        <>
          <p><strong>On.</strong> Customers can pay by M-Pesa or card, and you are paid to {bank_name} ending {last4}.</p>
          <p>A "Pay now" button shows after a booking or order, and your agents send the link for orders in chat.</p>
        </>
      ) : (
        <p>
          Let customers pay by M-Pesa or card and get the money in your own M-Pesa or bank.
          Set it up here in about two minutes. You do not need to open any other account.
        </p>
      )}
      {!available ? (
        <p>
          {currency === 'KES'
            ? 'Online payments are not switched on yet.'
            : `Online payouts are only available to businesses trading in KES for now. Yours is set to ${currency}. Your payment details still work as before.`}
        </p>
      ) : !isOwner ? (
        <p>Only the owner can change where money is paid.</p>
      ) : open ? (
        <SetupSteps
          initialName={business_name}
          onClose={() => setOpen(false)}
          onDone={() => { setOpen(false); toast.push('success', 'Online payments are on'); state.reload(); }}
        />
      ) : (
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <Button variant={connected ? 'outline' : 'solid'} onClick={() => setOpen(true)}>
            {connected ? 'Change where I am paid' : 'Set up online payments'}
          </Button>
          {connected && <TurnOff onDone={state.reload} />}
        </div>
      )}
    </Card>
  );
}

function TurnOff({ onDone }: { onDone: () => void }) {
  const remove = useMutation(() => disconnectCollection());
  return (
    <>
      <Button variant="danger" loading={remove.busy} onClick={async () => { if (await remove.run()) onDone(); }}>Turn off</Button>
      {remove.error && <InlineError message={remove.error} />}
    </>
  );
}

function SetupSteps({ initialName, onClose, onDone }: { initialName: string; onClose: () => void; onDone: () => void }) {
  const banks = useAsync(() => getPayoutBanks(), []);
  const [step, setStep] = useState(1);
  const [code, setCode] = useState('');
  const [number, setNumber] = useState('');
  const [again, setAgain] = useState('');
  const [name, setName] = useState(initialName);
  const [mismatch, setMismatch] = useState(false);
  const connect = useMutation((body: { business_name: string; bank_code: string; account_number: string }) =>
    connectCollection(body));

  const list = banks.data?.banks ?? [];
  const bank = list.find((b) => b.code === code);
  const digits = (v: string) => v.replace(/[\s-]/g, '');
  const label = code === 'MPTILL' ? 'Till number' : code === 'MPESA' ? 'M-Pesa phone number' : 'Account number';

  const next = (e: React.FormEvent) => {
    e.preventDefault();
    if (step === 2 && digits(number) !== digits(again)) { setMismatch(true); return; }
    setMismatch(false);
    setStep(step + 1);
  };

  const finish = async () => {
    if (await connect.run({ business_name: name, bank_code: code, account_number: digits(number) })) onDone();
  };

  return (
    <form onSubmit={next} style={{ display: 'grid', gap: 12, maxWidth: 420 }}>
      <p><strong>Step {step} of 3.</strong>{' '}
        {step === 1 ? 'Where should your money go?' : step === 2 ? 'Enter the details.' : 'Check carefully, then switch on.'}</p>

      {step === 1 && (
        <>
          {banks.error && <InlineError message={banks.error} />}
          <Field label="Paid to" htmlFor="payout-bank" hint="Your M-Pesa phone or till, or your bank.">
            <Select id="payout-bank" required value={code} onChange={(e) => setCode(e.target.value)}
              placeholder={banks.loading ? 'Loading…' : 'Choose one'}
              options={list.map((b) => ({ value: b.code, label: b.name }))} />
          </Field>
        </>
      )}

      {step === 2 && (
        <>
          <Field label={label} htmlFor="payout-number">
            <Input id="payout-number" inputMode="numeric" autoComplete="off" required value={number} onChange={(e) => setNumber(e.target.value)} />
          </Field>
          <Field label={`${label} again`} htmlFor="payout-again" hint="Money sent to a wrong number cannot be got back.">
            <Input id="payout-again" inputMode="numeric" autoComplete="off" required value={again} onChange={(e) => setAgain(e.target.value)} />
          </Field>
          {mismatch && <InlineError message="The two numbers are different." />}
          <Field label="Business name" htmlFor="payout-name">
            <Input id="payout-name" required maxLength={100} value={name} onChange={(e) => setName(e.target.value)} />
          </Field>
        </>
      )}

      {step === 3 && (
        <>
          <p>
            <strong>{name}</strong><br />
            {bank?.name}<br />
            {label}: <strong>{digits(number)}</strong>
          </p>
          <p>Paystack, our payment partner, takes its fee from each payment and sends you the rest.</p>
          {connect.error && <InlineError message={connect.error} />}
        </>
      )}

      <div style={{ display: 'flex', gap: 8 }}>
        {step > 1 && <Button type="button" variant="subtle" onClick={() => setStep(step - 1)}>Back</Button>}
        {step < 3
          ? <Button key="next" type="submit" variant="solid">Continue</Button>
          : <Button key="finish" type="button" variant="solid" loading={connect.busy} onClick={finish}>Switch on</Button>}
        <Button type="button" variant="subtle" onClick={onClose}>Cancel</Button>
      </div>
    </form>
  );
}
