import {describe, it, expect, vi, beforeEach} from 'vitest';
const m = vi.hoisted(() => ({ready: vi.fn(), actor: vi.fn(), rate: vi.fn(), del: vi.fn()}));
vi.mock('@/server/config', () => ({readiness: m.ready}));
vi.mock('@/server/auth', () => ({actor: m.actor}));
vi.mock('@/server/delete', () => ({academicDelete: m.del}));
vi.mock('@/server/http', () => ({
  rateLimit: m.rate,
  sameOrigin: (r: Request) => r.headers.get('origin') === 'http://localhost:3000',
  apiError: (code: string, status: number) => Response.json({error: {code}}, {status}),
}));
import {POST} from '@/app/api/delete/route';
const req = (body: unknown, origin = 'http://localhost:3000') =>
  new Request('http://localhost:3000/api/delete', {
    method: 'POST',
    headers: {'content-type': 'application/json', origin},
    body: JSON.stringify(body),
  });
describe('permanent delete API', () => {
  const cmd = {workspaceId: crypto.randomUUID(), kind: 'student', targetId: crypto.randomUUID(), preview: true};
  beforeEach(() => {
    vi.clearAllMocks();
    m.ready.mockReturnValue(true);
    m.actor.mockResolvedValue({id: crypto.randomUUID()});
    m.rate.mockResolvedValue(true);
  });
  it('checks origin, input and sign-in before touching the database', async () => {
    expect((await POST(req(cmd, 'https://evil.test'))).status).toBe(403);
    expect((await POST(req({...cmd, kind: 'workspace'}))).status).toBe(400);
    expect((await POST(req({...cmd, extra: 1}))).status).toBe(400);
    m.actor.mockResolvedValueOnce(null);
    expect((await POST(req(cmd))).status).toBe(401);
    expect(m.del).not.toHaveBeenCalled();
  });
  it('returns the preview and maps refusals', async () => {
    m.del.mockResolvedValueOnce({name: 'Ali', counts: {grades: 3}});
    const r = await POST(req(cmd));
    expect(await r.json()).toEqual({result: {name: 'Ali', counts: {grades: 3}}});
    for (const [code, status] of [
      ['CONFIRM_NAME', 400],
      ['FORBIDDEN', 403],
      ['DELETE_CURRENT_YEAR', 409],
      ['NOT_FOUND', 404],
    ] as const) {
      m.del.mockRejectedValueOnce(new Error(code));
      expect((await POST(req({...cmd, preview: false, confirmName: 'x'}))).status).toBe(status);
    }
  });
});
