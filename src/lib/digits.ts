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
// A year «2026–2027» or a date «2026-09-01» on a right-to-left page shows reversed («2027–2026», «01-09-2026»),
// with Hindi digits even inside a left-to-right box; so does a range «2026-09-01 — 2027-06-30». A left-to-right mark
// on each side of the dash keeps them in reading order. Only runs holding a four-digit year: «5-10» is left alone.
const dateRun = /[0-9٠-٩]+(?:\u200e?[-–—]\u200e?[0-9٠-٩]+| \u200e?—\u200e? [0-9٠-٩]+)+/g;
export const keepDateOrder = (text: string) =>
  text.replace(dateRun, run =>
    /(?:^|[^0-9٠-٩])[0-9٠-٩]{4}(?![0-9٠-٩])/.test(run.replace(/\u200e/g, ''))
      ? run.replace(/\u200e?([-–—])\u200e?/g, '\u200e$1\u200e')
      : run
  );
// A day as the platform writes it everywhere: dd/mm/yy (2026-09-01 → 01/09/26). Slashes keep it in order on a
// right-to-left page; the page then shows the chosen digits.
export const dayText = (iso: string) => {
  const [y, m, d] = iso.slice(0, 10).split('-');
  return y?.length === 4 && m && d ? `${d}/${m}/${y.slice(2)}` : '';
};
// A moment (a timestamp or Date) as its Baghdad day, dd/mm/yy.
export const instantText = (value: string | number | Date) =>
  dayText(new Intl.DateTimeFormat('en-CA', {timeZone: 'Asia/Baghdad'}).format(new Date(value)));
// Today in Baghdad (YYYY-MM-DD), the same on the server and in the browser whatever their own time zone, so a sheet
// opened at 1 a.m. still opens on today.
export const todayBaghdad = (now: number | Date = Date.now()) =>
  new Intl.DateTimeFormat('en-CA', {timeZone: 'Asia/Baghdad'}).format(now);
