import {serviceConfigSchema} from './service-config.ts';
export function deploymentChecks(env: Record<string, string | undefined>, target: 'local' | 'production' = 'local') {
  const parsed = serviceConfigSchema.safeParse(env);
  const invalid = parsed.success ? [] : Array.from(new Set(parsed.error.issues.map(i => String(i.path[0]))));
  const checks: {key: string; ok: boolean}[] = [
    ...[
      'APP_URL',
      'NEXT_PUBLIC_SUPABASE_URL',
      'NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY',
      'DATABASE_URL',
      'RATE_LIMIT_SECRET',
    ].map(key => ({key, ok: !invalid.includes(key)})),
  ];
  if (target === 'production') {
    checks.push(
      {key: 'HTTPS_APP_ORIGIN', ok: env.APP_URL?.startsWith('https://') === true},
      {key: 'LOCAL_DEMO_DISABLED', ok: env.ENABLE_LOCAL_DEMO !== 'true'},
      {key: 'OWNER_SECRET_NOT_DEPLOYED', ok: !env.MIGRATION_DATABASE_URL && !env.TEST_DATABASE_URL}
    );
    let tls = false;
    try {
      tls = ['require', 'verify-ca', 'verify-full'].includes(
        new URL(env.DATABASE_URL ?? '').searchParams.get('sslmode') ?? ''
      );
    } catch {}
    checks.push({key: 'DATABASE_TLS_REQUIRED', ok: tls});
  }
  // This application supports sandbox payments only, never silently enable live.
  checks.push({key: 'NO_LIVE_PAYMENT_MODE', ok: !env.PAYMENTS_MODE || env.PAYMENTS_MODE === 'test'});
  return {target, ready: checks.every(c => c.ok), checks};
}
