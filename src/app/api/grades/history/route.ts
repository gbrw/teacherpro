import {NextResponse} from 'next/server';
import {z} from 'zod';
import {AcademicError} from '@/domain/academic';
import {actor} from '@/server/auth';
import {readiness} from '@/server/config';
import {apiError} from '@/server/http';
import {gradeHistory} from '@/server/grades';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
const codes: Record<string, number> = {UNAUTHENTICATED: 401, FORBIDDEN: 403, NOT_FOUND: 404};
// GET ?workspace=&book=[&enrollment=] — the latest 200 changes of a grade book, newest first.
export async function GET(request: Request) {
  if (!readiness()) return apiError('SERVICE_NOT_CONFIGURED', 503);
  try {
    const u = await actor();
    if (!u) return apiError('UNAUTHENTICATED', 401);
    const p = new URL(request.url).searchParams;
    const q = z
      .object({workspace: z.uuid(), book: z.uuid(), enrollment: z.uuid().nullable()})
      .safeParse({workspace: p.get('workspace'), book: p.get('book'), enrollment: p.get('enrollment')});
    if (!q.success) return apiError('INVALID_INPUT', 400);
    return NextResponse.json(await gradeHistory(u.id, q.data.workspace, q.data.book, q.data.enrollment), {
      headers: {'Cache-Control': 'no-store'},
    });
  } catch (e) {
    const code = e instanceof AcademicError ? e.code : '';
    return codes[code] ? apiError(code, codes[code]) : apiError('SERVICE_UNAVAILABLE', 503);
  }
}
