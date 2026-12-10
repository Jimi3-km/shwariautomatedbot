import { useState } from 'react';
import { usePwaInstall } from '../hooks/usePwaInstall';

export function PwaInstallButton() {
  const [dismissed, setDismissed] = useState(false);
  const {
    showAndroidButton,
    showiOSButton,
    installAndroid,
    installiOS,
    showInstallUI,
    alreadyAndroidPrompted,
    alreadyIOSBannerShown,
  } = usePwaInstall();

  const isStandalone =
    typeof window !== 'undefined' &&
    (window.matchMedia?.('(display-mode: standalone)').matches || (navigator as any).standalone === true);

  if (isStandalone || dismissed || (!showInstallUI && !showiOSButton)) return null;

  const handleInstall = async () => {
    if (showAndroidButton && !alreadyAndroidPrompted.current) {
      await installAndroid();
      return;
    }
    if (!alreadyIOSBannerShown.current) {
      await installiOS();
    }
  };

  return (
    <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-50 flex items-center gap-2 bg-primary text-white px-4 py-2 rounded-full shadow-lg">
      <button
        type="button"
        onClick={handleInstall}
        aria-label="Install Shwari app"
        className="text-sm font-semibold whitespace-nowrap"
      >
        {showAndroidButton ? 'Install Shwari' : 'Add to Home Screen'}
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
  );
}
