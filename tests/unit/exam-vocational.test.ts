import {describe, expect, it} from 'vitest';
import {
  detectSubject,
  emptyBranch,
  emptyPoint,
  emptyQuestion,
  examDocumentSchema,
  examTypes,
  examWarnings,
  headerSubject,
  newExam,
  subjectKinds,
  subjectSymbols,
  subjectTables,
  subjectTools,
  symbolText,
  withHeaderSubject,
  type ExamDocument,
} from '@/domain/exams';

const paper = (subject: string): ExamDocument =>
  newExam({school: 'إعدادية الصناعة', className: 'الرابع', subject, year: '2026-2027'});

describe('vocational and computing subjects', () => {
  it('are read from the header', () => {
    expect(detectSubject('المادة: الحاسوب')).toBe('computer');
    expect(detectSubject('المادة: علوم الحاسوب')).toBe('computer');
    expect(detectSubject('المادة: البرمجة')).toBe('computer');
    expect(detectSubject('المادة: المحاسبة')).toBe('commercial');
    expect(detectSubject('المادة: مسك الدفاتر')).toBe('commercial');
    expect(detectSubject('المادة: الرسم الصناعي')).toBe('vocational');
    expect(detectSubject('المادة: الكهرباء')).toBe('vocational');
    expect(detectSubject('المادة: الإنتاج الزراعي')).toBe('vocational');
  });
  it('leave the older subjects as they were', () => {
    expect(detectSubject('المادة: الرياضيات')).toBe('math');
    expect(detectSubject('المادة: الفيزياء')).toBe('physics');
    expect(detectSubject('المادة: الأحياء')).toBe('biology');
    expect(detectSubject('المادة: التربية الإسلامية')).toBe('islamic');
    expect(detectSubject('المادة: الفنية')).toBe('general');
  });
  it('offer a code block only to computing', () => {
    expect(subjectTools.computer).toContain('code');
    for (const k of subjectKinds) if (k !== 'computer') expect(subjectTools[k]).not.toContain('code');
  });
  it('every subject has its tables and symbols, and ready tables are rectangular', () => {
    for (const k of subjectKinds) {
      expect(subjectTables[k]).toBeDefined();
      expect(subjectSymbols[k]).toBeDefined();
      for (const t of subjectTables[k]) {
        expect(t.rows.length).toBeGreaterThan(1);
        expect(new Set(t.rows.map(r => r.length)).size).toBe(1);
      }
    }
    expect(subjectTables.commercial.map(t => t.name)).toContain('قيد يومية');
  });
  it('a code block passes the schema and keeps its spaces', () => {
    const doc = paper('الحاسوب');
    const code = 'for i in range(3):\n    print(i)';
    const q = {...emptyQuestion(), text: 'ما ناتج البرنامج؟', marks: 5};
    const parsed = examDocumentSchema.parse({
      ...doc,
      questions: [{...q, quote: {style: 'code', text: code, source: 'Python', start: 1}}],
    });
    expect(parsed.questions[0].quote?.text).toBe(code);
  });
});

describe('symbols', () => {
  it('diacritics show on a dotted circle and insert alone', () => {
    const fatha = subjectSymbols.arabic[0].items[0];
    expect(fatha).toBe('◌َ');
    expect(symbolText(fatha)).toBe('َ');
    expect(symbolText('ə')).toBe('ə');
  });
});

describe('header subject and kind of paper', () => {
  it('reads and replaces the subject written in the header', () => {
    const h = {right: 'المدرسة: النور\nالمادة: الحاسوب\nالصف: الرابع', center: 'امتحان', left: ''};
    expect(headerSubject(h)).toBe('الحاسوب');
    const next = withHeaderSubject(h, 'المحاسبة');
    expect(next.right).toBe('المدرسة: النور\nالمادة: المحاسبة\nالصف: الرابع');
    expect(detectSubject([next.right, next.center, next.left].join('\n'))).toBe('commercial');
  });
  it('adds the subject when the header has none', () => {
    const next = withHeaderSubject({right: 'المدرسة: النور', center: '', left: ''}, 'الفيزياء');
    expect(next.right).toBe('المدرسة: النور\nالمادة: الفيزياء');
  });
  it('a new paper starts with a known kind of paper', () => {
    expect(examTypes).toContain(paper('الحاسوب').header.center.split('\n')[0]);
  });
});

describe('marks of a question against its parts', () => {
  const doc = (q: ExamDocument['questions'][number]): ExamDocument => ({...paper('الرياضيات'), questions: [q]});
  const branch = (marks: number) => ({...emptyBranch(), text: 'فرع', marks});
  it('warns when the parts of a question add up to more than its own marks', () => {
    const q = {...emptyQuestion(), text: 'سؤال', marks: 6, children: [branch(4), branch(4)]};
    expect(examWarnings(doc(q)).some(w => w.includes('(8)') && w.includes('(6)'))).toBe(true);
  });
  it('is quiet when they agree, add up to less, have no marks, or with «أجب عن» counted', () => {
    const agree = {...emptyQuestion(), text: 'سؤال', marks: 8, children: [branch(4), branch(4)]};
    const bare = {...emptyQuestion(), text: 'سؤال', marks: 10, children: [{...emptyBranch(), text: 'فرع'}]};
    const choose = {...emptyQuestion(), text: 'سؤال', marks: 5, choose: 1, children: [branch(5), branch(5)]};
    const less = {...emptyQuestion(), text: 'سؤال', marks: 4, children: [branch(2)]};
    for (const q of [agree, bare, choose, less])
      expect(examWarnings(doc(q)).filter(w => w.includes('مجموع فروعه'))).toEqual([]);
  });
  it('checks a branch against its points', () => {
    const b = {
      ...branch(3),
      children: [
        {...emptyPoint(), text: 'نقطة', marks: 2},
        {...emptyPoint(), text: 'نقطة', marks: 2},
      ],
    };
    const q = {...emptyQuestion(), text: 'سؤال', marks: null, children: [b]};
    expect(examWarnings(doc(q)).some(w => w.includes('(4)') && w.includes('(3)'))).toBe(true);
  });
});
