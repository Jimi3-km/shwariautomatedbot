import React, { useState } from 'react';
import { connectCollection, disconnectCollection, getCollection } from '../lib/api';
import { useAsync, useMutation } from '../hooks';
import { useSession } from '../app/SessionContext';
import { Button, Card, Field, InlineError, Input, useToast } from './ui';

/** The business's own Paystack account: customers pay it, not Shwari. */
export function CollectionPanel() {
  const { isAdmin } = useSession();
  const toast = useToast();
  const state = useAsync(() => getCollection(), []);
  const [key, setKey] = useState('');
  const connect = useMutation((value: string) => connectCollection(value));
  const remove = useMutation(() => disconnectCollection());
  if (!state.data) return null;
  const { connected, live, last4, webhook_url } = state.data;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (await connect.run(key)) {
      setKey('');
      toast.push('success', 'Paystack connected');
      state.reload();
    }
  };

  return (
    <Card>
      <div className="field-label">Online payments to your account</div>
      <p>
        Connect your own Paystack account and customers pay you by M-Pesa or card from your booking page and chats.
        The money goes straight to you. Paystack confirms those payments; you still verify any other.
      </p>
      {connected ? (
        <>
          <p><strong>Connected</strong> ({live ? 'live' : 'test'} key ending {last4}).</p>
          <Field label="Put this webhook URL in your Paystack settings" htmlFor="hook">
            <Input id="hook" readOnly value={webhook_url} onFocus={(e) => e.currentTarget.select()} />
          </Field>
          {isAdmin && (
            <div style={{ marginTop: 12 }}>
              <Button variant="danger" loading={remove.busy} onClick={async () => { await remove.run(); state.reload(); }}>Disconnect</Button>
            </div>
          )}
        </>
      ) : isAdmin ? (
        <form onSubmit={submit} style={{ display: 'grid', gap: 12 }}>
          <Field label="Your Paystack secret key" htmlFor="psk" hint="Stored encrypted and never shown again.">
            <Input id="psk" type="password" autoComplete="off" required value={key} onChange={(e) => setKey(e.target.value)} />
          </Field>
          {connect.error && <InlineError message={connect.error} />}
          <div><Button type="submit" variant="solid" loading={connect.busy}>Connect Paystack</Button></div>
        </form>
      ) : <p>A manager or the owner can connect it.</p>}
    </Card>
  );
}
