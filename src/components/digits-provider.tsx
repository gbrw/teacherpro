'use client';
import {createContext, useContext, useEffect, type ReactNode} from 'react';
import type {Digits} from '@/lib/digits';
// Loaded with every page (this provider is in the root layout), before any form validates.
import '@/lib/zod-config';
const DigitsContext = createContext<Digits>('arab');
const latin = '0123456789',
  hindi = '٠١٢٣٤٥٦٧٨٩';
// Rewrites every digit shown on the page to the chosen system, so screens that print raw numbers or locale dates
// follow the setting too. Form fields, codes and addresses written left-to-right (emails, receipts, links), and
// anything marked data-digits="keep" stay as they are.
export function convertDigits(text: string, to: Digits) {
  return to === 'arab'
    ? text.replace(/[0-9]/g, d => hindi[Number(d)])
    : text.replace(/[٠-٩]/g, d => latin[hindi.indexOf(d)]);
}
function untouched(node: Node, text: string) {
  for (let el = node.parentElement; el; el = el.parentElement) {
    if (['INPUT', 'TEXTAREA', 'SCRIPT', 'STYLE', 'CODE', 'PRE'].includes(el.tagName)) return true;
    if (el.isContentEditable || el.dataset.digits === 'keep') return true;
    // A left-to-right number (a grade, a percentage) follows the setting; a left-to-right code or address does not.
    if (el.getAttribute('dir') === 'ltr' && /[A-Za-z@/:_]/.test(text)) return true;
    // An option without a value attribute submits its text, so its digits must stay untouched.
    if (el.tagName === 'OPTION' && !el.hasAttribute('value')) return true;
  }
  return false;
}
function normalize(root: Node, to: Digits) {
  const fix = (n: Node) => {
    const v = n.nodeValue;
    if (!v || !/[0-9٠-٩]/.test(v) || untouched(n, v)) return;
    const next = convertDigits(v, to);
    if (next !== v) n.nodeValue = next;
  };
  if (root.nodeType === Node.TEXT_NODE) return fix(root);
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) fix(n);
}
export function DigitsProvider({value, children}: {value: Digits; children: ReactNode}) {
  useEffect(() => {
    let observer: MutationObserver | undefined, timer: ReturnType<typeof setTimeout> | undefined;
    // Start only once the page has loaded and React has hydrated the streamed parts; changing server-rendered text
    // before that makes React discard it.
    const start = () => {
      normalize(document.body, value);
      observer = new MutationObserver(records => {
        for (const r of records) {
          if (r.type === 'characterData') normalize(r.target, value);
          else r.addedNodes.forEach(n => normalize(n, value));
        }
      });
      observer.observe(document.body, {subtree: true, childList: true, characterData: true});
    };
    // On a slow phone React may still be hydrating after «load»; wait until the browser is idle (hydration runs in
    // tasks, so idle means it has finished), and at most 3 seconds.
    let idle: number | undefined;
    const later = () => {
      timer = setTimeout(() => {
        if ('requestIdleCallback' in window) idle = window.requestIdleCallback(start, {timeout: 3000});
        else start();
      }, 150);
    };
    if (document.readyState === 'complete') later();
    else window.addEventListener('load', later, {once: true});
    return () => {
      window.removeEventListener('load', later);
      clearTimeout(timer);
      if (idle !== undefined) window.cancelIdleCallback(idle);
      observer?.disconnect();
    };
  }, [value]);
  return <DigitsContext.Provider value={value}>{children}</DigitsContext.Provider>;
}
export const useDigits = () => useContext(DigitsContext);
