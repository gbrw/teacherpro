import {requireOperationalFlag, syncProfileEmail} from '@/server/admin';
import {NextResponse} from 'next/server';
import {onboardingSchema} from '@/domain/validation';
import {actor} from '@/server/auth';
import {readiness} from '@/server/config';
import {transaction} from '@/server/db';
import {sameOrigin, apiError, rateLimit} from '@/server/http';
import {readJson, InvalidBody} from '@/lib/http-body';
import {referralCookie, validReferralCode} from '@/domain/referral';
import {claimReferral} from '@/server/referral';
export const runtime = 'nodejs';
export async function POST(request: Request) {
  if (!readiness()) return apiError('SERVICE_NOT_CONFIGURED', 503);
  if (!sameOrigin(request)) return apiError('FORBIDDEN', 403);
  try {
    const user = await actor();
    if (!user) return apiError('UNAUTHENTICATED', 401);
    if (!(await rateLimit(request, 'onboarding'))) return apiError('RATE_LIMITED', 429);
    const result = onboardingSchema.safeParse(await readJson(request, 65536));
    if (!result.success) return apiError('INVALID_INPUT', 400);
    await requireOperationalFlag(user.id, 'allow_trial_onboarding');
    const workspaceId = await transaction(user.id, async client => {
      const {rows} = await client.query<{id: string}>('SELECT private.onboard($1::jsonb) AS id', [
        // The sign-in email comes from the verified session: one trial per email.
        JSON.stringify({...result.data, signInEmail: user.email ?? ''}),
      ]);
      return rows[0].id;
    });
    await syncProfileEmail(user.id, user.email);
    // Came through a friend's invite link (saved by the register page): record the friend, then forget the code.
    const code = request.headers
      .get('cookie')
      ?.split(';')
      .map(v => v.trim().split('='))
      .find(([k]) => k === referralCookie)?.[1];
    if (validReferralCode(code)) await claimReferral(user.id, code);
    const response = NextResponse.json({workspaceId, redirect: '/dashboard'}, {headers: {'Cache-Control': 'no-store'}});
    if (code) response.cookies.set(referralCookie, '', {path: '/', maxAge: 0});
    return response;
  } catch (error) {
    const message = error instanceof Error ? error.message : '';
    if (error instanceof InvalidBody) return apiError('INVALID_INPUT', 400);
    if (message === 'ENTITLEMENT_LIMIT' || message === 'SECTION_LIMIT') return apiError(message, 403);
    if (message === 'OPERATION_CONFLICT') return apiError(message, 409);
    if (message === 'TRIAL_NOT_CONFIGURED') return apiError(message, 503);
    if (message === 'FEATURE_DISABLED') return apiError(message, 403);
    if (message === 'FORBIDDEN') return apiError(message, 403);
    return apiError('SERVICE_UNAVAILABLE', 503);
  }
}
