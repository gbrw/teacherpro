vi.mock('@/server/admin', () => ({requireOperationalFlag: m.operational, flagEnabled: m.flag}));
import {createDemoBilling} from '@/demo/billing-fixtures';
vi.mock('@/server/billing', () => ({getEntitlements: m.entitlements, requireWorkspaceFeature: async () => {}}));
import {beforeEach, describe, it, expect, vi} from 'vitest';
import {createDemoReports} from '@/demo/report-fixtures';
import type {ReportOptions} from '@/domain/reports';
import {AcademicError} from '@/domain/academic';
const m = vi.hoisted(() => ({
  operational: vi.fn(),
  flag: vi.fn(),
  entitlements: vi.fn(),
  ready: vi.fn(),
  actor: vi.fn(),
  get: vi.fn(),
  rate: vi.fn(),
  templates: vi.fn(),
  save: vi.fn(),
  settings: vi.fn(async () => ({profile: {fullName: 'أ. مدرس'}, workspace: {principalName: 'المدير'}})),
}));
vi.mock('@/server/config', () => ({readiness: m.ready}));
vi.mock('@/server/auth', () => ({actor: m.actor}));
vi.mock('@/server/reports', () => ({getReports: m.get}));
vi.mock('@/server/settings', () => ({getSettings: m.settings}));
vi.mock('@/server/report-templates', () => ({getReportTemplates: m.templates, saveReportTemplate: m.save}));
vi.mock('@/server/http', () => ({
  rateLimit: m.rate,
  sameOrigin: (r: Request) => r.headers.get('origin') === 'http://localhost:3000',
  apiError: (code: string, status: number) =>
    Response.json({error: {code}}, {status, headers: {'Cache-Control': 'no-store'}}),
}));
import {POST, GET} from '@/app/api/reports/route';
import {POST as SAVE} from '@/app/api/reports/templates/route';
import {defaultReportLayout} from '@/domain/report-layout';
const s = createDemoReports(),
  a = s.grades.roster.academic;
const options: ReportOptions = {
  kind: 'results',
  yearId: a.years[0].id,
  classId: a.classes[0].id,
  sectionId: null,
  bookId: s.grades.books[0].id,
  studentId: null,
  from: a.years[0].startsOn,
  to: a.years[0].endsOn,
  includeInactive: false,
  header: '',
  footer: '',
  teacher: '',
  signature: '',
  orientation: 'landscape',
};
const body = () => ({workspaceId: a.workspace.id, workspaceVersion: a.workspace.version, format: 'csv', options});
const req = (data: unknown = body(), origin = 'http://localhost:3000') =>
  new Request('http://localhost:3000/api/reports', {
    method: 'POST',
    headers: {origin, 'Content-Type': 'application/json'},
    body: JSON.stringify(data),
  });
