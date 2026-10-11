import {z} from 'zod';
const local = new Set(['localhost', '127.0.0.1', '[::1]']);
const webUrl = z.url().refine(value => {
  try {
    const u = new URL(value);
    return (
      !u.username &&
      !u.password &&
      !u.search &&
      !u.hash &&
      u.pathname === '/' &&
      (u.protocol === 'https:' || (u.protocol === 'http:' && local.has(u.hostname)))
    );
  } catch {
    return false;
  }
});
export const serviceConfigSchema = z.object({
  APP_URL: webUrl,
  NEXT_PUBLIC_SUPABASE_URL: webUrl,
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: z.string().min(20),
  DATABASE_URL: z.url().refine(value => {
    try {
      return ['postgres:', 'postgresql:'].includes(new URL(value).protocol);
    } catch {
      return false;
    }
  }),
  RATE_LIMIT_SECRET: z.string().min(32),
});
