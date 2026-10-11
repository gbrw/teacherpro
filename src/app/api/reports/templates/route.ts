import {NextResponse} from 'next/server';
import {z} from 'zod';
import {reportKinds} from '@/domain/reports';
import {reportTemplateSchema} from '@/domain/report-layout';
import {saveReportTemplate} from '@/server/report-templates';
import {actor} from '@/server/auth';
import {readiness} from '@/server/config';
import {apiError, rateLimit, sameOrigin} from '@/server/http';
import {readJson, InvalidBody} from '@/lib/http-body';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
// template: null restores the default layout for that report kind.
const command = z
  .object({workspaceId: z.uuid(), kind: z.enum(reportKinds), template: reportTemplateSchema.nullable()})
  .strict();
export async function POST(request: Request) {
  if (!readiness()) return apiError('SERVICE_NOT_CONFIGURED', 503);
  if (!sameOrigin(request)) return apiError('FORBIDDEN', 403);
  try {
    const u = await actor();
    if (!u) return apiError('UNAUTHENTICATED', 401);
    if (!(await rateLimit(request, `report-templates:${u.id}`))) return apiError('RATE_LIMITED', 429);
    const parsed = command.safeParse(await readJson(request, 196608));
    if (!parsed.success) return apiError('INVALID_INPUT', 400);
    await saveReportTemplate(u.id, parsed.data.workspaceId, parsed.data.kind, parsed.data.template);
    return NextResponse.json({ok: true}, {headers: {'Cache-Control': 'no-store'}});
  } catch (e) {
    const code = e instanceof InvalidBody ? 'INVALID_INPUT' : e instanceof Error ? e.message : '';
    const statuses: Record<string, number> = {INVALID_INPUT: 400, FORBIDDEN: 403, UNAUTHENTICATED: 401};
    return apiError(statuses[code] ? code : 'SERVICE_UNAVAILABLE', statuses[code] ?? 503);
  }
}
