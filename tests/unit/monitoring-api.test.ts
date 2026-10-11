import {beforeEach, it, expect, vi} from 'vitest';
const m = vi.hoisted(() => ({ready: vi.fn(), actor: vi.fn(), identity: vi.fn(), snapshot: vi.fn()}));
vi.mock('@/server/config', () => ({readiness: m.ready}));
vi.mock('@/server/auth', () => ({actor: m.actor}));
vi.mock('@/server/admin', () => ({getAdminIdentity: m.identity}));
vi.mock('@/server/monitoring', () => ({monitoringSnapshot: m.snapshot}));
vi.mock('@/server/http', () => ({
  apiError: (code: string, status: number) =>
    Response.json({error: {code}}, {status, headers: {'Cache-Control': 'no-store'}}),
}));
import {GET} from '@/app/api/admin/monitoring/route';
beforeEach(() => {
  vi.clearAllMocks();
  m.ready.mockReturnValue(true);
  m.actor.mockResolvedValue({id: 'trusted-actor'});
  m.identity.mockResolvedValue({permissions: ['support.read']});
  m.snapshot.mockReturnValue({scope: 'current_process', transactions: 12});
});
it('missing services and unauthenticated requests never read metrics', async () => {
  m.ready.mockReturnValue(false);
  expect((await GET()).status).toBe(503);
  m.ready.mockReturnValue(true);
  m.actor.mockResolvedValue(null);
  expect((await GET()).status).toBe(401);
  expect(m.snapshot).not.toHaveBeenCalled();
});
it('tenant owners and central roles without support permission cannot read metrics', async () => {
  for (const identity of [null, {permissions: ['overview.read']}]) {
    m.identity.mockResolvedValue(identity);
    expect((await GET()).status).toBe(403);
  }
  expect(m.snapshot).not.toHaveBeenCalled();
});
it('authorized support reads no-store metrics using verified identity', async () => {
  const r = await GET();
  expect(r.status).toBe(200);
  expect(r.headers.get('cache-control')).toBe('no-store');
  expect(await r.json()).toEqual({scope: 'current_process', transactions: 12});
  expect(m.identity).toHaveBeenCalledWith('trusted-actor');
});
it('backend failures expose no infrastructure secrets', async () => {
  m.identity.mockRejectedValue(new Error('postgresql://secret'));
  const r = await GET();
  expect(r.status).toBe(503);
  expect(await r.text()).not.toContain('postgresql');
  expect(m.snapshot).not.toHaveBeenCalled();
});
