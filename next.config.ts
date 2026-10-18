import type {NextConfig} from 'next';
const config: NextConfig = {
  poweredByHeader: false,
  async headers() {
    return [
      {
        source: '/(.*)',
        headers: [
          {key: 'X-Content-Type-Options', value: 'nosniff'},
          {key: 'X-Frame-Options', value: 'DENY'},
          {key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin'},
          {key: 'Permissions-Policy', value: 'camera=(), microphone=(self), geolocation=()'},
          ...(process.env.NODE_ENV === 'production' && process.env.APP_URL?.startsWith('https:')
            ? [{key: 'Strict-Transport-Security', value: 'max-age=31536000; includeSubDomains'}]
            : []),
        ],
      },
      {
        source: '/offline-shell.html',
        headers: [
          {
            key: 'Content-Security-Policy',
            value:
              "default-src 'self'; script-src 'self'; style-src 'self'; font-src 'self'; connect-src 'self'; worker-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
          },
          {key: 'Cache-Control', value: 'no-cache'},
        ],
      },
      {
        source: '/sw.js',
        headers: [
          {key: 'Cache-Control', value: 'no-cache'},
          {key: 'Service-Worker-Allowed', value: '/'},
        ],
      },
    ];
  },
};
export default config;
