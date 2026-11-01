import {NextResponse} from 'next/server';
import {z} from 'zod';
import {AcademicError} from '@/domain/academic';
import {parentMessage, studentSummary} from '@/domain/follow-up';
import {actor} from '@/server/auth';
import {readiness} from '@/server/config';
import {apiError} from '@/server/http';
import {getReports} from '@/server/reports';
import {getSettings} from '@/server/settings';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
// One student's follow-up summary and the ready message for the parent (the student's profile, WhatsApp button).
export async function GET(request: Request) {
  if (!readiness()) return apiError('SERVICE_NOT_CONFIGURED', 503);
  try {
    const u = await actor();
    if (!u) return apiError('UNAUTHENTICATED', 401);
    const params = new URL(request.url).searchParams;
    const wid = z.uuid().safeParse(params.get('workspace')),
      enrollment = z.uuid().safeParse(params.get('enrollment'));
    if (!wid.success || !enrollment.success) return apiError('INVALID_INPUT', 400);
    const [snapshot, settings] = await Promise.all([getReports(u.id, wid.data), getSettings(u.id, wid.data)]);
    const summary = studentSummary(snapshot, enrollment.data);
    if (!summary) return apiError('NOT_FOUND', 404);
    return NextResponse.json(
      {
        summary,
        message: parentMessage(
          summary,
          snapshot.grades.roster.academic.workspace.schoolName,
          settings.profile.fullName
        ),
      },
      {headers: {'Cache-Control': 'no-store'}}
    );
  } catch (e) {
    const code = e instanceof AcademicError ? e.code : e instanceof Error ? e.message : '';
    return ['FORBIDDEN', 'NOT_FOUND', 'WORKSPACE_UNAVAILABLE', 'ACCOUNT_UNAVAILABLE'].includes(code)
      ? apiError('FORBIDDEN', 403)
      : apiError('SERVICE_UNAVAILABLE', 503);
  }
}
