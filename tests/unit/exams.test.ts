import {describe, it, expect, vi, beforeEach} from 'vitest';
import {
  blankParts,
  branchLabel,
  defaultExamStyle,
  emptyBranch,
  emptyPoint,
  emptyQuestion,
  examCommandSchema,
  examDocumentSchema,
  newExam,
  paperDigits,
  nodeMarks,
  pointLabel,
  questionLabel,
  totalMarks,
} from '@/domain/exams';

const m = vi.hoisted(() => ({
  ready: vi.fn(),
  actor: vi.fn(),
  rate: vi.fn(),
  save: vi.fn(),
  list: vi.fn(),
  get: vi.fn(),
}));
vi.mock('@/server/config', () => ({readiness: m.ready}));
vi.mock('@/server/auth', () => ({actor: m.actor}));
vi.mock('@/server/exams', () => ({saveExam: m.save, listExams: m.list, getExam: m.get}));
vi.mock('@/server/http', () => ({
  rateLimit: m.rate,
  sameOrigin: (r: Request) => r.headers.get('origin') === 'http://localhost:3000',
  apiError: (code: string, status: number) => Response.json({error: {code}}, {status}),
}));
import {GET, POST} from '@/app/api/exams/route';

const info = {school: 'مدرسة النور', className: 'السادس العلمي', subject: 'الرياضيات', year: '2026–2027'};

describe('exam papers', () => {
  it('a new paper fills its header from the workspace and passes the schema', () => {
    const doc = newExam(info);
    expect(doc.header.right).toContain('مدرسة النور');
    expect(doc.header.right).toContain('السادس العلمي');
    expect(doc.header.center).toContain('2026–2027');
    expect(examDocumentSchema.safeParse(doc).success).toBe(true);
  });
  it('numbers questions, branches and points in Arabic or English', () => {
    expect(questionLabel(0, defaultExamStyle)).toBe('السؤال الأول');
    expect(questionLabel(2, {...defaultExamStyle, questionNumbering: 'short'})).toBe('س٣');
    expect(branchLabel(1, defaultExamStyle)).toBe('ب');
    expect(branchLabel(4, defaultExamStyle)).toBe('هـ');
    expect(pointLabel(2, defaultExamStyle)).toBe('٣');
    expect(pointLabel(2, {...defaultExamStyle, pointNumbering: 'arabic'})).toBe('٣');
    const en = {...defaultExamStyle, language: 'en' as const};
    expect(questionLabel(0, en)).toBe('Question 1');
    expect(branchLabel(0, en)).toBe('a');
  });
  it('adds marks from branches and points when a question has none of its own', () => {
    const q = emptyQuestion();
    const b1 = {...emptyBranch(), marks: 4};
    const b2 = {
      ...emptyBranch(),
      children: [
        {...emptyPoint(), marks: 2},
        {...emptyPoint(), marks: 3},
      ],
    };
    q.children = [b1, b2];
    expect(nodeMarks(q)).toBe(9);
    const doc = {...newExam(info), questions: [q, {...emptyQuestion(), marks: 11}]};
    expect(totalMarks(doc)).toBe(20);
  });
  it('turns dots or underscores into blanks and keeps ready types well formed', () => {
    expect(blankParts('عاصمة العراق ... وأكبر مدنها ___')).toHaveLength(3);
    expect(emptyQuestion('mcq').options).toHaveLength(4);
    expect(emptyQuestion('match').pairs).toHaveLength(3);
  });
  it('rejects oversized or unsafe content', () => {
    const doc = newExam(info);
    expect(
      examDocumentSchema.safeParse({...doc, questions: Array.from({length: 41}, () => emptyQuestion())}).success
    ).toBe(false);
    expect(examDocumentSchema.safeParse({...doc, header: {...doc.header, logo: 'javascript:alert(1)'}}).success).toBe(
      false
    );
    expect(examDocumentSchema.safeParse({...doc, style: {...doc.style, fontSize: 40}}).success).toBe(false);
    const deep = emptyQuestion();
    deep.children = [{...emptyBranch(), children: [{...emptyPoint(), children: []} as never]}];
    expect(examDocumentSchema.safeParse({...doc, questions: [deep]}).success).toBe(false);
  });
});