beforeEach(() => {
  vi.clearAllMocks();
  m.operational.mockResolvedValue(undefined);
  m.flag.mockResolvedValue(true);
  m.entitlements.mockResolvedValue(createDemoBilling().subscription.entitlements);
  m.ready.mockReturnValue(true);
  m.actor.mockResolvedValue({id: crypto.randomUUID()});
  m.get.mockImplementation(async () => structuredClone(s));
  m.rate.mockResolvedValue(true);
});
describe('authoritative report exports', () => {
  it('quick exports from the grades and attendance pages use the saved template and the names from settings', async () => {
    m.templates.mockResolvedValue({});
    const {workspaceVersion: _v, ...rest} = body();
    void _v;
    const r = await POST(req({...rest, format: 'print', savedLayout: true}));
    expect(r.status).toBe(200);
    const doc = (await r.json()).document;
    expect(doc.teacher).toBe('أ. مدرس');
    expect(doc.signature).toBe('المدير');
    // The official layout is applied: row numbers in the first column.
    expect(doc.tables[0].columns[0]).toBe('ت');
  });
  it('operational export shutdown blocks otherwise entitled requests on the server', async () => {
    m.operational.mockRejectedValue(new AcademicError('FEATURE_DISABLED'));
    const r = await POST(req());
    expect(r.status).toBe(403);
    expect((await r.json()).error.code).toBe('FEATURE_DISABLED');
  });
  it('paid report features cannot be enabled by client options or alternate export formats', async () => {
    const e = createDemoBilling().subscription.entitlements;
    for (const [feature, format] of [
      ['export_excel', 'csv'],
      ['export_pdf', 'print'],
      ['advanced_reports', 'xlsx'],
    ] as const) {
      m.entitlements.mockResolvedValue({...e, features: {...e.features, [feature]: false}});
      const r = await POST(req({...body(), format}));
      expect(r.status).toBe(403);
      expect((await r.json()).error.code).toBe('FEATURE_NOT_ENABLED');
    }
  });
  it('requires configured services, same origin, authenticated actor and a permitted rate', async () => {
    m.ready.mockReturnValue(false);
    expect((await POST(req())).status).toBe(503);
    m.ready.mockReturnValue(true);
    expect((await POST(req(body(), 'http://evil.test'))).status).toBe(403);
    m.actor.mockResolvedValue(null);
    expect((await POST(req())).status).toBe(401);
    m.actor.mockResolvedValue({id: crypto.randomUUID()});
    m.rate.mockResolvedValue(false);
    expect((await POST(req())).status).toBe(429);
    expect(m.get).not.toHaveBeenCalled();
  });
  it('rejects client-supplied grades and totals instead of exporting them', async () => {
    expect((await POST(req({...body(), grades: [100], total: 100}))).status).toBe(400);
    expect((await POST(req({...body(), options: {...options, finalGrade: 100}}))).status).toBe(400);
    expect(m.get).not.toHaveBeenCalled();
  });
  it('refuses stale revisions and expired subscriptions', async () => {
    let response = await POST(req({...body(), workspaceVersion: a.workspace.version + 1}));
    expect(response.status).toBe(409);
    expect((await response.json()).error.code).toBe('VERSION_CONFLICT');
    const expired = structuredClone(s);
    expired.grades.roster.academic.workspace.subscriptionEndsAt = '2020-01-01T00:00:00Z';
    m.get.mockResolvedValue(expired);
    response = await POST(req());
    expect(response.status).toBe(403);
    expect((await response.json()).error.code).toBe('SUBSCRIPTION_READ_ONLY');
  });
  it('CSV downloads have no-store headers and use server results', async () => {
    const r = await POST(req());
    expect(r.status).toBe(200);
    expect(r.headers.get('cache-control')).toBe('no-store');
    expect(r.headers.get('content-disposition')).toContain('masar-report.csv');
    expect(await r.text()).toContain('82.5');
    expect(m.get).toHaveBeenCalledWith(expect.any(String), a.workspace.id);
  });
  it('print returns authoritative Arabic data and XLSX returns a real workbook', async () => {
    const r = await POST(req({...body(), format: 'print'}));
    expect(r.status).toBe(200);
    expect((await r.json()).document.tables[0].rows.map((row: unknown[]) => row.at(-2))).toContain(82.5);
    const x = await POST(req({...body(), format: 'xlsx'}));
    expect(x.status).toBe(200);
    expect(x.headers.get('content-type')).toContain('spreadsheetml');
    expect(
      Buffer.from(await x.arrayBuffer())
        .subarray(0, 2)
        .toString()
    ).toBe('PK');
  });
  it('GET validates workspace UUID and authenticates reads', async () => {
    expect((await GET(new Request('http://localhost:3000/api/reports?workspace=bad'))).status).toBe(400);
    m.actor.mockResolvedValue(null);
    expect((await GET(new Request(`http://localhost:3000/api/reports?workspace=${a.workspace.id}`))).status).toBe(401);
  });
  it('saves a validated template per report kind and rejects foreign origins or bad content', async () => {
    const template = {
      header: 'ترويسة',
      footer: '',
      teacher: 'معلم',
      signature: '',
      orientation: 'portrait',
      includeInactive: false,
      absenceLimit: null,
      layout: {...defaultReportLayout, columns: [{name: 'اسم الطالب', hidden: false, width: 24, label: ''}]},
    };
    const req = (body: unknown, origin = 'http://localhost:3000') =>
      new Request('http://localhost:3000/api/reports/templates', {
        method: 'POST',
        headers: {'content-type': 'application/json', origin},
        body: JSON.stringify(body),
      });
    m.ready.mockReturnValue(true);
    m.actor.mockResolvedValue({id: crypto.randomUUID()});
    m.rate.mockResolvedValue(true);
    m.save.mockResolvedValue(undefined);
    expect((await SAVE(req({workspaceId: a.workspace.id, kind: 'grades', template}, 'https://evil.test'))).status).toBe(
      403
    );
    expect(
      (await SAVE(req({workspaceId: a.workspace.id, kind: 'grades', template: {...template, layout: {fontSize: 99}}})))
        .status
    ).toBe(400);
    expect((await SAVE(req({workspaceId: a.workspace.id, kind: 'nope', template}))).status).toBe(400);
    expect(m.save).not.toHaveBeenCalled();
    expect((await SAVE(req({workspaceId: a.workspace.id, kind: 'grades', template}))).status).toBe(200);
    expect(m.save).toHaveBeenLastCalledWith(expect.any(String), a.workspace.id, 'grades', template);
    expect((await SAVE(req({workspaceId: a.workspace.id, kind: 'grades', template: null}))).status).toBe(200);
    expect(m.save).toHaveBeenLastCalledWith(expect.any(String), a.workspace.id, 'grades', null);
    m.save.mockRejectedValueOnce(new Error('FORBIDDEN'));
    expect((await SAVE(req({workspaceId: a.workspace.id, kind: 'grades', template}))).status).toBe(403);
  });
});
