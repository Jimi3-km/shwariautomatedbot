import { useEffect, useState } from 'react';

type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<unknown>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
};

/**
 * Android and desktop Chrome offer a native install prompt. iOS has none, so
 * PwaInstallButton shows the Share-menu steps there instead.
 */
export function usePwaInstall() {
  const [prompt, setPrompt] = useState<BeforeInstallPromptEvent | null>(null);

  useEffect(() => {
    const handler = (e: Event) => {
      e.preventDefault();
      setPrompt(e as BeforeInstallPromptEvent);
    };
    window.addEventListener('beforeinstallprompt', handler);
    return () => window.removeEventListener('beforeinstallprompt', handler);
  }, []);

  // A prompt can only be used once.
  const installAndroid = async () => {
    if (!prompt) return;
    setPrompt(null);
    await prompt.prompt();
    await prompt.userChoice;
  };

  return { showAndroidButton: !!prompt, installAndroid };
}
