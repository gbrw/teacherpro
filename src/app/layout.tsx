import type {Metadata} from 'next';
import {preload} from 'react-dom';
import './globals.css';
import {ar} from '@/i18n/ar';
import {headers} from 'next/headers';
import {LocalAccountGuard} from '@/components/local-account-guard';
import {DigitsProvider} from '@/components/digits-provider';
import {ArabicValidity} from '@/components/arabic-validity';
import {PwaStart} from '@/components/pwa-start';
import {getDigits} from '@/server/digits';
import {appearanceScript} from '@/lib/palette';
export const metadata: Metadata = {
  title: {default: 'مسار · نظام ذكي لإدارة ومتابعة الطلبة', template: '%s · مسار'},
  description: ar.tagline,
  manifest: '/manifest.webmanifest',
  appleWebApp: {capable: true, title: 'مسار', statusBarStyle: 'default'},
  icons: {apple: '/icons/apple-touch-icon.png'},
};
export default async function RootLayout({children}: {children: React.ReactNode}) {
  const nonce = (await headers()).get('x-nonce') ?? undefined;
  const digits = await getDigits();
  // The three Arabic weights every page uses start downloading with the HTML instead of after the stylesheet,
  // so text shows in its own font sooner (faces declared in globals.css).
  for (const w of [400, 600, 700])
    preload(`/fonts/plex-arabic-${w}.woff2`, {as: 'font', type: 'font/woff2', crossOrigin: 'anonymous'});
  return (
    <html lang="ar" dir="rtl" suppressHydrationWarning>
      <head>
        <script
          nonce={nonce}
          dangerouslySetInnerHTML={{
            // The site's security policy forbids eval, so zod must not probe for it (the probe is reported as a policy
            // violation). zod reads this object as its settings; setting it here costs no download.
            __html: `globalThis.__zod_globalConfig={jitless:true};${appearanceScript}`,
          }}
        />
      </head>
      <body>
        <LocalAccountGuard />
        <ArabicValidity />
        <PwaStart />
        <DigitsProvider value={digits}>{children}</DigitsProvider>
      </body>
    </html>
  );
}
