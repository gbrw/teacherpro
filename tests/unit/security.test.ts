import {it, expect} from 'vitest';
import {serviceConfigSchema} from '../../src/lib/service-config';
import {readBytes, readJson, InvalidBody} from '../../src/lib/http-body';
const config = {
  APP_URL: 'https://school.example',
  NEXT_PUBLIC_SUPABASE_URL: 'https://project.supabase.co',
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'a'.repeat(30),
  DATABASE_URL: 'postgresql://app:password@localhost/db',
  RATE_LIMIT_SECRET: 's'.repeat(32),
};
it('accepts HTTPS services and exact local HTTP hosts', () => {
  expect(serviceConfigSchema.safeParse(config).success).toBe(true);
  expect(serviceConfigSchema.safeParse({...config, APP_URL: 'http://localhost:3000'}).success).toBe(true);
});
it('rejects insecure remote, deceptive host, credentials and invalid database protocol', () => {
  for (const APP_URL of [
    'http://school.example',
    'http://localhost.evil:3000',
    'https://user:pass@school.example',
    'https://school.example/path',
    'file:///tmp/app',
  ])
    expect(serviceConfigSchema.safeParse({...config, APP_URL}).success).toBe(false);
  expect(serviceConfigSchema.safeParse({...config, DATABASE_URL: 'postgres-not-a-url'}).success).toBe(false);
});
it('cancels a stalled body within its total deadline', async () => {
  let cancelled = false;
  const stream = new ReadableStream<Uint8Array>({
    cancel() {
      cancelled = true;
    },
  });
  await expect(readBytes(stream, 100, 15)).rejects.toBeInstanceOf(InvalidBody);
  expect(cancelled).toBe(true);
  expect(stream.locked).toBe(false);
});
it('preserves exact webhook bytes and cancels oversized streams', async () => {
  const input = new Uint8Array([0, 255, 13, 10]);
  expect(await readBytes(new Response(input).body, 4)).toEqual(input);
  await expect(readBytes(new Response(input).body, 3)).rejects.toBeInstanceOf(InvalidBody);
});
it('rejects malformed UTF-8 JSON instead of silently replacing bytes', async () => {
  const request = new Request('http://localhost/api', {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: new Uint8Array([123, 34, 120, 34, 58, 34, 255, 34, 125]),
  });
  await expect(readJson(request, 100)).rejects.toBeInstanceOf(InvalidBody);
});
