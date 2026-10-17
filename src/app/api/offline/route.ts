import {flagEnabled} from '@/server/admin';
import {NextResponse} from 'next/server';
import {z} from 'zod';
import {actor} from '@/server/auth';
import {readiness} from '@/server/config';
import {apiError} from '@/server/http';
import {listWorkspaces} from '@/server/workspaces';
import {getReports} from '@/server/reports';
import {listWorkspaceDated} from '@/server/grades';
import {AcademicError} from '@/domain/academic';
import {getEntitlements} from '@/server/billing';
import {requireFeature} from '@/domain/billing';
export const dynamic = 'force-dynamic';
export async function GET(request: Request) {
  if (!readiness()) return apiError('SERVICE_NOT_CONFIGURED', 503);
  try {
    const u = await actor();
    if (!u) return apiError('UNAUTHENTICATED', 401);
    const spaces = await listWorkspaces(u.id),
      id = new URL(request.url).searchParams.get('workspace');
    if (id && !z.uuid().safeParse(id).success) return apiError('INVALID_INPUT', 400);
    if (id && !spaces.some(s => s.id === id)) return apiError('FORBIDDEN', 403);
    const eligible = [];
    const offlineEnabled = await flagEnabled(u.id, 'allow_offline_download');
    for (const s of spaces) {
      const e = await getEntitlements(u.id, s.id);
      try {
        if (!offlineEnabled) throw new AcademicError('FEATURE_DISABLED');
        requireFeature(e, 'offline_mode');
        eligible.push(s);
      } catch (ex) {
        if (!(ex instanceof AcademicError)) throw ex;
      }
    }
    if (id && !eligible.some(s => s.id === id)) return apiError('FEATURE_NOT_ENABLED', 403);
    return NextResponse.json(
      {
        actor: u.id,
        spaces: eligible.map(s => ({id: s.id, name: s.name})),
        // The school's data, with its daily and monthly grades, for the copy kept on the device.
        ...(id ? {state: {...(await getReports(u.id, id)), dated: await listWorkspaceDated(u.id, id)}} : {}),
      },
      {headers: {'Cache-Control': 'no-store'}}
    );
  } catch (e) {
    const code = e instanceof AcademicError ? e.code : e instanceof Error ? e.message : '';
    return ['ACCOUNT_UNAVAILABLE', 'WORKSPACE_UNAVAILABLE', 'NOT_FOUND', 'FORBIDDEN'].includes(code)
      ? apiError('FORBIDDEN', 403)
      : apiError('SERVICE_UNAVAILABLE', 503);
  }
}
