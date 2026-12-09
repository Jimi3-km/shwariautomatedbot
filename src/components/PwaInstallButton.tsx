import { usePwaInstall } from '../hooks/usePwaInstall';

export function PwaInstallButton() {
  const {
    showAndroidButton,
    showiOSButton,
    installAndroid,
    installiOS,
    showInstallUI,
    alreadyAndroidPrompted,
    alreadyIOSBannerShown,
  } = usePwaInstall();

  // If neither platform has anything to show, render nothing.
  if (!showInstallUI) return null;

  // Decide which handler to bind based on the device.
  const handleInstall = async () => {
    // iOS may have already shown its banner – skip if so.
    if (alreadyIOSBannerShown.current && !showAndroidButton) return;

    // Android path
    if (showAndroidButton && !alreadyAndroidPrompted.current) {
      await installAndroid();
      return;
    }

    // iOS path – open Share sheet (the “Add to Home Screen” entry will appear)
    await installiOS();
  };

  return (
    <button
      className="fixed bottom-4 left-1/2 -translate-x-1/2 bg-primary text-white px-4 py-2 rounded shadow hover:bg-primary/90 transition"
      onClick={handleInstall}
      aria-label="Install Shwari app"
    >
      {alreadyAndroidPrompted.current || alreadyIOSBannerShown.current
        ? 'Installed ✅'
        : showAndroidButton
          ? 'Install Shwari (Android)'
          : 'Add to Home Screen (iOS)'
      }
    </button>
  );
}