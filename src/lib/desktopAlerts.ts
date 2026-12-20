/**
 * Pop-ups from the browser itself. Inside the tab the dashboard draws its own;
 * these are for when the tab is in the background (shown by the page) or the
 * app is closed (pushed by the server to the service worker).
 *
 * The browser asks the person for permission, once, and only after they press
 * a button. Nothing here is ever shown without that permission.
 */

import { getPushKey, removePushSubscription, savePushSubscription } from './api';

export type DesktopAlertsState = 'on' | 'off' | 'blocked' | 'unsupported';

export function desktopAlertsState(): DesktopAlertsState {
  if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';
  if (Notification.permission === 'granted') return 'on';
  if (Notification.permission === 'denied') return 'blocked';
  return 'off';
}

/** Ask the browser for permission. Must be called from a click. */
export async function enableDesktopAlerts(): Promise<DesktopAlertsState> {
  if (desktopAlertsState() === 'unsupported') return 'unsupported';
  try {
    await Notification.requestPermission();
  } catch { /* an old browser that only takes a callback: read the result below */ }
  await syncPush();
  return desktopAlertsState();
}

let pushOn = false;

/** Does the server push to this device? Then the page need not pop up as well. */
export const isPushOn = () => pushOn;

/** An iPhone only allows pop-ups for a site added to the Home Screen. */
export function needsHomeScreen(): boolean {
  if (typeof window === 'undefined') return false;
  const ios = /iPad|iPhone|iPod/.test(navigator.userAgent);
  const installed = window.matchMedia('(display-mode: standalone)').matches
    || (navigator as { standalone?: boolean }).standalone === true;
  return ios && !installed;
}

function keyBytes(base64url: string): Uint8Array<ArrayBuffer> {
  const base64 = base64url.replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(base64 + '='.repeat((4 - (base64.length % 4)) % 4));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

/**
 * Sign this device up for the business being viewed. Does nothing without
 * permission, and failing only means no pop-ups while the app is closed.
 */
export async function syncPush(): Promise<boolean> {
  try {
    if (desktopAlertsState() !== 'on' || !('serviceWorker' in navigator) || !('PushManager' in window)) return false;
    const worker = await navigator.serviceWorker.getRegistration();
    if (!worker) return false;
    const { key } = await getPushKey();
    if (!key) return false;
    const sub = await worker.pushManager.getSubscription()
      ?? await worker.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(key) });
    pushOn = (await savePushSubscription(sub.toJSON())).ok;
    return pushOn;
  } catch {
    return false;
  }
}

/** On signing out: a device nobody is signed in to must not show customer news. */
export async function stopPush(): Promise<void> {
  try {
    const worker = await navigator.serviceWorker?.getRegistration();
    const sub = await worker?.pushManager?.getSubscription();
    if (!sub) return;
    await removePushSubscription(sub.endpoint).catch(() => {});
    await sub.unsubscribe();
    pushOn = false;
  } catch { /* nothing was signed up */ }
}

/**
 * Show one pop-up outside the tab. Does nothing without permission. Resolves to
 * whether the browser took it; the device can still be set to hide it.
 */
export async function showDesktopAlert(
  title: string, body: string, onClick?: () => void, link?: string | null
): Promise<boolean> {
  if (desktopAlertsState() !== 'on') return false;
  const tag = `shwari:${title}:${body}`.slice(0, 120);
  try {
    const n = new Notification(title, { body, tag });
    n.onclick = () => {
      window.focus();
      onClick?.();
      n.close();
    };
    return true;
  } catch {
    // Phone browsers only allow a pop-up through the service worker.
    try {
      const worker = await navigator.serviceWorker?.getRegistration();
      if (!worker) return false;
      await worker.showNotification(title, { body, tag, icon: '/icon-192.png', data: { link: link ?? '/' } });
      return true;
    } catch {
      return false;
    }
  }
}
