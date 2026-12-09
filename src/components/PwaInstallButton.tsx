import { usePwaInstall } from '../hooks/usePwaInstall';

export function PwaInstallButton() {
  const { showButton, install, alreadyPrompted } = usePwaInstall();

  if (!showButton || alreadyPrompted.current) return null;

  return (
    <button
      className="fixed bottom-4 left-1/2 -translate-x-1/2 bg-primary text-white px-4 py-2 rounded shadow hover:bg-primary/90 transition"
      onClick={install}
      aria-label="Install Shwari app"
    >
      {install ? 'Installed ✅' : 'Install Shwari'}
    </button>
  );
}