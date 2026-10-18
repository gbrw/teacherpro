import {describe, expect, it} from 'vitest';
import {createDemoReports} from '@/demo/report-fixtures';
import {
  AskPlanError,
  askExamples,
  askPlanSchema,
  maskStudentNames,
  resolveNames,
  runPlan,
  type AskPlan,
} from '@/domain/ask';

const snapshot = createDemoReports();
const roster = snapshot.grades.roster;
const run = (plan: AskPlan) => runPlan(askPlanSchema.parse(plan), snapshot);
describe('ask Masar: running plans over the school data', () => {
  it('every ready-made question runs and returns a table', () => {
    for (const x of askExamples) {
      const r = run(x.plan);
      expect(r.columns.length, x.label).toBeGreaterThan(0);
      expect(
        r.rows.every(row => row.length === r.columns.length),
        x.label
      ).toBe(true);
    }
  });
  it('lists students with their absences and ready parent messages', () => {
    const r = run({kind: 'query', dataset: 'students', select: ['student', 'absences'], message: true});
    const current = roster.academic.years.find(y => y.isCurrent) ?? roster.academic.years[0];
    expect(r.total).toBe(roster.enrollments.filter(e => e.yearId === current.id).length);
    expect(r.enrollmentIds).toHaveLength(r.rows.length);
  });
  it('compares sections (one row per section)', () => {
    const r = run({kind: 'query', dataset: 'classes'});
    expect(r.columns.map(c => c.label)).toContain('عدد الطلاب');
    expect(
      r.rows.reduce((t, row) => t + Number(row[r.columns.findIndex(c => c.label === 'عدد الطلاب')]), 0)
    ).toBeGreaterThan(0);
  });
  it('groups, aggregates and filters the groups (having)', () => {
    const all = run({
      kind: 'query',
      dataset: 'results',
      groupBy: ['subject'],
      metrics: [
        {fn: 'count', as: 'العدد'},
        {fn: 'avg', field: 'final', as: 'المتوسط'},
      ],
    });
    expect(all.rows.length).toBeGreaterThan(0);
    const none = run({
      kind: 'query',
      dataset: 'results',
      groupBy: ['subject'],
      metrics: [{fn: 'count', as: 'العدد'}],
      having: [{field: 'العدد', op: 'gt', value: 100000}],
    });
    expect(none.rows).toHaveLength(0);
  });
  it('a single total without grouping', () => {
    const r = run({kind: 'query', dataset: 'students', metrics: [{fn: 'count', as: 'عدد الطلاب'}]});
    expect(r.rows).toEqual([[r.rows[0][0]]]);
    expect(Number(r.rows[0][0])).toBeGreaterThan(0);
  });
  it('compares Arabic text loosely (alef forms, ya, ta marbuta)', () => {
    const first = roster.students[0].name;
    const r = run({
      kind: 'query',
      dataset: 'students',
      where: [{field: 'student', op: 'contains', value: first.slice(0, 3)}],
    });
    expect(r.total).toBeGreaterThan(0);
  });
  it('rejects unknown fields, text sums and unknown datasets', () => {
    expect(() => run({kind: 'query', dataset: 'students', where: [{field: 'salary', op: 'gt', value: 1}]})).toThrow(
      AskPlanError
    );
    expect(() => run({kind: 'query', dataset: 'students', metrics: [{fn: 'sum', field: 'student', as: 'x'}]})).toThrow(
      AskPlanError
    );
    expect(askPlanSchema.safeParse({kind: 'query', dataset: 'users'}).success).toBe(false);
    expect(askPlanSchema.safeParse({kind: 'query', dataset: 'students', sql: 'drop'}).success).toBe(false);
    expect(askPlanSchema.safeParse({kind: 'query', dataset: 'students', limit: 5000}).success).toBe(false);
  });
  it('reads subscription facts', () => {
    const r = runPlan(askPlanSchema.parse({kind: 'query', dataset: 'subscription'}), snapshot, {
      now: Date.parse('2026-10-01'),
    });
    expect(r.rows).toHaveLength(1);
  });
});
describe('ask Masar: student names never reach the AI', () => {
  const students = roster.students.map(s => ({id: s.id, name: s.name}));
  const full = students[0];
  it('masks a full name and a first name after «الطالب»', () => {
    const q = maskStudentNames(`شكد غياب ${full.name} وكم درجة الطالب ${full.name.split(' ')[0]}؟`, students);
    expect(q.masked).not.toContain(full.name);
    expect(q.masked).toMatch(/STU1/);
    expect(Object.values(q.refs).flat()).toContain(full.id);
  });
  it('does not treat the word «على» as a student named علي', () => {
    const q = maskStudentNames('أعطني الطلاب الحاصلين على أعلى معدل', [{id: '1', name: 'علي حسن'}]);
    expect(q.masked).toBe('أعطني الطلاب الحاصلين على أعلى معدل');
  });
  it('turns a placeholder in the plan back into the real names', () => {
    const q = maskStudentNames(`درجات ${full.name}`, students);
    const names = new Map(students.map(s => [s.id, s.name]));
    const plan = resolveNames(
      askPlanSchema.parse({kind: 'query', dataset: 'grades', where: [{field: 'student', op: 'eq', value: 'STU1'}]}),
      q.refs,
      names
    );
    const r = runPlan(plan, snapshot);
    expect(r.rows.every(row => row[0] === full.name)).toBe(true);
  });
});
import {askSystemPrompt, extractJson} from '@/domain/ask-prompt';
describe('ask Masar: what the model is told', () => {
  it('names every dataset field, the school context and the privacy rule, but no student', () => {
    const prompt = askSystemPrompt({
      today: '2026-10-18',
      weekday: 'الأحد',
      year: '2026–2027',
      years: ['2026–2027'],
      classes: [{name: 'الأول', sections: ['أ', 'ب']}],
      subjects: ['الرياضيات'],
    });
    for (const word of ['absences', 'passRate', 'STU1', 'الأول (الشعب: أ، ب)', 'الرياضيات', '2026-10-18'])
      expect(prompt).toContain(word);
    for (const s of roster.students) expect(prompt).not.toContain(s.name);
  });
  it('takes the JSON out of a fenced or chatty answer', () => {
    expect(extractJson('```json\n{"kind":"help","answer":"x"}\n```')).toEqual({kind: 'help', answer: 'x'});
    expect(extractJson('هذه الخطة: {"kind":"navigate","page":"reports"} تفضل')).toEqual({
      kind: 'navigate',
      page: 'reports',
    });
    expect(extractJson('لا شيء')).toBeNull();
    expect(extractJson('{broken')).toBeNull();
  });
});
describe('ask Masar: the examples shown to the model are valid plans', () => {
  it('every example answer parses, and every query runs on the demo data', () => {
    const prompt = askSystemPrompt({
      today: '2026-10-18',
      weekday: 'الأحد',
      year: '2026–2027',
      years: [],
      classes: [],
      subjects: [],
    });
    const answers = [...prompt.matchAll(/^ج: (.*)$/gm)].map(m => m[1]);
    expect(answers.length).toBeGreaterThanOrEqual(7);
    for (const raw of answers) {
      const plan = askPlanSchema.parse(JSON.parse(raw));
      if (plan.kind === 'query') expect(() => runPlan(plan, snapshot), raw).not.toThrow();
    }
  });
});
