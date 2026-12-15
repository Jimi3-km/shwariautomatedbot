import * as React from 'react';

/**
 * Colour theme. The user's choice is 'light', 'dark' or 'system' (follow the
 * device). The resolved value is written to <html data-theme>, which the CSS
 * tokens in index.css key off. index.html runs the same logic before first
 * paint so the page never flashes the wrong theme.
 */
export type ThemeChoice = 'light' | 'dark' | 'system';
export type ResolvedTheme = 'light' | 'dark';

const KEY = 'shwari-theme';
const EVT = 'shwari-theme-change';
const META: Record<ResolvedTheme, string> = { dark: '#14151F', light: '#F6F5F1' };

function readChoice(): ThemeChoice {
  try {
    const v = localStorage.getItem(KEY);
    if (v === 'light' || v === 'dark' || v === 'system') return v;
  } catch { /* storage blocked: fall through */ }
  return 'system';
}

function systemTheme(): ResolvedTheme {
  return typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
}

export function applyTheme(choice: ThemeChoice): ResolvedTheme {
  const resolved = choice === 'system' ? systemTheme() : choice;
  const root = document.documentElement;
  root.setAttribute('data-theme', resolved);
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', META[resolved]);
  return resolved;
}

export function useTheme() {
  const [choice, setChoice] = React.useState<ThemeChoice>(readChoice);
  const [resolved, setResolved] = React.useState<ResolvedTheme>(() => applyTheme(readChoice()));

  React.useEffect(() => {
    setResolved(applyTheme(choice));
    if (choice !== 'system') return;
    const mq = window.matchMedia('(prefers-color-scheme: light)');
    const onChange = () => setResolved(applyTheme('system'));
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, [choice]);

  React.useEffect(() => {
    const sync = () => setChoice(readChoice());
    window.addEventListener(EVT, sync);
    window.addEventListener('storage', sync);
    return () => { window.removeEventListener(EVT, sync); window.removeEventListener('storage', sync); };
  }, []);

  const set = React.useCallback((next: ThemeChoice) => {
    try { localStorage.setItem(KEY, next); } catch { /* ignore */ }
    setChoice(next);
    window.dispatchEvent(new Event(EVT)); // keep every ThemeToggle on screen in step
  }, []);

  /** Flip between light and dark from whatever is showing now. */
  const toggle = React.useCallback(() => set(resolved === 'dark' ? 'light' : 'dark'), [resolved, set]);

  return { choice, resolved, set, toggle };
}
