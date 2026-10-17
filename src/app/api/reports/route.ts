import {requireOperationalFlag} from '@/server/admin';
import {getEntitlements} from '@/server/billing';
import {requireReportFeatures} from '@/domain/billing';
import {NextResponse} from 'next/server';
import {z} from 'zod';
import {buildReport, reportOptionsSchema} from '@/domain/reports';
import {AcademicError} from '@/domain/academic';
import {reportCsv, reportXlsx} from '@/lib/report-files';
import {getReports} from '@/server/reports';
import {actor} from '@/server/auth';
import {readiness} from '@/server/config';
import {apiError, rateLimit, sameOrigin} from '@/server/http';
import {readJson, InvalidBody} from '@/lib/http-body';
import {getReportTemplates} from '@/server/report-templates';
import {getSettings} from '@/server/settings';
import {officialLayoutFor} from '@/domain/report-layout';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
const command = z
  .object({
    workspaceId: z.uuid(),
    // Optional for quick exports from the grades and attendance pages, which always want the latest data.
    workspaceVersion: z.int().positive().optional(),
    format: z.enum(['csv', 'xlsx', 'print']),
    options: reportOptionsSchema,
    // Use the report's saved template and the names from settings (quick exports outside the reports page).
    savedLayout: z.boolean().optional(),
  })
  .strict();
function failure(e: unknown) {
  const code = e instanceof AcademicError ? e.code : '';
  const codes: Record<string, number> = {
    NOT_FOUND: 404,
    FORBIDDEN: 403,
    FEATURE_DISABLED: 403,
    SUBSCRIPTION_READ_ONLY: 403,
    FEATURE_NOT_ENABLED: 403,
    VERSION_CONFLICT: 409,
    INVALID_INPUT: 400,
    INVALID_REFERENCE: 400,
    INVALID_PLACEMENT: 400,
    DATE_OUTSIDE_YEAR: 400,
    INVALID_PERIOD: 400,
    REPORT_LIMIT: 413,
  };
  return apiError(
    e instanceof InvalidBody ? 'INVALID_INPUT' : codes[code] ? code : 'SERVICE_UNAVAILABLE',
    e instanceof InvalidBody ? 400 : (codes[code] ?? 503)
  );
}
export async function GET(request: Request) {
  if (!readiness()) return apiError('SERVICE_NOT_CONFIGURED', 503);
  try {
    const u = await actor();
    if (!u) return apiError('UNAUTHENTICATED', 401);
    const id = z.uuid().safeParse(new URL(request.url).searchParams.get('workspace'));
    if (!id.success) return apiError('INVALID_INPUT', 400);
    return NextResponse.json(
      {
        state: await getReports(u.id, id.data),
        entitlements: await getEntitlements(u.id, id.data),
        templates: await getReportTemplates(u.id, id.data),
      },
      {headers: {'Cache-Control': 'no-store'}}
    );
  } catch (e) {
    return failure(e);
  }
}
export async function POST(request: Request) {
  if (!readiness()) return apiError('SERVICE_NOT_CONFIGURED', 503);
  if (!sameOrigin(request)) return apiError('FORBIDDEN', 403);
  try {
    const u = await actor();
    if (!u) return apiError('UNAUTHENTICATED', 401);
    if (!(await rateLimit(request, `reports:${u.id}`))) return apiError('RATE_LIMITED', 429);
    const parsed = command.safeParse(await readJson(request, 196608));
    if (!parsed.success) return apiError('INVALID_INPUT', 400);
    const cmd = parsed.data,
      state = await getReports(u.id, cmd.workspaceId),
      ws = state.grades.roster.academic.workspace;
    if (cmd.workspaceVersion !== undefined && ws.version !== cmd.workspaceVersion)
      throw new AcademicError('VERSION_CONFLICT');
    if (!['active', 'trialing'].includes(ws.subscriptionStatus) || Date.parse(ws.subscriptionEndsAt) <= Date.now())
      throw new AcademicError('SUBSCRIPTION_READ_ONLY');
    await requireOperationalFlag(u.id, 'allow_report_export');
    requireReportFeatures(await getEntitlements(u.id, cmd.workspaceId), cmd.format, cmd.options.kind);
    let options = cmd.options;
    if (cmd.savedLayout) {
      const [templates, settings] = await Promise.all([
        getReportTemplates(u.id, cmd.workspaceId),
        getSettings(u.id, cmd.workspaceId),
      ]);
      const saved = templates[options.kind];
      options = {
        ...options,
        orientation: saved?.orientation ?? options.orientation,
        teacher: saved?.teacher || settings.profile.fullName,
        signature: saved?.signature || (settings.workspace.principalName ?? ''),
        layout: saved?.layout ?? officialLayoutFor(options.kind),
      };
    }
    const doc = buildReport(state, options, new Date().toISOString());
    if (cmd.format === 'print') return NextResponse.json({document: doc}, {headers: {'Cache-Control': 'no-store'}});
    const data = cmd.format === 'csv' ? reportCsv(doc) : Buffer.from(await reportXlsx(doc));
    return new Response(data, {
      headers: {
        'Content-Type':
          cmd.format === 'csv'
            ? 'text/csv; charset=utf-8'
            : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': `attachment; filename="masar-report.${cmd.format}"`,
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch (e) {
    return failure(e);
  }
}
