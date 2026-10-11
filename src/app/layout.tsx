import type {Metadata} from 'next';
import '@fontsource/cairo/arabic-400.css';
import '@fontsource/cairo/arabic-600.css';
import '@fontsource/cairo/arabic-700.css';
import '@fontsource/cairo/arabic-800.css';
import '@fontsource/cairo/latin-400.css';
import '@fontsource/cairo/latin-700.css';
import './globals.css';
import {ar} from '@/i18n/ar';
import {headers} from 'next/headers';
import {LocalAccountGuard} from '@/components/local-account-guard';
export const metadata: Metadata = {
  title: {default: 'TeacherPro · مساحة المدرّس', template: '%s · TeacherPro'},
  description: ar.tagline,
  manifest: '/manifest.webmanifest',
  appleWebApp: {capable: true, title: 'TeacherPro'},
  icons: {apple: '/icons/icon-192.png'},
};
export default async function RootLayout({children}: {children: React.ReactNode}) {
  const nonce = (await headers()).get('x-nonce') ?? undefined;
  return (
    <html lang="ar" dir="rtl" suppressHydrationWarning>
      <head>
        <script
          nonce={nonce}
          dangerouslySetInnerHTML={{
            __html: `try{if(localStorage.getItem('teacherpro-theme')==='dark')document.documentElement.classList.add('dark')}catch{}`,
          }}
        />
      </head>
      <body>
        <LocalAccountGuard />
        {children}
      </body>
    </html>
  );
}
