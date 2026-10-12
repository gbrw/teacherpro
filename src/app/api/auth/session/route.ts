import {NextResponse} from 'next/server';
import {actor} from '@/server/auth';
import {readiness} from '@/server/config';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
// Keeps an open app signed in: the proxy refreshes the session cookies on this request before they expire.
export async function GET() {
  if (!readiness()) return NextResponse.json({signedIn: false}, {headers: {'Cache-Control': 'no-store'}});
  try {
    return NextResponse.json({signedIn: !!(await actor())}, {headers: {'Cache-Control': 'no-store'}});
  } catch {
    return NextResponse.json({signedIn: null}, {status: 503, headers: {'Cache-Control': 'no-store'}});
  }
}
