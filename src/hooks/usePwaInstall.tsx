import { useEffect, useState, useRef } from 'react';

type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<{ outcome: 'accepted' | 'dismissed' }>;
};

export function usePwaInstall() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [showButton, setShowButton] = useState(false);
  const alreadyPrompted = useRef<boolean>(false);

  // Listen for the beforeinstallprompt event fired by the browser
  useEffect(() => {
    const handler = (e: Event) => {
      e.preventDefault();
      const beforeEvent = e as BeforeInstallPromptEvent;
      setDeferredPrompt(beforeEvent);
      setShowButton(true);
    };
    window.addEventListener('beforeinstallprompt', handler);
    return () => window.removeEventListener('beforeinstallprompt', handler);
  }, []);

  // Optional: auto‑prompt after 30 s if the user hasn’t acted
  useEffect(() => {
    if (!deferredPrompt || alreadyPrompted.current) return;
    const timer = setTimeout(() => {
      deferredPrompt.prompt().then((result) => {
        alreadyPrompted.current = true;
        setShowButton(false);
      });
      setShowButton(false);
    }, 30_000);
    return () => clearTimeout(timer);
  }, [deferredPrompt]);

  const install = async () => {
    if (!deferredPrompt || alreadyPrompted.current) return false;
    alreadyPrompted.current = true;
    await deferredPrompt.prompt();
    const outcome = await deferredPrompt.userChoice; // { outcome: 'accepted' | 'dismissed' }
    setShowButton(false);
    return outcome.outcome === 'accepted';
  };

  return { deferredPrompt, showButton, install, alreadyPrompted };
}