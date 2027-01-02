import React, { useEffect, useState } from 'react';
import { HardDrive } from 'lucide-react';
import { getDriveStatus, startDriveConnect, completeDriveConnect, disconnectDrive } from '../lib/api/google';
import { useAsync, useMutation } from '../hooks';
import { detectInAppBrowser, type InAppBrowser } from '../lib/inAppBrowser';
import { OpenInBrowserDialog } from './ConnectHelp';
import { Button, Card, ConfirmDialog, InlineError, Pill, useToast } from './ui';

/** The business's own Google Drive, on the Integrations page. */
export function GoogleDriveCard({ isAdmin }: { isAdmin: boolean }) {
  const toast = useToast();
  const state = useAsync(() => getDriveStatus(), []);
  const [confirming, setConfirming] = useState(false);
  const [wrongBrowser, setWrongBrowser] = useState<InAppBrowser | null>(null);

  const finish = useMutation(async ({ code, token }: { code: string; token: string }) => {
    const { email } = await completeDriveConnect(code, token);
    toast.push('success', email ? `Connected ${email}.` : 'Google Drive connected.');
    state.reload();
  });

  // Google sends the browser back with the result after the "#". Errors are
  // announced by the calendar card, which shares the same return address.
  useEffect(() => {
    const params = new URLSearchParams(window.location.hash.slice(1));
    const code = params.get('drive_code');
    const token = params.get('drive_state');
    if (!code || !token) return;
    window.history.replaceState({}, '', window.location.pathname);
    finish.run({ code, token });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const connect = useMutation(async () => {
    // Google refuses to sign in inside another app's built-in browser.
    const inApp = detectInAppBrowser();
    if (inApp) { setWrongBrowser(inApp); return; }
    const { authorize_url } = await startDriveConnect();
    window.location.href = authorize_url;
  });

  const disconnect = useMutation(async () => {
    await disconnectDrive();
    toast.push('success', 'Google Drive disconnected.');
    setConfirming(false);
    state.reload();
  });

  const s = state.data;
  // Nothing to offer until the platform has its Google keys.
  if (!s || (!s.available && !s.connected)) return null;

  return (
    <>
      <div className="section-label">Files</div>
      <Card>
        <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12 }}>
          <HardDrive size={18} style={{ marginTop: 3, flexShrink: 0 }} />
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <h2 style={{ fontSize: 14.5, fontWeight: 600 }}>Google Drive</h2>
              <Pill tone={s.connected ? 'success' : s.broken ? 'warning' : 'neutral'} dot>
                {s.connected ? 'Connected' : s.broken ? 'Reconnect needed' : 'Not connected'}
              </Pill>
            </div>
            <p style={{ fontSize: 12.5, color: 'var(--text-2)', marginTop: 3, lineHeight: 1.5 }}>
              Photos and videos you add are kept in a "Shwari posts" folder in your own Drive, and move to "Posted"
              once they have gone out. Shwari sees only the files it put there.
            </p>
            {s.email && <p style={{ fontSize: 12.5, marginTop: 6 }}>{s.email}</p>}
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
        title="Disconnect Google Drive?"
        body="Your files stay in your Drive, but scheduled posts that use them will not go out until you reconnect."
        confirmLabel="Disconnect"
        busy={disconnect.busy}
        onCancel={() => setConfirming(false)}
        onConfirm={() => disconnect.run()}
      />
    </>
  );
}
