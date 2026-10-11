import 'server-only';
import {createHmac} from 'node:crypto';
import {NextResponse} from 'next/server';
import {config} from './config';
import {database, assertRuntime} from './db';
import {recordApiError} from './monitoring';
export function apiError(code: string, status: number) {
  const requestId = crypto.randomUUID();
  recordApiError(status, requestId);
  return NextResponse.json({error: {code}, requestId}, {status, headers: {'Cache-Control': 'no-store'}});
}
export function sameOrigin(request: Request) {
  return request.headers.get('origin') === new URL(config().APP_URL).origin;
}
export async function rateLimit(request: Request, action: string, grading = false) {
  // Vercel overwrites x-vercel-forwarded-for. Other hosts share a conservative bucket.
  const ip = process.env.VERCEL ? (request.headers.get('x-vercel-forwarded-for') ?? 'unknown') : 'local';
  const key = createHmac('sha256', config().RATE_LIMIT_SECRET).update(`${action}:${ip}`).digest('hex');
  const client = await database().connect();
  try {
    await assertRuntime(client);
    const {rows} = await client.query<{allowed: boolean}>(
      grading
        ? 'SELECT private.consume_grade_rate_limit($1) AS allowed'
        : 'SELECT private.consume_rate_limit($1) AS allowed',
      [key]
    );
    return rows[0].allowed;
  } finally {
    client.release();
  }
}
