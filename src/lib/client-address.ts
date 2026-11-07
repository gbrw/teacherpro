// Who is asking, for the rate limit. Vercel overwrites x-vercel-forwarded-for. On any other host the setting
// TRUSTED_IP_HEADER names the header that the host's own proxy sets and overwrites (for example cf-connecting-ip, or
// x-real-ip); its first value is the address. Without it every visitor shares one conservative bucket, because a header
// a visitor can set freely must never choose their own bucket.
export function clientAddress(request: Request, env: Record<string, string | undefined> = process.env) {
  const name = env.VERCEL ? 'x-vercel-forwarded-for' : env.TRUSTED_IP_HEADER?.trim().toLowerCase();
  if (!name) return 'local';
  const value = request.headers.get(name)?.split(',')[0]?.trim();
  return value || 'unknown';
}
