import {it, expect} from 'vitest';
import {deploymentChecks} from '@/lib/deployment-checks';
const env = {
  APP_URL: 'https://school.example',
  NEXT_PUBLIC_SUPABASE_URL: 'https://project.supabase.co',
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'a'.repeat(30),
  DATABASE_URL: 'postgresql://teacherpro_app:secret@db.example/app?sslmode=require',
  RATE_LIMIT_SECRET: 'x'.repeat(32),
  ENABLE_LOCAL_DEMO: 'false',
  PAYMENTS_MODE: 'test',
};
it('production preflight accepts HTTPS, TLS and disabled demo without emitting secrets', () => {
  const result = deploymentChecks(env, 'production');
  expect(result.ready).toBe(true);
  expect(JSON.stringify(result)).not.toContain('secret');
  expect(JSON.stringify(result)).not.toContain('db.example');
});
it('requires all service configuration without revealing invalid values', () => {
  const result = deploymentChecks({APP_URL: 'not-a-secret-url'});
  expect(result.ready).toBe(false);
  expect(result.checks.filter(c => !c.ok).map(c => c.key)).toContain('DATABASE_URL');
  expect(JSON.stringify(result)).not.toContain('not-a-secret-url');
});
it('production rejects local demos, owner credentials, unencrypted database and live payment mode', () => {
  const result = deploymentChecks(
    {
      ...env,
      APP_URL: 'http://localhost:3000',
      ENABLE_LOCAL_DEMO: 'true',
      MIGRATION_DATABASE_URL: 'postgresql://owner:private@localhost/app',
      DATABASE_URL: 'postgresql://localhost/app',
      PAYMENTS_MODE: 'live',
    },
    'production'
  );
  expect(result.ready).toBe(false);
  expect(result.checks.filter(c => !c.ok).map(c => c.key)).toEqual(
    expect.arrayContaining([
      'HTTPS_APP_ORIGIN',
      'LOCAL_DEMO_DISABLED',
      'OWNER_SECRET_NOT_DEPLOYED',
      'DATABASE_TLS_REQUIRED',
      'NO_LIVE_PAYMENT_MODE',
    ])
  );
});
