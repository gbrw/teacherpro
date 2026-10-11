import {actor} from '@/server/auth';
import {getAdminIdentity} from '@/server/admin';
import {readiness} from '@/server/config';
import {apiError} from '@/server/http';
import {monitoringSnapshot} from '@/server/monitoring';
export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export async function GET() {
  if (!readiness()) return apiError('SERVICE_NOT_CONFIGURED', 503);
  try {
    const user = await actor();
    if (!user) return apiError('UNAUTHENTICATED', 401);
    const identity = await getAdminIdentity(user.id);
    if (!identity?.permissions.includes('support.read')) return apiError('FORBIDDEN', 403);
    return Response.json(monitoringSnapshot(), {headers: {'Cache-Control': 'no-store'}});
  } catch {
    return apiError('SERVICE_UNAVAILABLE', 503);
  }
}
