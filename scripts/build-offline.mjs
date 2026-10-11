import {build} from 'esbuild';
import {mkdir, writeFile, readFile, copyFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
await mkdir('public/offline-assets', {recursive: true});
const result = await build({
  entryPoints: ['src/offline/app.tsx'],
  bundle: true,
  write: false,
  minify: true,
  format: 'iife',
  platform: 'browser',
  target: ['es2022'],
  define: {'process.env.NODE_ENV': '"production"'},
  tsconfig: 'tsconfig.json',
});
const js = result.outputFiles[0].contents,
  hash = createHash('sha256').update(js).digest('hex').slice(0, 12),
  jsPath = `/offline-assets/app-${hash}.js`;
await writeFile(`public${jsPath}`, js);
await copyFile(
  'node_modules/@fontsource/ibm-plex-sans-arabic/files/ibm-plex-sans-arabic-arabic-400-normal.woff2',
  'public/offline-assets/ibm-plex-sans-arabic.woff2'
);
const css = await readFile('src/offline/styles.css', 'utf8'),
  cssHash = createHash('sha256').update(css).digest('hex').slice(0, 12),
  cssPath = `/offline-assets/style-${cssHash}.css`;
await writeFile(`public${cssPath}`, css);
const shell = `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="theme-color" content="#2563eb"><title>مسار · العمل دون إنترنت</title><link rel="manifest" href="/manifest.webmanifest"><link rel="apple-touch-icon" href="/icons/icon-192.png"><link rel="stylesheet" href="${cssPath}"></head><body><div id="app">جارٍ فتح مساحة العمل المحلية…</div><script src="${jsPath}" defer></script></body></html>`;
await writeFile('public/offline-shell.html', shell);
const resources = [
  '/offline-shell.html',
  jsPath,
  cssPath,
  '/offline-assets/ibm-plex-sans-arabic.woff2',
  '/manifest.webmanifest',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
];
const version = createHash('sha256').update(shell).update(css).update(js).digest('hex').slice(0, 16);
await writeFile(
  'public/sw.js',
  `const CACHE='teacherpro-shell-${version}';const ASSETS=${JSON.stringify(resources)};self.addEventListener('install',e=>e.waitUntil(caches.open(CACHE).then(c=>c.addAll(ASSETS))));self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith('teacherpro-shell-')&&k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));self.addEventListener('message',e=>{if(e.data==='ACTIVATE')self.skipWaiting()});self.addEventListener('fetch',e=>{const u=new URL(e.request.url);if(e.request.method!=='GET'||u.origin!==self.location.origin)return;if(ASSETS.includes(u.pathname)&&!u.search){e.respondWith(caches.open(CACHE).then(async c=>(await c.match(u.pathname))||fetch(e.request)));return;}if(e.request.mode==='navigate')e.respondWith(fetch(e.request).catch(()=>caches.open(CACHE).then(c=>c.match('/offline-shell.html'))));});`
);
console.log(`Offline shell ${version} built; no authenticated HTML or API cache.`);
