import React, { useEffect, useRef } from 'react';

const SCRIPT = 'https://accounts.google.com/gsi/client';

function loadGoogle(): Promise<any> {
  const w = window as any;
  if (w.google?.accounts?.id) return Promise.resolve(w.google);
  return new Promise((resolve, reject) => {
    const el = document.createElement('script');
    el.src = SCRIPT;
    el.async = true;
    el.onload = () => (w.google?.accounts?.id ? resolve(w.google) : reject(new Error('Google did not load')));
    el.onerror = () => { el.remove(); reject(new Error('Google did not load')); };
    document.head.appendChild(el);
  });
}

/**
 * Google's own sign-in button. It signs the person in on this domain, so Google
 * names this app and not the sign-in service behind it.
 */
export function GoogleIdButton({ clientId, signUp, onToken, onUnavailable }: {
  clientId: string;
  signUp: boolean;
  onToken: (token: string, nonce: string) => void;
  onUnavailable: () => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const handlers = useRef({ onToken, onUnavailable });
  handlers.current = { onToken, onUnavailable };

  useEffect(() => {
    let gone = false;
    (async () => {
      // Google is given the hash and the sign-in service the original, so a
      // token taken from somewhere else is refused.
      const nonce = Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) => b.toString(16).padStart(2, '0')).join('');
      const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(nonce));
      const hashed = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
      const google = await loadGoogle();
      if (gone || !box.current) return;
      google.accounts.id.initialize({
        client_id: clientId,
        nonce: hashed,
        callback: (r: { credential: string }) => handlers.current.onToken(r.credential, nonce),
      });
      box.current.replaceChildren();
      google.accounts.id.renderButton(box.current, {
        theme: 'outline',
        size: 'large',
        text: signUp ? 'signup_with' : 'signin_with',
        width: Math.min(box.current.clientWidth || 320, 400),
      });
    })().catch(() => { if (!gone) handlers.current.onUnavailable(); });
    return () => { gone = true; };
  }, [clientId, signUp]);

  return <div ref={box} style={{ display: 'flex', justifyContent: 'center', minHeight: 40, width: '100%', colorScheme: 'light' }} />;
}
