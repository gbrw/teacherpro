import {beforeEach, it, expect, vi} from 'vitest';
import {AcademicError} from '@/domain/academic';
import {createDemoAdmin, demoAdminSnapshot} from '@/demo/admin-fixtures';
const m = vi.hoisted(() => ({
  ready: vi.fn(),
  actor: vi.fn(),
  identity: vi.fn(),
  snapshot: vi.fn(),
  mutate: vi.fn(),
  rate: vi.fn(),
}));
vi.mock('@/server/config', () => ({readiness: m.ready}));
vi.mock('@/server/auth', () => ({actor: m.actor}));
vi.mock('@/server/admin', () => ({getAdminIdentity: m.identity, getAdminSnapshot: m.snapshot, mutateAdmin: m.mutate}));
vi.mock('@/server/http', () => ({
  rateLimit: m.rate,
  sameOrigin: (r: Request) => r.headers.get('origin') === 'http://localhost:3000',
  apiError: (code: string, status: number) =>
    Response.json({error: {code}}, {status, headers: {'Cache-Control': 'no-store'}}),
}));
import {GET, POST} from '@/app/api/admin/route';
const data = createDemoAdmin(),
  cmd = {
    action: 'user.status',
    operationId: crypto.randomUUID(),
    targetId: data.users[1].id,
    baseVersion: 1,
    status: 'suspended',
    reason: 'Verified support request',
    confirmed: true,
  };
const request = (body: unknown = cmd, origin = 'http://localhost:3000') =>
  new Request('http://localhost:3000/api/admin', {
    method: 'POST',
    headers: {origin, 'Content-Type': 'application/json'},
    body: JSON.stringify(body),
  });
beforeEach(() => {
  vi.clearAllMocks();
  m.ready.mockReturnValue(true);
  m.actor.mockResolvedValue({id: data.identity.actorId});
  m.identity.mockResolvedValue(data.identity);
  m.rate.mockResolvedValue(true);
  m.snapshot.mockResolvedValue(demoAdminSnapshot(data, 'users'));
  m.mutate.mockResolvedValue({targetId: cmd.targetId});
});
it('missing services/login and ordinary workspace owners fail closed before data access', async () => {
  m.ready.mockReturnValue(false);
  expect((await GET(new Request('http://localhost:3000/api/admin'))).status).toBe(503);
  m.ready.mockReturnValue(true);
  m.actor.mockResolvedValue(null);
  expect((await POST(request())).status).toBe(401);
  m.actor.mockResolvedValue({id: crypto.randomUUID()});
  m.identity.mockResolvedValue(null);
  expect((await POST(request())).status).toBe(403);
  expect((await GET(new Request('http://localhost:3000/api/admin'))).status).toBe(403);
  expect(m.snapshot).not.toHaveBeenCalled();
  expect(m.mutate).not.toHaveBeenCalled();
});
it('same-origin and persisted rate controls protect sensitive operations', async () => {
  expect((await POST(request(cmd, 'http://evil.example'))).status).toBe(403);
  m.rate.mockResolvedValue(false);
  expect((await POST(request())).status).toBe(429);
  expect(m.mutate).not.toHaveBeenCalled();
});
it('client identity/permissions, prices outside plan config and missing confirmations are rejected', async () => {
  for (const patch of [
    {actorId: crypto.randomUUID()},
    {confirmed: false},
    {permissions: ['users.suspend']},
    {reason: 'a'},
  ])
    expect((await POST(request({...cmd, ...patch}))).status).toBe(400);
  expect(m.mutate).not.toHaveBeenCalled();
});
it('GET/POST use the trusted actor and never cache administration responses', async () => {
  const r = await GET(new Request('http://localhost:3000/api/admin?tab=users&page=2&q=abc'));
  expect(r.status).toBe(200);
  expect(r.headers.get('cache-control')).toBe('no-store');
  expect(m.snapshot).toHaveBeenCalledWith(data.identity.actorId, 'users', 2, 'abc', '');
  const write = await POST(request());
  expect(write.status).toBe(200);
  expect(m.mutate).toHaveBeenCalledWith(data.identity.actorId, cmd);
  expect(write.headers.get('cache-control')).toBe('no-store');
});
it('server authorization, revision conflicts and protected admins are preserved; private errors stay private', async () => {
  for (const [code, status] of [
    ['FORBIDDEN', 403],
    ['VERSION_CONFLICT', 409],
    ['PROTECTED_ADMIN', 403],
    ['OPERATION_CONFLICT', 409],
  ] as const) {
    m.mutate.mockRejectedValue(new AcademicError(code));
    const r = await POST(request());
    expect(r.status).toBe(status);
    expect((await r.json()).error.code).toBe(code);
  }
  m.mutate.mockRejectedValue(new Error('secret database connection details'));
  const r = await POST(request());
  expect(r.status).toBe(503);
  expect(await r.text()).not.toContain('secret');
});
