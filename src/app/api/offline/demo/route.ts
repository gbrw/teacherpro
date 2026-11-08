import {NextResponse} from 'next/server';
import {localDemoEnabled} from '@/server/demo';
import {apiError} from '@/server/http';
import {createDemoReports} from '@/demo/report-fixtures';
import {createDemoCalendar} from '@/demo/calendar-fixtures';
import {project, parseOfflineCommand} from '@/offline/store';
import {readJson} from '@/lib/http-body';
import {cookies} from 'next/headers';
import {z} from 'zod';
export const dynamic = 'force-dynamic';
const sessions = new Map<string, {state: ReturnType<typeof createDemoReports>; receipts: Map<string, string>}>();
async function context(create: boolean) {
  const jar = await cookies(),
    parsed = z.uuid().safeParse(jar.get('teacherpro-demo-session')?.value);
  const id = parsed.success ? parsed.data : crypto.randomUUID();
  if (!sessions.has(id)) {
    if (!create) throw new Error('DEMO_SESSION_EXPIRED');
    // The oldest session makes room (a Map keeps insertion order): a busy demo never refuses a new visitor.
    if (sessions.size >= 100) sessions.delete(sessions.keys().next().value!);
    const state = createDemoReports();
    state.calendar = createDemoCalendar(state.grades.roster.academic);
    sessions.set(id, {state, receipts: new Map()});
    jar.set('teacherpro-demo-session', id, {httpOnly: true, sameSite: 'lax', secure: false, path: '/', maxAge: 86400});
  }
  return {id, session: sessions.get(id)!};
}
export async function GET() {
  if (!(await localDemoEnabled())) return apiError('NOT_FOUND', 404);
  try {
    const {id, session} = await context(true);
    const state = session.state;
    return NextResponse.json(
      {actor: id, spaces: [{id: state.grades.roster.academic.workspace.id, name: 'مدرسة تجريبية محلية'}], state},
      {headers: {'Cache-Control': 'no-store'}}
    );
  } catch {
    return apiError('DEMO_LIMIT', 429);
  }
}
export async function POST(request: Request) {
  if (!(await localDemoEnabled())) return apiError('NOT_FOUND', 404);
  if (request.headers.get('origin') !== new URL(request.url).origin) return apiError('FORBIDDEN', 403);
  try {
    const {id, session} = await context(false);
    if (request.headers.get('X-TeacherPro-Actor') !== id) return apiError('ACCOUNT_CHANGED', 401);
    const cmd = parseOfflineCommand(await readJson(request, 1048576)),
      body = JSON.stringify(cmd),
      previous = session.receipts.get(cmd.operationId);
    if (previous && previous !== body) return apiError('OPERATION_CONFLICT', 409);
    if (!previous) {
      if (session.receipts.size >= 2000) return apiError('DEMO_LIMIT', 429);
      session.state = project(session.state, cmd);
      session.receipts.set(cmd.operationId, body);
    }
    return NextResponse.json(
      {state: cmd.action === 'grades.save' ? session.state.grades : session.state.attendance},
      {headers: {'Cache-Control': 'no-store'}}
    );
  } catch (e) {
    return apiError(e instanceof Error ? e.message : 'INVALID_INPUT', 409);
  }
}
