'use client';
import {useEffect} from 'react';
import {startPwa} from '@/lib/pwa';
// Registers the service worker on every page, so the site opens without internet after any first visit.
export function PwaStart() {
  useEffect(() => startPwa(), []);
  return null;
}
