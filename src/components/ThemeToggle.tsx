import { Moon, Sun } from 'lucide-react';
import { useTheme } from '../lib/theme';

/** One-tap light/dark switch. Used in the app top bar, the landing nav and the sign-in screen. */
export function ThemeToggle({ className = 'btn-icon', size = 18 }: { className?: string; size?: number }) {
  const { resolved, toggle } = useTheme();
  const toLight = resolved === 'dark';
  return (
    <button
      type="button"
      onClick={toggle}
      className={className}
      aria-label={toLight ? 'Switch to light mode' : 'Switch to dark mode'}
      title={toLight ? 'Light mode' : 'Dark mode'}
      style={{ color: 'var(--text-2)', width: 36, height: 36, flexShrink: 0 }}
    >
      {toLight ? <Sun size={size} /> : <Moon size={size} />}
    </button>
  );
}
