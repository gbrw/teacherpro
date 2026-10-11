import {z} from 'zod';
import {actor} from '@/server/auth';
import {readiness} from '@/server/config';
import {transaction} from '@/server/db';
import {apiError, rateLimit, sameOrigin} from '@/server/http';
import {readJson, InvalidBody} from '@/lib/http-body';
import {serializeWorkspaceExport, type WorkspaceExport} from '@/lib/workspace-export';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
const input = z.object({workspaceId: z.uuid(), workspaceVersion: z.int().positive()}).strict();
export async function POST(request: Request) {
  if (!readiness()) return apiError('SERVICE_NOT_CONFIGURED', 503);
  if (!sameOrigin(request)) return apiError('FORBIDDEN', 403);
  try {
    const user = await actor();
    if (!user) return apiError('UNAUTHENTICATED', 401);
    if (!(await rateLimit(request, `workspace-export:${user.id}`))) return apiError('RATE_LIMITED', 429);
    const parsed = input.safeParse(await readJson(request, 2048));
    if (!parsed.success) return apiError('INVALID_INPUT', 400);
    const value = await transaction(
      user.id,
      async c =>
        (
          await c.query<{value: WorkspaceExport}>('SELECT private.workspace_export($1,$2) value', [
            parsed.data.workspaceId,
            parsed.data.workspaceVersion,
          ])
        ).rows[0].value
    );
    return new Response(serializeWorkspaceExport(value), {
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Disposition': 'attachment; filename="teacherpro-academic-export.json"',
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch (error) {
    const code = error instanceof Error ? error.message : '';
    const statuses: Record<string, number> = {
      UNAUTHENTICATED: 401,
      FORBIDDEN: 403,
      FEATURE_DISABLED: 403,
      FEATURE_NOT_ENABLED: 403,
      SUBSCRIPTION_READ_ONLY: 403,
      VERSION_CONFLICT: 409,
      EXPORT_LIMIT: 413,
    };
    return apiError(
      error instanceof InvalidBody ? 'INVALID_INPUT' : statuses[code] ? code : 'SERVICE_UNAVAILABLE',
      error instanceof InvalidBody ? 400 : (statuses[code] ?? 503)
    );
  }
}
