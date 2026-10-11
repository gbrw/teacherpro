'use client';
import {createContext, useContext, type ReactNode} from 'react';
import type {Digits} from '@/lib/digits';
const DigitsContext = createContext<Digits>('arab');
export function DigitsProvider({value, children}: {value: Digits; children: ReactNode}) {
  return <DigitsContext.Provider value={value}>{children}</DigitsContext.Provider>;
}
export const useDigits = () => useContext(DigitsContext);
