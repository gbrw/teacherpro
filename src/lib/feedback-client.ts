import {FeedbackError, type UploadedPicture} from '@/domain/feedback';
// How the help center and the admin feedback center talk to the server; the demo pages pass an in-memory version.
export type FeedbackApi = {
  get<T>(view: string, params?: Record<string, string | number | boolean | undefined>): Promise<T>;
  post<T>(cmd: Record<string, unknown>): Promise<T>;
  upload(file: File): Promise<UploadedPicture>;
  adminGet<T>(view: string, params?: Record<string, string | number | boolean | undefined>): Promise<T>;
  adminPost<T>(cmd: Record<string, unknown>): Promise<T>;
};
const qs = (view: string, params: Record<string, string | number | boolean | undefined> = {}) =>
  new URLSearchParams({
    view,
    ...Object.fromEntries(
      Object.entries(params)
        .filter(([, v]) => v !== undefined && v !== '')
        .map(([k, v]) => [k, String(v)])
    ),
  }).toString();
async function read<T>(r: Response): Promise<T> {
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new FeedbackError(body?.error?.code ?? 'SERVICE_UNAVAILABLE');
  return body as T;
}
const send = (url: string, cmd: Record<string, unknown>) =>
  fetch(url, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(cmd)});
export const liveFeedbackApi: FeedbackApi = {
  get: (view, params) => fetch(`/api/feedback?${qs(view, params)}`, {cache: 'no-store'}).then(r => read(r)),
  post: cmd => send('/api/feedback', cmd).then(r => read(r)),
  upload: file => {
    const form = new FormData();
    form.set('file', file);
    return fetch('/api/feedback/upload', {method: 'POST', body: form}).then(r => read(r));
  },
  adminGet: (view, params) => fetch(`/api/admin/feedback?${qs(view, params)}`, {cache: 'no-store'}).then(r => read(r)),
  adminPost: cmd => send('/api/admin/feedback', cmd).then(r => read(r)),
};
export const errorCode = (e: unknown) => (e instanceof FeedbackError ? e.code : 'SERVICE_UNAVAILABLE');
