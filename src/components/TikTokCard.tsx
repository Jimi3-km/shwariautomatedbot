import React, { useEffect, useState } from 'react';
import { Music2 } from 'lucide-react';
import {
  getTikTokStatus, startTikTokConnect, completeTikTokConnect, disconnectTikTok,
} from '../lib/api/tiktok';
import { useAsync, useMutation } from '../hooks';
import { detectInAppBrowser, type InAppBrowser } from '../lib/inAppBrowser';
import { OpenInBrowserDialog } from './ConnectHelp';
import { Button, Card, ConfirmDialog, InlineError, Pill, useToast } from './ui';

/**
 * Connecting TikTok is hidden until the business registration documents are in.
 * Set this to false to show the Connect button again.
 */
const HIDE_TIKTOK_CONNECT = true;

/** The business's TikTok account, on the Integrations page. */
export function TikTokCard({ isAdmin }: { isAdmin: boolean }) {
  const toast = useToast();
  const state = useAsync(() => getTikTokStatus(), []);
  const [confirming, setConfirming] = useState(false);
  const [wrongBrowser, setWrongBrowser] = useState<InAppBrowser | null>(null);

  const finish = useMutation(async ({ code, token }: { code: string; token: string }) => {
    const { nickname } = await completeTikTokConnect(code, token);
    toast.push('success', nickname ? `Connected ${nickname}.` : 'TikTok connected.');
    state.reload();
  });

  // TikTok sends the browser back with the result after the "#".
  useEffect(() => {
    const params = new URLSearchParams(window.location.hash.slice(1));
    const code = params.get('tiktok_code');
    const token = params.get('tiktok_state');
    const error = params.get('tiktok_error');
    if (!code && !error) return;
    window.history.replaceState({}, '', window.location.pathname);
    if (error) toast.push('info', error === 'expired' ? 'That took too long. Please try again.' : 'That connection was cancelled.');
    else if (code && token) finish.run({ code, token });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const connect = useMutation(async () => {
    const inApp = detectInAppBrowser();
    if (inApp) { setWrongBrowser(inApp); return; }
    const { authorize_url } = await startTikTokConnect();
    window.location.href = authorize_url;
  });

  const disconnect = useMutation(async () => {
    await disconnectTikTok();
    toast.push('success', 'TikTok disconnected.');
    setConfirming(false);
    state.reload();
  });

  const s = state.data;
  // Nothing to offer until the platform has its TikTok keys.
  if (!s || (!s.available && !s.connected)) return null;
  // An account that is already connected still shows, so it can be disconnected.
  if (HIDE_TIKTOK_CONNECT && !s.connected) return null;

  return (
    <>
      <div className="section-label">TikTok</div>
      <Card>
        <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12 }}>
          <Music2 size={18} style={{ marginTop: 3, flexShrink: 0 }} />
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <h2 style={{ fontSize: 14.5, fontWeight: 600 }}>TikTok</h2>
              <Pill tone={s.connected ? 'success' : s.expired ? 'warning' : 'neutral'} dot>
                {s.connected ? 'Connected' : s.expired ? 'Reconnect needed' : 'Not connected'}
              </Pill>
            </div>
            <p style={{ fontSize: 12.5, color: 'var(--text-2)', marginTop: 3, lineHeight: 1.5 }}>
              Connect your TikTok account so Shwari can post to it. Posting from the calendar is still being built.
            </p>
            {s.nickname && <p style={{ fontSize: 12.5, marginTop: 6 }}>{s.nickname}</p>}
            <InlineError message={connect.error || finish.error || disconnect.error} />
          </div>
          {isAdmin ? (
            s.connected
              ? <Button size="sm" variant="subtle" onClick={() => setConfirming(true)}>Disconnect</Button>
              : <Button size="sm" variant="solid" loading={connect.busy || finish.busy} onClick={() => connect.run()}>
                  {s.expired ? 'Reconnect' : 'Connect'}
                </Button>
          ) : (
            <span style={{ fontSize: 11.5, color: 'var(--text-3)' }}>Admins only</span>
          )}
        </div>
      </Card>

      <OpenInBrowserDialog browser={wrongBrowser} onClose={() => setWrongBrowser(null)} />
      <ConfirmDialog
        open={confirming}
        title="Disconnect TikTok?"
        body="Shwari will no longer be able to post to it. Posts already on TikTok stay there."
        confirmLabel="Disconnect"
        busy={disconnect.busy}
        onCancel={() => setConfirming(false)}
        onConfirm={() => disconnect.run()}
      />
    </>
  );
}
