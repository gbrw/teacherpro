import {describe, expect, it, vi} from 'vitest';
vi.mock('server-only', () => ({}));
vi.mock('@/server/db', () => ({transaction: vi.fn()}));
import {bookFigures, parseQuestions, parseRoster} from '@/server/ai-tools';
describe('AI replies are checked before use', () => {
  it('keeps only names, strips list numbers, never invents, and flags unclear or repeated names', () => {
    const names = parseRoster(
      'تفضل: {"names":[{"name":"1- علي حسن","unsure":false},{"name":"زينب ؟","unsure":true},{"name":"علي حسن"},{"name":"x"},"مريم عباس"]}'
    );
    expect(names).toEqual([
      {name: 'علي حسن', unsure: false},
      {name: 'زينب ؟', unsure: true},
      {name: 'علي حسن', unsure: true},
      {name: 'مريم عباس', unsure: false},
    ]);
    expect(parseRoster('لا أستطيع القراءة')).toEqual([]);
  });
  it('turns generated questions into valid quiz questions and drops broken ones', () => {
    const qs = parseQuestions(
      JSON.stringify({
        questions: [
          {type: 'mcq', text: 'ناتج 2+2؟', choices: ['3', '4', '5', '6'], answer: 1},
          {type: 'tf', text: 'الأرض كروية', answer: true},
          {type: 'short', text: 'عاصمة العراق؟', answer: 'بغداد'},
          {type: 'mcq', text: 'بلا إجابة', choices: ['أ', 'ب'], answer: 9},
          {type: 'essay', text: ''},
        ],
      }),
      10
    );
    expect(qs.map(q => q.type)).toEqual(['mcq', 'tf', 'short']);
    const mcq = qs[0];
    if (mcq.type !== 'mcq') throw new Error('mcq');
    expect(mcq.choices.find(c => c.id === mcq.answer)?.text).toBe('4');
    expect(new Set(qs.map(q => q.id)).size).toBe(3);
  });
  it('sends only figures from the grade book: averages and score bands, no names', () => {
    const grades = {
      books: [{id: 'b'}],
      columns: [
        {id: 'c', bookId: 'b', name: 'الشهر الأول', maxScore: 20, enabled: true, archived: false, kind: 'monthly'},
      ],
      cells: [
        {columnId: 'c', score: 10},
        {columnId: 'c', score: 18},
        {columnId: 'c', score: null},
      ],
      roster: {students: [{name: 'علي حسن'}]},
    } as never;
    const f = bookFigures(grades, 'b');
    expect(f).toEqual([{column: 'الشهر الأول', students: 2, average: 70, below50: 0, bands: [0, 1, 0, 0, 0, 1]}]);
    expect(JSON.stringify(f)).not.toContain('علي');
  });
});
