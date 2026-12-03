import {defineConfig, globalIgnores} from 'eslint/config';
import nextVitals from 'eslint-config-next/core-web-vitals';
import nextTs from 'eslint-config-next/typescript';
export default defineConfig([
  ...nextVitals,
  ...nextTs,
  globalIgnores([
    '.open-next/**',
    '.wrangler/**',
    '.next/**',
    'next-env.d.ts',
    'test-results/**',
    'playwright-report/**',
    '.cache/**',
    'public/offline-assets/**',
    'public/sw.js',
  ]),
]);
