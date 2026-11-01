import {describe, expect, it} from 'vitest';
import {
  chooseText,
  detectSubject,
  emptyBranch,
  emptyQuestion,
  examDocumentSchema,
  examWarnings,
  newExam,
  nodeMarks,
  paperInstruction,
  paperSubject,
  sectionMarks,
  subjectTools,
  totalMarks,
  type ExamDocument,
} from '@/domain/exams';
import {paginate} from '@/components/exam-paper';

const exam = (marks: number[], choose = 0): ExamDocument => {
  const doc = newExam({school: 'ثانوية الاختبار', className: 'الخامس', subject: 'الفيزياء', year: '2026-2027'});
  return {
    ...doc,
    style: {...doc.style, choose},
    questions: marks.map(m => ({...emptyQuestion(), text: 'سؤال', marks: m})),
  };
};
describe('subjects and their tools', () => {
  it('reads the subject after «المادة» in the header', () => {
    expect(detectSubject('المدرسة: النور\nالمادة: الرياضيات\nالصف: الثالث')).toBe('math');
    expect(detectSubject('المادة: التربية الإسلامية')).toBe('islamic');
    expect(detectSubject('المادة: اللغة العربية')).toBe('arabic');
    expect(detectSubject('Subject: English')).toBe('english');
    expect(detectSubject('المادة: الكيمياء')).toBe('chemistry');
    expect(detectSubject('المادة: الفنية')).toBe('general');
  });
  it('the teacher may set the subject by hand', () => {
    const doc = exam([10]);
    expect(paperSubject(doc)).toBe('physics');
    expect(paperSubject({...doc, style: {...doc.style, subject: 'islamic'}})).toBe('islamic');
  });
  it('each subject sees only what it needs', () => {
    expect(subjectTools.math).toContain('equation');
    expect(subjectTools.math).not.toContain('quran');
    expect(subjectTools.islamic).toEqual(expect.arrayContaining(['quran', 'hadith']));
    expect(subjectTools.islamic).not.toContain('equation');
    expect(subjectTools.arabic).toContain('poem');
    expect(subjectTools.chemistry).toContain('chemistry');
    expect(subjectTools.arabic).not.toContain('table');
  });
});
describe('«أجب عن N فقط» and the total', () => {
  it('answering four of five questions of 25 makes 100, not 125', () => {
    expect(totalMarks(exam([25, 25, 25, 25, 25]))).toBe(125);
    expect(totalMarks(exam([25, 25, 25, 25, 25], 4))).toBe(100);
  });
  it('answering three of four branches of 10 makes 30', () => {
    const q = {
      ...emptyQuestion(),
      choose: 3,
      children: [1, 2, 3, 4].map(() => ({...emptyBranch(), text: 'فرع', marks: 10})),
    };
    expect(nodeMarks(q)).toBe(30);
  });
  it('the instruction says how many and the marks of each', () => {
    const doc = exam([25, 25, 25, 25, 25], 4);
    expect(paperInstruction(doc, {...doc.style, digits: 'latn'})).toBe(
      'ملاحظة: أجب عن أربعة أسئلة فقط، لكل سؤال 25 درجة'
    );
    expect(chooseText(3, doc.style, 'parts')).toBe('(أجب عن ثلاثة فقط)');
    expect(chooseText(4, {...doc.style, language: 'en'}, 'parts')).toBe('(Choose four only)');
  });
  it('a section heading counts the questions under it', () => {
    const doc = exam([20, 20, 10]);
    doc.questions[0].section = 'القواعد';
    doc.questions[2].section = 'الإملاء';
    expect(sectionMarks(doc, 0)).toBe(40);
    expect(sectionMarks(doc, 2)).toBe(10);
  });
});
describe('the check before printing', () => {
  it('an empty paper, an empty question, a missing mark and a total that differs from the header', () => {
    const doc = exam([25]);
    doc.header.left = 'الدرجة الكلية: ١٠٠';
    doc.questions.push({...emptyQuestion()});
    doc.questions.push({...emptyQuestion(), text: 'بلا درجة'});
    const w = examWarnings(doc);
    expect(w).toContain('السؤال الثاني فارغ.');
    expect(w).toContain('السؤال الثالث بلا درجة.');
    expect(w).toContain('مجموع الدرجات (25) لا يساوي الدرجة الكلية المكتوبة في الرأس (100).');
    const empty = newExam({school: '', className: '', subject: '', year: ''});
    expect(examWarnings(empty)).toContain('الورقة فارغة: لا يوجد سؤال مكتوب.');
  });
  it('an equation left open', () => {
    const doc = exam([10]);
    doc.questions[0].text = 'جد $\\frac{1}{2}';
    expect(examWarnings(doc).some(w => w.includes('معادلة غير مكتملة'))).toBe(true);
  });
  it('a correct paper has nothing to say', () => {
    const doc = exam([50, 50]);
    doc.header.left = 'الدرجة الكلية: 100';
    expect(examWarnings(doc)).toEqual([]);
  });
});
describe('papers saved before these tools', () => {
  it('open with the new parts empty', () => {
    const doc = exam([10]);
    const old = JSON.parse(JSON.stringify(doc));
    for (const q of old.questions)
      for (const k of ['section', 'choose', 'answer', 'table', 'figure', 'quote']) delete q[k];
    for (const k of ['subject', 'choose', 'pageNumbers', 'fitOnePage']) delete old.style[k];
    delete old.header.teacher;
    const parsed = examDocumentSchema.parse(old);
    expect(parsed.questions[0]).toMatchObject({
      section: '',
      choose: 0,
      answer: 'lines',
      table: null,
      figure: null,
      quote: null,
    });
    expect(parsed.style).toMatchObject({subject: 'auto', choose: 0, pageNumbers: true, fitOnePage: false});
    expect(parsed.header.teacher).toBe('');
  });
  it('a table, a drawing or a quote too big or of an unknown kind is refused', () => {
    const doc = exam([10]);
    const bad = (patch: object) =>
      examDocumentSchema.safeParse({...doc, questions: [{...doc.questions[0], ...patch}]}).success;
    expect(bad({figure: {type: 'rocket', values: {}}})).toBe(false);
    expect(bad({quote: {style: 'song', text: 'x', source: ''}})).toBe(false);
    expect(bad({table: {rows: Array(13).fill(['a']), header: true, caption: ''}})).toBe(false);
    expect(bad({table: {rows: [['a', 'b']], header: false, caption: ''}})).toBe(true);
  });
});
describe('pages', () => {
  const blocks = (...h: (number | [number, boolean])[]) =>
    h.map(x => (Array.isArray(x) ? {height: x[0], keepNext: x[1]} : {height: x}));
  it('a block that does not fit starts a new page', () => {
    expect(paginate(blocks(400, 400, 400), 1000).pages).toEqual([[0, 1], [2]]);
  });
  it('a question line travels with its first part', () => {
    // The line (keep with next) would fit, but its part would not: both go to the next page.
    expect(paginate(blocks(800, [100, true], 300), 1000).pages).toEqual([[0], [1, 2]]);
  });
  it('a section heading, a question line and its part travel together', () => {
    expect(paginate(blocks(700, [50, true], [50, true], 300), 1000).pages).toEqual([[0], [1, 2, 3]]);
  });
});
