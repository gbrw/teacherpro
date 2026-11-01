import 'server-only';
import {AcademicError} from '@/domain/academic';
import {InvalidBody} from '@/lib/http-body';
import {AiUnavailable} from './ai';
import {apiError} from './http';
const codes: Record<string, number> = {
  UNAUTHENTICATED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  INVALID_INPUT: 400,
  AI_NOT_IN_PLAN: 403,
  AI_LIMIT: 429,
  AI_NOT_CONFIGURED: 503,
  AI_BUSY: 503,
  AI_UNAVAILABLE: 503,
  NO_NAMES: 422,
  NO_DATA: 422,
  UNDERSTAND: 422,
};
export function aiFailure(e: unknown) {
  if (e instanceof InvalidBody) return apiError('INVALID_INPUT', 400);
  const code =
    e instanceof AcademicError || e instanceof AiUnavailable ? (e instanceof AcademicError ? e.code : e.message) : '';
  return codes[code] ? apiError(code, codes[code]) : apiError('SERVICE_UNAVAILABLE', 503);
}
