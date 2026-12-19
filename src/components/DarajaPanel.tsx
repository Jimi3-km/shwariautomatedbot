import React, { useState } from 'react';
import { connectDaraja, disconnectDaraja, getDaraja } from '../lib/api';
import { useAsync, useMutation } from '../hooks';
import { useSession } from '../app/SessionContext';
import { Button, Card, Field, InlineError, Input, Select, useToast } from './ui';

const EMPTY = {
  environment: 'sandbox', kind: 'paybill', shortcode: '', till_number: '',
  consumer_key: '', consumer_secret: '', passkey: '',
};

/** M-Pesa prompts to the customer's phone, paid into the business's own number. */
export function DarajaPanel() {
  const { isOwner } = useSession();
  const toast = useToast();
  const state = useAsync(() => getDaraja(), []);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(EMPTY);
  const connect = useMutation((body: typeof EMPTY) => connectDaraja(body));
  const remove = useMutation(() => disconnectDaraja());
  if (!state.data) return null;
  const { connected, environment, kind, number } = state.data;
  const set = (name: keyof typeof EMPTY) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
    // The two numbers take digits only, so a pasted space or an autofilled email cannot get in.
    setForm({ ...form, [name]: name === 'shortcode' || name === 'till_number' ? e.target.value.replace(/\D/g, '') : e.target.value.trim() });

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (await connect.run(form)) {
      setForm(EMPTY);
      setOpen(false);
      toast.push('success', 'M-Pesa connected');
      state.reload();
    }
  };

  const input = (name: keyof typeof EMPTY, label: string, hint?: string, secret = false) => (
    <Field label={label} htmlFor={`daraja-${name}`} hint={hint}>
      <Input id={`daraja-${name}`} type={secret ? 'password' : 'text'} name={`daraja-${name}`}
        inputMode={secret ? undefined : 'numeric'} autoComplete={secret ? 'new-password' : 'off'} required value={form[name]} onChange={set(name)} />
    </Field>
  );

  return (
    <Card>
      <div className="field-label">M-Pesa prompt (STK push)</div>
      <p>
        {connected
          ? <><strong>On.</strong> Customers get a prompt on their phone and pay your {kind} {number}{environment === 'sandbox' ? ' (test mode, no real money)' : ''}.</>
          : 'Customers get a prompt on their phone, enter their PIN, and the money goes straight to your paybill or till. You need a Safaricom Daraja app.'}
      </p>
      {!isOwner ? <p>Only the owner can change this.</p> : open ? (
        <form onSubmit={submit} style={{ display: 'grid', gap: 12, maxWidth: 420 }}>
          <Field label="Mode" htmlFor="daraja-environment" hint="Start with test. Switch to live after Safaricom approves your app.">
            <Select id="daraja-environment" value={form.environment} onChange={set('environment')}
              options={[{ value: 'sandbox', label: 'Test (sandbox)' }, { value: 'production', label: 'Live' }]} />
          </Field>
          <Field label="You are paid to a" htmlFor="daraja-kind">
            <Select id="daraja-kind" value={form.kind} onChange={set('kind')}
              options={[{ value: 'paybill', label: 'Paybill' }, { value: 'till', label: 'Till (Buy Goods)' }]} />
          </Field>
          {input('shortcode', 'Business shortcode', form.kind === 'till' ? 'The store or head office number, not the till.' : 'Your paybill number. For test mode use 174379.')}
          {form.kind === 'till' && input('till_number', 'Till number')}
          {input('consumer_key', 'Consumer key', 'From your app on developer.safaricom.co.ke.', true)}
          {input('consumer_secret', 'Consumer secret', undefined, true)}
          {input('passkey', 'Passkey', 'Stored encrypted and never shown again.', true)}
          {connect.error && <InlineError message={connect.error} />}
          <div style={{ display: 'flex', gap: 8 }}>
            <Button type="submit" variant="solid" loading={connect.busy}>Connect</Button>
            <Button type="button" variant="subtle" onClick={() => setOpen(false)}>Cancel</Button>
          </div>
        </form>
      ) : (
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <Button variant={connected ? 'outline' : 'solid'} onClick={() => setOpen(true)}>{connected ? 'Change' : 'Connect M-Pesa'}</Button>
          {connected && <Button variant="danger" loading={remove.busy} onClick={async () => { if (await remove.run()) state.reload(); }}>Disconnect</Button>}
        </div>
      )}
    </Card>
  );
}
