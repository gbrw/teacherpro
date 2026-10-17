'use client';
import {useSyncExternalStore} from 'react';

// iPhone and iPad (including iPads that report themselves as a Mac). Their browsers print unreliably from a page,
// so printing goes through a PDF and the share sheet, which offers «طباعة» and «حفظ في الملفات».
export const isApple = () =>
  typeof navigator !== 'undefined' &&
  (/iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1));
const noSubscribe = () => () => {};
// Read after hydration, so the server and the first render agree.
export const useApple = () => useSyncExternalStore(noSubscribe, isApple, () => false);
