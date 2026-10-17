import type {Metadata} from 'next';
import '@fontsource/ibm-plex-sans-arabic/arabic-400.css';
import '@fontsource/ibm-plex-sans-arabic/arabic-500.css';
import '@fontsource/ibm-plex-sans-arabic/arabic-600.css';
import '@fontsource/ibm-plex-sans-arabic/arabic-700.css';
import '@fontsource/ibm-plex-sans-arabic/latin-400.css';
import '@fontsource/ibm-plex-sans-arabic/latin-600.css';
import '@fontsource/ibm-plex-sans-arabic/latin-700.css';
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
  return (
    <html lang="ar" dir="rtl" suppressHydrationWarning>
      <head>
        <script
          nonce={nonce}
          dangerouslySetInnerHTML={{
            __html: appearanceScript,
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
