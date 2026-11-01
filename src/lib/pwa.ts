'use client';
import {useSyncExternalStore} from 'react';
// The service worker (the site keeps working without internet) is registered on every page as soon as the site
// opens, and the browser's own install offer is kept for the install guide.
type InstallEvent = Event & {prompt: () => Promise<void>};
let offer: InstallEvent | null = null;
const listeners = new Set<() => void>();
const notify = () => listeners.forEach(l => l());
let started = false;
export function startPwa() {
  if (started || typeof window === 'undefined') return;
  started = true;
  window.addEventListener('beforeinstallprompt', e => {
    e.preventDefault();
    offer = e as InstallEvent;
    notify();
  });
  window.addEventListener('appinstalled', () => {
    offer = null;
    notify();
  });
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost'))
    navigator.serviceWorker.register('/sw.js', {updateViaCache: 'none'}).catch(() => {});
}
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
// The browser's install offer (Android Chrome, Windows Chrome/Edge), when it has made one.
export const useInstallOffer = () =>
  useSyncExternalStore(
    subscribe,
    () => offer,
    () => null
  );
export async function installNow() {
  if (!offer) return false;
  await offer.prompt();
  offer = null;
  notify();
  return true;
}
// Already opened as an installed app.
export const isInstalled = () =>
  typeof window !== 'undefined' &&
  (window.matchMedia('(display-mode: standalone)').matches ||
    (navigator as Navigator & {standalone?: boolean}).standalone === true);
export type Platform = 'android' | 'iphone' | 'windows';
export function guessPlatform(): Platform {
  if (typeof navigator === 'undefined') return 'windows';
  const ua = navigator.userAgent;
  if (/iPhone|iPad|iPod/i.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return 'iphone';
  if (/Android/i.test(ua)) return 'android';
  return 'windows';
}