describe('exams API', () => {
  const ws = crypto.randomUUID();
  const req = (body: unknown, origin = 'http://localhost:3000') =>
    new Request('http://localhost:3000/api/exams', {
      method: 'POST',
      headers: {'content-type': 'application/json', origin},
      body: JSON.stringify(body),
    });
  beforeEach(() => {
    vi.clearAllMocks();
    m.ready.mockReturnValue(true);
    m.actor.mockResolvedValue({id: crypto.randomUUID()});
    m.rate.mockResolvedValue(true);
  });
  it('validates commands, origin and authentication before saving', async () => {
    const create = {action: 'create', workspaceId: ws, title: 'امتحان', document: newExam(info)};
    expect((await POST(req(create, 'https://evil.test'))).status).toBe(403);
    expect((await POST(req({...create, title: ''}))).status).toBe(400);
    expect((await POST(req({...create, extra: 1}))).status).toBe(400);
    m.actor.mockResolvedValueOnce(null);
    expect((await POST(req(create))).status).toBe(401);
    expect(m.save).not.toHaveBeenCalled();
    m.save.mockResolvedValue({id: crypto.randomUUID(), version: 1, updatedAt: new Date().toISOString()});
    expect((await POST(req(create))).status).toBe(200);
    expect(examCommandSchema.parse(m.save.mock.calls[0][1]).action).toBe('create');
  });
  it('maps plan and conflict errors and validates read parameters', async () => {
    m.save.mockRejectedValueOnce(new Error('FEATURE_NOT_ENABLED'));
    const del = {action: 'delete', workspaceId: ws, examId: crypto.randomUUID(), version: 1};
    expect((await POST(req(del))).status).toBe(403);
    m.save.mockRejectedValueOnce(new Error('VERSION_CONFLICT'));
    expect((await POST(req(del))).status).toBe(409);
    expect((await GET(new Request(`http://localhost:3000/api/exams?workspace=bad`))).status).toBe(400);
    m.list.mockResolvedValue([]);
    expect((await GET(new Request(`http://localhost:3000/api/exams?workspace=${ws}`))).status).toBe(200);
  });
});
describe('numbering suffixes and digit systems', () => {
  it('formats labels and marks with the chosen digits', () => {
    const latin = {...defaultExamStyle, digits: 'latn' as const, questionNumbering: 'short' as const};
    expect(questionLabel(2, latin)).toBe('س3');
    expect(questionLabel(2, {...latin, digits: 'arab'})).toBe('س٣');
    expect(pointLabel(1, {...defaultExamStyle, digits: 'arab'})).toBe('٢');
    expect(pointLabel(1, {...defaultExamStyle, digits: 'latn'})).toBe('2');
    expect(paperDigits(defaultExamStyle, 'latn')).toBe('latn');
    expect(paperDigits({...defaultExamStyle, digits: 'arab'}, 'latn')).toBe('arab');
    expect(paperDigits({...defaultExamStyle, language: 'en'}, 'arab')).toBe('latn');
  });
  it('papers saved before pictures, suffixes and digits existed still open', () => {
    const doc = newExam(info);
    const old = JSON.parse(JSON.stringify(doc));
    for (const k of ['questionSuffix', 'branchSuffix', 'pointSuffix', 'digits']) delete old.style[k];
    for (const q of old.questions) {
      delete q.image;
      delete q.imageWidth;
    }
    const parsed = examDocumentSchema.safeParse(old);
    expect(parsed.success).toBe(true);
    expect(parsed.data?.style.questionSuffix).toBe(':');
    expect(parsed.data?.questions[0].imageWidth).toBe(60);
    expect(
      examDocumentSchema.safeParse({...doc, questions: [{...doc.questions[0], image: 'https://x/y.png'}]}).success
    ).toBe(false);
  });
});
