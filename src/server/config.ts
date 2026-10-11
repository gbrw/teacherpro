import 'server-only';
import {serviceConfigSchema as schema} from '@/lib/service-config';
export function readiness() {
  const result = schema.safeParse(process.env);
  return result.success;
}
export function config() {
  const parsed = schema.safeParse(process.env);
  if (!parsed.success) throw new Error('SERVICE_NOT_CONFIGURED');
  return parsed.data;
}
