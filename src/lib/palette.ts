// Colour themes: five for light mode and five for dark mode. Each mode remembers its own choice in this browser;
// <html data-palette> holds the active one (see globals.css). The first of each list is the default.
export const lightPalettes = ['ocean', 'emerald', 'violet', 'rose', 'sunset'] as const;
export const darkPalettes = ['night', 'forest', 'grape', 'ember', 'graphite'] as const;
export type Palette = (typeof lightPalettes)[number] | (typeof darkPalettes)[number];
export const paletteSwatch: Record<Palette, [string, string]> = {
  ocean: ['#2563eb', '#f8fafc'],
  emerald: ['#047857', '#f6faf8'],
  violet: ['#7c3aed', '#faf8ff'],
  rose: ['#e11d48', '#fff8f9'],
  sunset: ['#b45309', '#fffbf5'],
  night: ['#60a5fa', '#0b1120'],
  forest: ['#34d399', '#07140f'],
  grape: ['#a78bfa', '#120b1f'],
  ember: ['#fb923c', '#1a0d08'],
  graphite: ['#e4e4e7', '#0f0f10'],
};
const key = (dark: boolean) => (dark ? 'teacherpro-palette-dark' : 'teacherpro-palette-light');
export function storedPalette(dark: boolean): Palette {
  try {
    const v = localStorage.getItem(key(dark));
    const list: readonly string[] = dark ? darkPalettes : lightPalettes;
    if (v && list.includes(v)) return v as Palette;
  } catch {
    /* Browser storage is optional. */
  }
  return dark ? 'night' : 'ocean';
}
// Applies a mode and its remembered (or given) theme to the page and remembers both.
export function applyAppearance(dark: boolean, palette = storedPalette(dark)) {
  const html = document.documentElement;
  html.classList.toggle('dark', dark);
  html.dataset.palette = palette;
  try {
    localStorage.setItem('teacherpro-theme', dark ? 'dark' : 'light');
    localStorage.setItem(key(dark), palette);
  } catch {
    /* Appearance still applies to this page when storage is blocked. */
  }
}
// Runs before the page paints (inline in the root layout) so there is no flash of the wrong colours.
export const appearanceScript = `try{var d=localStorage.getItem('teacherpro-theme')==='dark',h=document.documentElement;if(d)h.classList.add('dark');var p=localStorage.getItem(d?'teacherpro-palette-dark':'teacherpro-palette-light');if(p)h.dataset.palette=p}catch(e){}`;
