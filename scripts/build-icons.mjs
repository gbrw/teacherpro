// Renders the Masar app icons (PWA, Apple touch, maskable) from the logo SVG with the Playwright browser.
// Run with: PLAYWRIGHT_BROWSERS_PATH=.cache/playwright node scripts/build-icons.mjs
import {chromium} from '@playwright/test';
const mark = `<defs><linearGradient id="t" x1="0" y1="1" x2="1" y2="0"><stop offset="0" stop-color="#2DD4BF"/><stop offset="1" stop-color="#0D9488"/></linearGradient><mask id="m" maskUnits="userSpaceOnUse" x="0" y="0" width="100" height="100"><rect width="100" height="100" fill="#fff"/><path d="M0 100V80Q30 40 96 10H100V100Z" fill="#000"/><path d="M72 100V36L100 18V100Z" fill="#fff"/><path d="M-2 90Q32 46 98 12" stroke="#000" stroke-width="8" fill="none"/></mask></defs><path mask="url(#m)" fill="#fff" d="M6 88V40C6 24 17 13 31 13C40 13 46 18 50 25C54 17 62 12 72 12C85 12 94 22 94 36V80C94 84 91 87 87 87H6Z"/><path fill="url(#t)" d="M8 94Q34 54 90 20Q52 54 34 94Z"/><path fill="#5EEAD4" opacity=".55" d="M8 94Q34 54 90 20Q40 54 19 94Z"/>`;
// rounded: transparent corners ("any" icons); full-bleed: the OS applies its own mask (maskable, Apple).
// admin: the administrators' app (لوحة الإدارة) is told apart on the home screen by a dark night background and a gold
// shield badge, inside the safe area so maskable crops keep it.
const shield = (cx, cy, r) =>
  `<circle cx="${cx}" cy="${cy}" r="${r}" fill="#F59E0B" stroke="#0F172A" stroke-width="${r * 0.16}"/><svg x="${cx - r * 0.58}" y="${cy - r * 0.6}" width="${r * 1.16}" height="${r * 1.2}" viewBox="0 0 24 24"><path fill="#0F172A" d="M12 1.5 21 5v6.2c0 5.4-3.8 9.8-9 11.3-5.2-1.5-9-5.9-9-11.3V5z"/><path fill="none" stroke="#F59E0B" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" d="m7.8 12 2.9 2.9 5.5-5.6"/></svg>`;
const icon = (size, {rounded, scale, admin = false}) => {
  const inner = size * scale;
  const offset = (size - inner) / 2;
  const [from, to] = admin ? ['#1E1B4B', '#020617'] : ['#2563EB', '#1E3A8A'];
  const badge = admin ? shield(offset + inner * 0.86, offset + inner * 0.86, inner * 0.24) : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}"><defs><linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${from}"/><stop offset="1" stop-color="${to}"/></linearGradient></defs><rect width="${size}" height="${size}" rx="${rounded ? size * 0.22 : 0}" fill="url(#bg)"/><svg x="${offset}" y="${offset}" width="${inner}" height="${inner}" viewBox="0 0 100 100">${mark}</svg>${badge}</svg>`;
};
const outputs = [
  ['public/icons/icon-192.png', 192, {rounded: true, scale: 0.66}],
  ['public/icons/icon-512.png', 512, {rounded: true, scale: 0.66}],
  ['public/icons/maskable-512.png', 512, {rounded: false, scale: 0.5}],
  ['public/icons/apple-touch-icon.png', 180, {rounded: false, scale: 0.6}],
  ['public/icons/admin-192.png', 192, {rounded: true, scale: 0.62, admin: true}],
  ['public/icons/admin-512.png', 512, {rounded: true, scale: 0.62, admin: true}],
  ['public/icons/admin-maskable-512.png', 512, {rounded: false, scale: 0.48, admin: true}],
  ['public/icons/admin-apple-touch-icon.png', 180, {rounded: false, scale: 0.56, admin: true}],
];
export {icon, outputs};
if (process.argv[1]?.endsWith('build-icons.mjs')) {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  for (const [file, size, options] of outputs) {
    await page.setViewportSize({width: size, height: size});
    await page.setContent(`<html><body style="margin:0;background:transparent">${icon(size, options)}</body></html>`);
    await page.locator('svg').first().screenshot({path: file, omitBackground: true});
    console.log('wrote', file);
  }
  await browser.close();
}
