import {beforeEach, describe, it, expect, vi} from 'vitest';
const m = vi.hoisted(() => ({ready: vi.fn(), actor: vi.fn(), get: vi.fn(), mutate: vi.fn(), rate: vi.fn()}));
vi.mock('@/server/config', () => ({readiness: m.ready}));
vi.mock('@/server/auth', () => ({actor: m.actor}));
vi.mock('@/server/settings', () => ({getSettings: m.get, mutateSettings: m.mutate}));
vi.mock('@/server/http', () => ({
  rateLimit: m.rate,
  sameOrigin: (r: Request) => r.headers.get('origin') === 'http://localhost:3000',
  apiError: (code: string, status: number) =>
    Response.json({error: {code}}, {status, headers: {'Cache-Control': 'no-store'}}),
}));
import {GET, POST} from '@/app/api/settings/route';
const wid = '10000000-0000-4000-8000-000000000001',
  uid = '20000000-0000-4000-8000-000000000001';
const body = {
  action: 'profile.update',
  workspaceId: wid,
  workspaceVersion: 1,
  operationId: '10000000-0000-4000-8000-000000000010',
  profileVersion: 1,
  fullName: 'اسم المدرّس',
};
const request = (value: unknown = body, origin = 'http://localhost:3000') =>
  new Request('http://localhost:3000/api/settings', {
    method: 'POST',
    headers: {origin, 'Content-Type': 'application/json'},
    body: JSON.stringify(value),
  });
beforeEach(() => {
  vi.clearAllMocks();
  m.ready.mockReturnValue(true);
  m.actor.mockResolvedValue({id: uid});
  m.rate.mockResolvedValue(true);
  m.mutate.mockResolvedValue({saved: true});
  m.get.mockResolvedValue({loaded: true});
});
describe('settings endpoint', () => {
  it('enforces configured services, same origin, trusted session and persistent rate limit', async () => {
    m.ready.mockReturnValue(false);
    expect((await POST(request())).status).toBe(503);
    m.ready.mockReturnValue(true);
    expect((await POST(request(body, 'https://foreign.test'))).status).toBe(403);
    m.actor.mockResolvedValue(null);
    expect((await POST(request())).status).toBe(401);
    m.actor.mockResolvedValue({id: uid});
    m.rate.mockResolvedValue(false);
    expect((await POST(request())).status).toBe(429);
    expect(m.mutate).not.toHaveBeenCalled();
  });
  it('rejects identity and privilege injection before any database mutation', async () => {
    for (const extra of [{actorId: uid}, {role: 'owner'}, {profileId: uid}, {timezone: 'UTC'}])
      expect((await POST(request({...body, ...extra}))).status).toBe(400);
    expect(m.mutate).not.toHaveBeenCalled();
  });
  it('uses server identity and returns private uncached results', async () => {
    const response = await POST(request());
    expect(response.status).toBe(200);
    expect(m.mutate).toHaveBeenCalledWith(uid, body);
    expect(await response.json()).toEqual({state: {saved: true}});
    expect(response.headers.get('cache-control')).toBe('no-store');
  });
  it('validates reads and exposes conflict codes without leaking database messages', async () => {
    expect((await GET(new Request('http://localhost:3000/api/settings?workspace=bad'))).status).toBe(400);
    const response = await GET(new Request('http://localhost:3000/api/settings?workspace=' + wid));
    expect(response.status).toBe(200);
    expect(m.get).toHaveBeenCalledWith(uid, wid);
    m.mutate.mockRejectedValue(new Error('VERSION_CONFLICT'));
    expect((await POST(request())).status).toBe(409);
    m.mutate.mockRejectedValue(new Error('private database details'));
    const failure = await POST(request());
    expect(failure.status).toBe(503);
    expect(await failure.text()).not.toContain('private database');
  });
});
