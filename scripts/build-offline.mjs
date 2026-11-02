import {build} from 'esbuild';
import {mkdir, writeFile, readFile, copyFile, readdir} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
await mkdir('public/offline-assets', {recursive: true});
const result = await build({
  entryPoints: ['src/offline/app.tsx'],
  bundle: true,
  write: false,
  minify: true,
  // ES modules split into parts: the page starts with what it shows; Excel, PDF and other heavy parts load when
  // used. Every part is still cached by the service worker for use without internet.
  format: 'esm',
  splitting: true,
  outdir: 'public/offline-assets',
  entryNames: 'app-[hash]',
  chunkNames: 'part-[hash]',
  // Equations (KaTeX) and the Quran and poetry font (Amiri) bring their own styles and fonts.
  assetNames: 'font-[hash]',
  loader: {'.woff2': 'file', '.woff': 'file', '.ttf': 'file'},
  metafile: true,
  platform: 'browser',
  target: ['es2022'],
  define: {'process.env.NODE_ENV': '"production"'},
  tsconfig: 'tsconfig.json',
  // The sheets shared with the platform import next/navigation; the offline page has its own small stand-in.
  plugins: [
    {
      name: 'next-navigation',
      setup(b) {
        b.onResolve({filter: /^next\/navigation$/}, () => ({path: resolve('src/offline/next-navigation.ts')}));
        b.onResolve({filter: /^next\/link$/}, () => ({path: resolve('src/offline/next-link.tsx')}));
      },
    },
  ],
  logLevel: 'error',
});
const scripts = [];
const styles = [];
let jsPath = '';
const js = createHash('sha256');
for (const file of result.outputFiles) {
  await writeFile(file.path, file.contents);
  const path = '/offline-assets/' + file.path.split(/[\\/]/).pop();
  if (path.endsWith('.css')) styles.push(path);
  // Browsers take the woff2 fonts; the older formats stay on the server, out of the device copy.
  if (!/\.(woff|ttf)$/.test(path)) scripts.push(path);
  if (/[\\/]app-[^\\/]+\.js$/.test(file.path)) jsPath = path;
  js.update(file.contents);
}
if (!jsPath) throw new Error('Offline entry not built');
// The platform's font, in the weights the sheets use.
const fonts = [];
for (const script of ['arabic', 'latin'])
  for (const weight of [400, 500, 600, 700]) {
    const name = `ibm-plex-sans-arabic-${script}-${weight}-normal.woff2`;
    await copyFile(`node_modules/@fontsource/ibm-plex-sans-arabic/files/${name}`, `public/offline-assets/${name}`);
    fonts.push({name, weight, script});
  }
const fontCss = fonts
  .map(
    f =>
      `@font-face{font-family:'IBM Plex Sans Arabic';font-style:normal;font-display:swap;font-weight:${f.weight};src:url('/offline-assets/${f.name}') format('woff2');${f.script === 'arabic' ? 'unicode-range:U+0600-06FF,U+0750-077F,U+0870-088E,U+0890-0891,U+0897-08E1,U+08E3-08FF,U+200C-200E,U+2010-2011,U+204F,U+2E41,U+FB50-FDFF,U+FE70-FE74,U+FE76-FEFC;' : ''}}`
  )
  .join('');
// The platform's own styles (Tailwind and globals.css), so the offline sheets look exactly like the online ones.
const require = createRequire(import.meta.url);
const tailwindPath = require.resolve('@tailwindcss/postcss');
const postcss = (await import(pathToFileURL(createRequire(tailwindPath).resolve('postcss')).href)).default;
const tailwind = (await import(pathToFileURL(tailwindPath).href)).default;
const globals = resolve('src/app/globals.css');
const compiled = await postcss([tailwind({base: process.cwd(), optimize: true})]).process(
  await readFile(globals, 'utf8'),
  {
    from: globals,
  }
);
const css = fontCss + compiled.css,
  cssHash = createHash('sha256').update(css).digest('hex').slice(0, 12),
  cssPath = `/offline-assets/style-${cssHash}.css`;
await writeFile(`public${cssPath}`, css);
const shell = `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="theme-color" content="#2563eb"><title>مسار · العمل دون إنترنت</title><link rel="manifest" href="/manifest.webmanifest"><link rel="apple-touch-icon" href="/icons/icon-192.png"><link rel="stylesheet" href="${cssPath}">${styles.map(p => `<link rel="stylesheet" href="${p}">`).join('')}</head><body><div id="app">جارٍ فتح مساحة العمل المحلية…</div><script type="module" src="${jsPath}"></script></body></html>`;
await writeFile('public/offline-shell.html', shell);
const resources = [
  '/offline-shell.html',
  ...scripts,
  cssPath,
  ...fonts.map(f => `/offline-assets/${f.name}`),
  // Amiri for exam papers (Quran, hadith, poetry), declared in globals.css. The interface font (plex-*) is already in
  // the offline assets above.
  ...(await readdir('public/fonts')).filter(f => f.endsWith('.woff2') && !f.startsWith('plex-')).map(f => `/fonts/${f}`),
  '/manifest.webmanifest',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
];
const version = createHash('sha256').update(shell).update(css).update(js.digest('hex')).digest('hex').slice(0, 16);
await writeFile(
  'public/sw.js',
  `const CACHE='teacherpro-shell-${version}';const ASSETS=${JSON.stringify(resources)};self.addEventListener('install',e=>e.waitUntil(caches.open(CACHE).then(c=>c.addAll(ASSETS))));self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith('teacherpro-shell-')&&k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));self.addEventListener('message',e=>{if(e.data==='ACTIVATE')self.skipWaiting()});self.addEventListener('fetch',e=>{const u=new URL(e.request.url);if(e.request.method!=='GET'||u.origin!==self.location.origin)return;if(ASSETS.includes(u.pathname)&&!u.search){e.respondWith(caches.open(CACHE).then(async c=>(await c.match(u.pathname))||fetch(e.request)));return;}if(e.request.mode==='navigate')e.respondWith(fetch(e.request).catch(()=>caches.open(CACHE).then(c=>c.match('/offline-shell.html'))));});`
);
console.log(`Offline shell ${version} built; no authenticated HTML or API cache.`);
