import React, { useEffect, useState } from 'react';
import { CalendarDays } from 'lucide-react';
import {
  getGoogleStatus, startGoogleConnect, completeGoogleConnect, disconnectGoogle,
} from '../lib/api/google';
import { useAsync, useMutation } from '../hooks';
import { detectInAppBrowser, type InAppBrowser } from '../lib/inAppBrowser';
import { OpenInBrowserDialog } from './ConnectHelp';
import { Button, Card, ConfirmDialog, InlineError, Pill, useToast } from './ui';

/** The owner's Google Calendar, on the Integrations page. */
export function GoogleCalendarCard({ isAdmin }: { isAdmin: boolean }) {
  const toast = useToast();
  const state = useAsync(() => getGoogleStatus(), []);
  const [confirming, setConfirming] = useState(false);
  const [wrongBrowser, setWrongBrowser] = useState<InAppBrowser | null>(null);

  const finish = useMutation(async ({ code, token }: { code: string; token: string }) => {
    const { email } = await completeGoogleConnect(code, token);
    toast.push('success', email ? `Connected ${email}.` : 'Google Calendar connected.');
    state.reload();
  });

  // Google sends the browser back with the result after the "#".
  useEffect(() => {
    const params = new URLSearchParams(window.location.hash.slice(1));
    const code = params.get('google_code');
    const token = params.get('google_state');
    const error = params.get('google_error');
    if (!code && !error) return;
    window.history.replaceState({}, '', window.location.pathname);
    if (error) toast.push('info', error === 'expired' ? 'That took too long. Please try again.' : 'That connection was cancelled.');
    else if (code && token) finish.run({ code, token });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const connect = useMutation(async () => {
    // Google refuses to sign in inside another app's built-in browser.
    const inApp = detectInAppBrowser();
    if (inApp) { setWrongBrowser(inApp); return; }
    const { authorize_url } = await startGoogleConnect();
    window.location.href = authorize_url;
  });

  const disconnect = useMutation(async () => {
    await disconnectGoogle();
    toast.push('success', 'Google Calendar disconnected.');
    setConfirming(false);
    state.reload();
  });

  const s = state.data;
  // Nothing to offer until the platform has its Google keys.
  if (!s || (!s.available && !s.connected)) return null;

  return (
    <>
      <div className="section-label">Calendar</div>
      <Card>
        <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12 }}>
          <CalendarDays size={18} style={{ marginTop: 3, flexShrink: 0 }} />
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <h2 style={{ fontSize: 14.5, fontWeight: 600 }}>Google Calendar and Meet</h2>
              <Pill tone={s.connected ? 'success' : s.broken ? 'warning' : 'neutral'} dot>
                {s.connected ? 'Connected' : s.broken ? 'Reconnect needed' : 'Not connected'}
              </Pill>
            </div>
            <p style={{ fontSize: 12.5, color: 'var(--text-2)', marginTop: 3, lineHeight: 1.5 }}>
              Bookings go into a "Shwari bookings" calendar in your Google account, and online services get a Meet link.
              Shwari sees when you are busy, never what your own events are.
            </p>
            {s.email && <p style={{ fontSize: 12.5, marginTop: 6 }}>{s.email}</p>}
            {s.connected && s.waiting > 0 && (
              <p className="field-hint" style={{ marginTop: 4 }}>
                {s.waiting} upcoming {s.waiting === 1 ? 'booking is' : 'bookings are'} still being copied.
              </p>
            )}
            <InlineError message={connect.error || finish.error || disconnect.error} />
          </div>
          {isAdmin ? (
            s.connected
              ? <Button size="sm" variant="subtle" onClick={() => setConfirming(true)}>Disconnect</Button>
              : <Button size="sm" variant="solid" loading={connect.busy || finish.busy} onClick={() => connect.run()}>
                  {s.broken ? 'Reconnect' : 'Connect'}
                </Button>
          ) : (
            <span style={{ fontSize: 11.5, color: 'var(--text-3)' }}>Admins only</span>
          )}
        </div>
      </Card>

      <OpenInBrowserDialog browser={wrongBrowser} onClose={() => setWrongBrowser(null)} />
      <ConfirmDialog
        open={confirming}
        title="Disconnect Google Calendar?"
        body="New bookings will stay in Shwari only. Events already in your calendar stay there."
        confirmLabel="Disconnect"
        busy={disconnect.busy}
        onCancel={() => setConfirming(false)}
        onConfirm={() => disconnect.run(undefined)}
      />
    </>
  );
}
