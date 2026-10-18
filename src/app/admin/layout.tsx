import type {Metadata, Viewport} from 'next';
// The administrators' dashboard installs as its own app («إدارة مسار»): its own icon (dark, with a gold shield),
// name and start page, apart from the teachers' app.
export const metadata: Metadata = {
  title: 'لوحة الإدارة',
  manifest: '/admin.webmanifest',
  appleWebApp: {capable: true, title: 'إدارة مسار', statusBarStyle: 'black'},
  icons: {icon: '/icons/admin-192.png', apple: '/icons/admin-apple-touch-icon.png'},
};
export const viewport: Viewport = {themeColor: '#0f172a'};
export default function AdminLayout({children}: {children: React.ReactNode}) {
  return children;
}
