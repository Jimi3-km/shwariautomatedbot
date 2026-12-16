/**
 * Keeps an open tab or installed app on the newest deploy. The service worker
 * takes over on its own, but a page already running keeps the old code until it
 * reloads, and an installed app can sit resumed for days without doing so.
 */

let stale = false;
/** Set once something is typed, so a half-filled form is never reloaded away. */
let typed = false;
let held = false;
let resumedAt = 0;

/** The guide holds reloads while it is working. */
export function holdUpdates(on: boolean) {
  held = on;
}

function reloadIfSafe() {
  if (!stale || typed || held || !navigator.onLine) return;
  if (document.querySelector('.guide-open, .modal, .drawer')) return;
  window.location.reload();
}

/** Call on in-app navigation: whatever was typed on the last page is left behind. */
export function updateOnNavigate() {
  typed = false;
  reloadIfSafe();
}

export function keepAppCurrent() {
  if (!('serviceWorker' in navigator)) return;
  const sw = navigator.serviceWorker;
  // The very first worker claiming the page is an install, not an update.
  let controlled = !!sw.controller;
  const check = () => { sw.getRegistration().then((r) => r?.update()).catch(() => {}); };

  sw.addEventListener('controllerchange', () => {
    if (controlled) {
      stale = true;
      // Just reopened: nobody is mid-task yet, so apply it now.
      if (Date.now() - resumedAt < 10_000) reloadIfSafe();
    }
    controlled = true;
  });
  document.addEventListener('input', () => { typed = true; }, true);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    resumedAt = Date.now();
    reloadIfSafe();
    check();
  });
  window.setInterval(check, 30 * 60 * 1000);
}
