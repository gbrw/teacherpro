vi.mock('@/server/admin', () => ({requireOperationalFlag: m.operational, flagEnabled: m.flag}));
import {createDemoBilling} from '@/demo/billing-fixtures';
vi.mock('@/server/billing', () => ({getEntitlements: m.entitlements, requireWorkspaceFeature: async () => {}}));
import {beforeEach, it, expect, vi} from 'vitest';
import {createDemoReports} from '@/demo/report-fixtures';
const m = vi.hoisted(() => ({
  operational: vi.fn(),
  flag: vi.fn(),
  entitlements: vi.fn(),
  ready: vi.fn(),
  actor: vi.fn(),
  spaces: vi.fn(),
  snapshot: vi.fn(),
  grade: vi.fn(),
  attendance: vi.fn(),
  rate: vi.fn(),
  signOut: vi.fn(),
}));
vi.mock('@/server/config', () => ({readiness: m.ready, config: () => ({APP_URL: 'http://localhost:3000'})}));
vi.mock('@/server/auth', () => ({actor: m.actor, supabase: async () => ({auth: {signOut: m.signOut}})}));
vi.mock('@/server/workspaces', () => ({listWorkspaceRefs: m.spaces}));
vi.mock('@/server/account', () => ({deleteAccount: vi.fn()}));
vi.mock('@/server/reports', () => ({getReports: m.snapshot}));
vi.mock('@/server/grades', () => ({getGrades: vi.fn(), mutateGrades: m.grade, listWorkspaceDated: async () => []}));
vi.mock('@/server/calendar', () => ({calendarOrDefault: async () => undefined}));
vi.mock('@/server/attendance', () => ({getAttendance: vi.fn(), mutateAttendance: m.attendance}));
vi.mock('@/server/http', () => ({
  apiError: (code: string, status: number) =>
    Response.json({error: {code}}, {status, headers: {'Cache-Control': 'no-store'}}),
  sameOrigin: (r: Request) => r.headers.get('origin') === 'http://localhost:3000',
  rateLimit: m.rate,
}));
import {GET} from '@/app/api/offline/route';
import {POST as grades} from '@/app/api/grades/route';
import {POST as attendance} from '@/app/api/attendance/route';
import {POST as auth} from '@/app/api/auth/route';
const state = createDemoReports(),
  actor = crypto.randomUUID(),
  wid = state.grades.roster.academic.workspace.id;
beforeEach(() => {
  vi.clearAllMocks();
  m.operational.mockResolvedValue(undefined);
  m.flag.mockResolvedValue(true);
  m.entitlements.mockResolvedValue(createDemoBilling().subscription.entitlements);
  m.ready.mockReturnValue(true);
  m.actor.mockResolvedValue({id: actor});
  m.spaces.mockResolvedValue([{id: wid, name: 'My workspace'}]);
  m.snapshot.mockResolvedValue(state);
  m.rate.mockResolvedValue(true);
  m.signOut.mockResolvedValue({error: null});
});
it('offline feature denial excludes metadata and prevents downloading student snapshots', async () => {
  const e = createDemoBilling().subscription.entitlements;
  m.entitlements.mockResolvedValue({...e, features: {...e.features, offline_mode: false}});
  const meta = await GET(new Request('http://localhost:3000/api/offline'));
  expect((await meta.json()).spaces).toEqual([]);
  const denied = await GET(new Request(`http://localhost:3000/api/offline?workspace=${wid}`));
  expect(denied.status).toBe(403);
  expect((await denied.json()).error.code).toBe('FEATURE_NOT_ENABLED');
  expect(m.snapshot).not.toHaveBeenCalled();
});
it('operational offline shutdown hides eligible spaces without exposing student snapshots', async () => {
  m.flag.mockResolvedValue(false);
  const r = await GET(new Request('http://localhost:3000/api/offline'));
  expect((await r.json()).spaces).toEqual([]);
  expect((await GET(new Request(`http://localhost:3000/api/offline?workspace=${wid}`))).status).toBe(403);
  expect(m.snapshot).not.toHaveBeenCalled();
});
it('offline metadata authenticates and scopes saved snapshots before disclosing student data', async () => {
  const r = await GET(new Request(`http://localhost:3000/api/offline?workspace=${wid}`));
  expect(r.status).toBe(200);
  expect(r.headers.get('cache-control')).toBe('no-store');
  expect((await r.json()).actor).toBe(actor);
  expect(m.snapshot).toHaveBeenCalledWith(actor, wid);
  m.snapshot.mockClear();
  expect((await GET(new Request(`http://localhost:3000/api/offline?workspace=${crypto.randomUUID()}`))).status).toBe(
    403
  );
  expect(m.snapshot).not.toHaveBeenCalled();
});
it('missing configuration, login and malformed scopes fail closed', async () => {
  m.ready.mockReturnValue(false);
  expect((await GET(new Request('http://localhost:3000/api/offline'))).status).toBe(503);
  m.ready.mockReturnValue(true);
  m.actor.mockResolvedValue(null);
  expect((await GET(new Request('http://localhost:3000/api/offline'))).status).toBe(401);
  m.actor.mockResolvedValue({id: actor});
  expect((await GET(new Request('http://localhost:3000/api/offline?workspace=bad'))).status).toBe(400);
});
it('queued grade and attendance writes cannot execute as a different newly signed-in actor', async () => {
  for (const post of [grades, attendance]) {
    const r = await post(
      new Request('http://localhost:3000/api/grades', {
        method: 'POST',
        headers: {
          origin: 'http://localhost:3000',
          'Content-Type': 'application/json',
          'X-TeacherPro-Actor': crypto.randomUUID(),
        },
        body: JSON.stringify({}),
      })
    );
    expect(r.status).toBe(401);
    expect((await r.json()).error.code).toBe('ACCOUNT_CHANGED');
  }
  expect(m.grade).not.toHaveBeenCalled();
  expect(m.attendance).not.toHaveBeenCalled();
  expect(m.rate).not.toHaveBeenCalled();
});
it('successful sign-out requests browser storage cleanup; failed sign-out keeps it', async () => {
  const request = () =>
    new Request('http://localhost:3000/api/auth', {
      method: 'POST',
      headers: {origin: 'http://localhost:3000', 'Content-Type': 'application/json'},
      body: JSON.stringify({action: 'logout'}),
    });
  const r = await auth(request());
  expect(r.status).toBe(200);
  expect(r.headers.get('clear-site-data')).toBe('"storage"');
  m.signOut.mockResolvedValue({error: new Error('failed')});
  const denied = await auth(request());
  expect(denied.status).toBe(400);
  expect(denied.headers.get('clear-site-data')).toBeNull();
});
it('disabled accounts and revoked membership are permanent denials rather than network outages', async () => {
  for (const code of ['ACCOUNT_UNAVAILABLE', 'WORKSPACE_UNAVAILABLE']) {
    m.spaces.mockRejectedValue(new Error(code));
    expect((await GET(new Request('http://localhost:3000/api/offline'))).status).toBe(403);
  }
  m.spaces.mockRejectedValue(new Error('database unavailable'));
  expect((await GET(new Request('http://localhost:3000/api/offline'))).status).toBe(503);
});
