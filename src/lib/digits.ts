// Number system for display: Hindi/Eastern digits (١٢٣, the Arabic default) or Latin digits (123).
// The choice is a per-browser preference kept in a cookie so server and client render the same digits.
export type Digits = 'arab' | 'latn';
export const digitsCookie = 'masar-digits';
export const parseDigits = (value?: string | null): Digits => (value === 'latn' ? 'latn' : 'arab');
export const numberLocale = (d: Digits) => (d === 'latn' ? 'ar-IQ-u-nu-latn' : 'ar-IQ');
export const formatNumber = (n: number, d: Digits, options?: Intl.NumberFormatOptions) =>
  new Intl.NumberFormat(numberLocale(d), options).format(n);
// Browser only: remembers the choice for a year.
export function saveDigits(d: Digits) {
  document.cookie = `${digitsCookie}=${d}; path=/; max-age=31536000; samesite=lax`;
}
