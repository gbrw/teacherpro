import 'server-only';
import {FeedbackError, feedbackErrorStatus} from '@/domain/feedback';
import {InvalidBody} from '@/lib/http-body';
import {apiError} from './http';
export const noStore = {headers: {'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex'}};
export function feedbackFailure(e: unknown) {
  if (e instanceof InvalidBody) return apiError('INVALID_INPUT', 400);
  const code = e instanceof FeedbackError ? e.code : '';
  return feedbackErrorStatus[code] ? apiError(code, feedbackErrorStatus[code]) : apiError('SERVICE_UNAVAILABLE', 503);
}
