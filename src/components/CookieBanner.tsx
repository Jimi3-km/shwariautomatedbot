import { useEffect, useState } from 'react';

const KEY = 'shwari_cookie_consent_v1';

export function CookieBanner() {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    try {
      if (!localStorage.getItem(KEY)) setVisible(true);
    } catch { /* ignore */ }
  }, []);

  if (!visible) return null;

  const record = (accepted: boolean) => {
    try {
      localStorage.setItem(KEY, JSON.stringify({ accepted, version: '2026-12-14-draft', at: new Date().toISOString() }));
    } catch { /* ignore */ }
    setVisible(false);
    fetch('/api/gdpr/consent', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        subject_id: 'browser_' + Math.random().toString(36).slice(2, 10),
        analytics_granted: accepted,
        marketing_granted: accepted,
      }),
    }).catch(() => undefined);
  };

  return (
    <div
      role="dialog"
      aria-label="Cookie consent"
      style={{
        position: 'fixed', bottom: 16, left: 16, right: 16, maxWidth: 520, zIndex: 100,
        background: 'var(--surface)', color: 'var(--text)', border: '1px solid var(--border-2)',
        borderRadius: 12, padding: 16, boxShadow: 'var(--shadow-lg)',
        fontSize: 13, lineHeight: 1.5,
      }}
    >
      <p style={{ margin: '0 0 12px' }}>
        We use essential cookies to run this site. Optional analytics cookies are off unless you accept them.{' '}
        <a href="/cookies" style={{ color: 'var(--accent-text)', textDecoration: 'underline' }}>Cookie Policy (DRAFT)</a>
      </p>
      <div style={{ display: 'flex', gap: 10 }}>
        <button
          type="button"
          onClick={() => record(true)}
          style={{ flex: 1, padding: '8px 14px', borderRadius: 8, border: 0, background: 'var(--accent)', color: 'var(--on-accent)', fontWeight: 600, cursor: 'pointer' }}
        >
          Accept
        </button>
        <button
          type="button"
          onClick={() => record(false)}
          style={{ flex: 1, padding: '8px 14px', borderRadius: 8, border: '1px solid var(--border-2)', background: 'var(--surface-2)', color: 'var(--text)', fontWeight: 600, cursor: 'pointer' }}
        >
          Reject
        </button>
      </div>
    </div>
  );
}
