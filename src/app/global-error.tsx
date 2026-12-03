'use client';
import {ar} from '@/i18n/ar';
// Shown only when the page frame itself (the root layout) fails, so it brings its own html and plain styles.
export default function GlobalError({reset}: {reset: () => void}) {
  return (
    <html lang="ar" dir="rtl">
      <body style={{fontFamily: 'system-ui, sans-serif', margin: 0, background: '#f5f5f7', color: '#1d1d1f'}}>
        <main style={{maxWidth: 480, margin: '0 auto', padding: '96px 20px'}}>
          <section style={{background: '#fff', border: '1px solid #e3e3e8', borderRadius: 16, padding: 32}}>
            <h1 style={{fontSize: 20, margin: 0}}>{ar.errorTitle}</h1>
            <p style={{lineHeight: 1.8, fontSize: 14, color: '#5f5f66', margin: '20px 0'}}>{ar.errorDescription}</p>
            <button
              onClick={reset}
              style={{
                minHeight: 44,
                padding: '0 20px',
                border: 0,
                borderRadius: 10,
                background: '#0066cc',
                color: '#fff',
                fontSize: 15,
                cursor: 'pointer',
              }}
            >
              {ar.retry}
            </button>
          </section>
        </main>
      </body>
    </html>
  );
}
