import { useEffect, useState, useRef } from 'react';
import { serviceClient } from '../server/supabase';

type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<{ outcome: 'accepted' | 'dismissed' }>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
};

/**
 * Hook that handles PWA install UI for:
 *   • Android – native beforeinstallprompt bubble
 *   • iOS     – Share‑sheet “Add to Home Screen” entry
 *
 * Also exports a helper to upload a logo file to the Supabase "logos" bucket
 * and return its public URL.
 */
export function usePwaInstall() {
  /* ---------- Android state ---------- */
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [showAndroidButton, setShowAndroidButton] = useState(false);
  const alreadyAndroidPrompted = useRef<boolean>(false);

  /* ---------- iOS state ---------- */
  const iOSInstallSupported = typeof window !== 'undefined' && 'serviceWorker' in navigator;
  const [showiOSButton, setShowiOSButton] = useState(false);
  const alreadyIOSBannerShown = useRef<boolean>(false);

  /* ---------- Android: listen for beforeinstallprompt ---------- */
  useEffect(() => {
    const handler = (e: Event) => {
      e.preventDefault();
      const beforeEvent = e as BeforeInstallPromptEvent;
      setDeferredPrompt(beforeEvent);
      setShowAndroidButton(true);
    };
    window.addEventListener('beforeinstallprompt', handler);
    return () => window.removeEventListener('beforeinstallprompt', handler);
  }, []);

  /* ---------- iOS: check if the page looks like a PWA ---------- */
  useEffect(() => {
    if (!iOSInstallSupported) return;
    // The VitePWA plugin already generates a valid manifest + SW,
    // so on iOS the Share sheet will contain “Add to Home Screen”.
    setShowiOSButton(true);
  }, [iOSInstallSupported]);

  /* ---------- Android: install ---------- */
  const installAndroid = async () => {
    if (!deferredPrompt || alreadyAndroidPrompted.current) return false;
    alreadyAndroidPrompted.current = true;
    await deferredPrompt.prompt();
    const outcome = await deferredPrompt.userChoice; // { outcome: 'accepted' | 'dismissed' }
    setShowAndroidButton(false);
    return outcome.outcome === 'accepted';
  };

  /* ---------- iOS: open Share sheet programmatically ---------- */
  const installiOS = async () => {
    if (alreadyIOSBannerShown.current) return;
    alreadyIOSBannerShown.current = true;

    // Try the Share API – on iOS this brings up the system Share sheet,
    // which always includes “Add to Home Screen” for PWA‑qualified pages.
    if (navigator.share) {
      try {
        await navigator.share({
          title: 'Shwari AI Workforce',
          text: 'Install the Shwari app for WhatsApp/IG/Telegram/WebChat',
          url: window.location.href,
        });
        // After the user dismisses the Share sheet, they can tap “Add to Home Screen”.
        return true;
      } catch (_) {
        // user cancelled – fall through
      }
    }

    // Fallback: on iOS we cannot programmatically add to home screen,
    // but we can set a flag so the UI can show a helpful message.
    // The real action is for the user to use the Share menu.
    setShowiOSButton(false);
    return false;
  };

  /* ---------- Unified UI flag ---------- */
  const showInstallUI = showAndroidButton || showiOSButton;

  return {
    /* Android */
    deferredPrompt,
    showAndroidButton,
    installAndroid,
    alreadyAndroidPrompted,

    /* iOS */
    iOSInstallSupported,
    showiOSButton,
    installiOS,
    alreadyIOSBannerShown,

    /* Unified */
    showInstallUI,
  };
}

/** Upload a file to the Supabase "logos" bucket and return its public URL. */
export async function uploadLogoToSupabase(file: File): Promise<string | null> {
  const filePath = `logos/${Date.now()}_${file.name.replace(/\s+/g, '_')}`;
  const { error: upErr } = await serviceClient
    .storage
    .from('logos')
    .upload(filePath, file, { upsert: true });

  if (upErr) {
    console.error('Supabase upload error:', upErr);
    return null;
  }

  const { data } = serviceClient.storage.from('logos').getPublicUrl(filePath);
  return data.publicUrl;
}