import { useState } from 'react';
import { usePwaInstall } from '../hooks/usePwaInstall';
import { BrandMark } from './BrandMark';

export function PwaInstallButton() {
  const [dismissed, setDismissed] = useState(false);
  const [showSteps, setShowSteps] = useState(false);
  const { showAndroidButton, installAndroid } = usePwaInstall();

  const nav = typeof navigator !== 'undefined' ? navigator : undefined;
  // iPadOS reports itself as a Mac, so touch support tells them apart.
  const isIOS = !!nav && (/iphone|ipad|ipod/i.test(nav.userAgent) || (nav.platform === 'MacIntel' && nav.maxTouchPoints > 1));
  const isStandalone =
    typeof window !== 'undefined' &&
    (window.matchMedia?.('(display-mode: standalone)').matches || (nav as any)?.standalone === true);

  // Customers on a business's booking page are not installing Shwari.
  const onBusinessSite = typeof document !== 'undefined'
    && (!!document.querySelector('meta[name="shwari-site"]') || window.location.pathname.startsWith('/b/'));

  if (onBusinessSite || isStandalone || dismissed || (!showAndroidButton && !isIOS)) return null;

  return (
    <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-50 flex flex-col items-center gap-2">
      {showSteps && (
        // Apple gives no way to install from a button, so say where to tap.
        <ol
          className="rounded-xl shadow-lg text-sm"
          style={{ width: 280, margin: 0, padding: '12px 16px 12px 32px', background: 'var(--surface-2)', color: 'var(--text)', border: '1px solid var(--border)', listStyle: 'decimal', lineHeight: 1.7 }}
        >
          <li>Tap the <strong>Share</strong> button in your browser</li>
          <li>Choose <strong>Add to Home Screen</strong></li>
          <li>Tap <strong>Add</strong></li>
        </ol>
      )}
      <div className="flex items-center gap-2 bg-primary text-white px-4 py-2 rounded-full shadow-lg">
        <BrandMark size={20} />
        <button
          type="button"
          onClick={() => (showAndroidButton ? installAndroid() : setShowSteps((v) => !v))}
          aria-label="Install Shwari Agents app"
          aria-expanded={isIOS ? showSteps : undefined}
          className="text-sm font-semibold whitespace-nowrap"
        >
          {showAndroidButton ? 'Install Shwari Agents' : 'Add to Home Screen'}
        </button>
        <button
          type="button"
          onClick={() => setDismissed(true)}
          aria-label="Dismiss install prompt"
          className="text-white/80 hover:text-white text-sm leading-none px-1"
        >
          ×
        </button>
      </div>
    </div>
  );
}
