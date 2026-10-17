'use client';
import {useSyncExternalStore} from 'react';
// The date written on every report and printout (for example 22/4/2026). It is today's date unless the teacher picks
// another one; a picked date is remembered on this device for the rest of that day, then today's date comes back.
const key = 'masar-print-date';
const listeners = new Set<() => void>();
const pad = (n: number) => String(n).padStart(2, '0');
export const todayIso = () => {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};
function read(): string {
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? 'null') as {value?: string; on?: string} | null;
    if (saved?.on === todayIso() && /^\d{4}-\d{2}-\d{2}$/.test(saved.value ?? '')) return saved.value!;
  } catch {
    /* Browser storage is optional. */
  }
  return todayIso();
}
let current: string | null = null;
const get = () => (current ??= read());
export function setPrintDate(value: string) {
  current = /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : todayIso();
  try {
    localStorage.setItem(key, JSON.stringify({value: current, on: todayIso()}));
  } catch {
    /* Browser storage is optional. */
  }
  listeners.forEach(l => l());
}
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
// '' while the page is rendered on the server.
export const usePrintDate = () => useSyncExternalStore(subscribe, get, () => '');
// «منصة مسار · <link>», at the bottom of every printed or PDF page.
export const pageFooterText = () => `منصة مسار · ${window.location.host}`;
// The date as printed, for files made outside a component (Excel).
export const printDateText = () => formatPrintDate(get());
// 2026-04-22 → 22/4/2026
export const formatPrintDate = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number);
  return y && m && d ? `${d}/${m}/${y}` : '';
};
