import {describe, expect, it} from 'vitest';
import {spokenTable, spokenText} from '@/domain/ask-speech';
import type {AskResult} from '@/domain/ask';
const table = (columns: string[], rows: (string | number | null)[][], title = 'النتيجة'): AskResult => ({
  title,
  columns: columns.map(label => ({label, type: 'text'})),
  rows,
  total: rows.length,
  truncated: false,
});
describe('what the assistant says aloud', () => {
  it('a single number', () => expect(spokenTable(table(['عدد الناجحين'], [[12]]))).toBe('عدد الناجحين 12.'));
  it('the first names of a list of students', () => {
    const rows = ['علي', 'زينب', 'محمد', 'نور', 'حيدر', 'مريم'].map(n => [n, 'الأول', 3]);
    expect(spokenTable(table(['الطالب', 'الصف', 'أيام الغياب'], rows, 'الغياب'), true)).toBe(
      'الغياب: 6 طلاب. علي، زينب، محمد، نور، حيدر وغيرهم. وجهّزت رسائل لأولياء أمورهم.'
    );
  });
  it('a few rows of another table', () => {
    const r = table(
      ['الصف', 'الشعبة', 'المعدل'],
      [
        ['الأول', 'أ', 70.5],
        ['الأول', 'ب', 68],
        ['الثاني', 'أ', null],
        ['الثالث', 'أ', 60],
      ],
      'مقارنة الشعب'
    );
    expect(spokenTable(r)).toContain('مقارنة الشعب: 4 نتيجة. الصف الأول، الشعبة أ، المعدل 70.5');
    expect(spokenTable(r)).toContain('المعدل غير مسجل');
    expect(spokenTable(r)).toContain('وغيرها في الجدول');
  });
  it('nothing found', () => expect(spokenTable(table(['الطالب'], []))).toBe('لا توجد نتائج لهذا السؤال.'));
  it('text without Markdown', () => expect(spokenText('## العنوان\n- **أولًا** خطوة')).toBe('العنوان أولًا خطوة'));
});
