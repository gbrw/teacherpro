import type {AskResult} from './ask';

// What «اسأل مسار» says aloud: a short sentence, not the whole table (a number, the first names of a list, or a few
// rows), so a teacher holding the phone in class hears the answer at once.
const plain = (v: string | number | null) => (v === null ? 'غير مسجل' : String(v));
export function spokenTable(r: AskResult, withMessages = false) {
  const tail = withMessages ? ' وجهّزت رسائل لأولياء أمورهم.' : '';
  if (!r.rows.length) return 'لا توجد نتائج لهذا السؤال.';
  if (r.rows.length === 1 && r.columns.length <= 3)
    return `${r.columns.map((c, i) => `${c.label} ${plain(r.rows[0][i])}`).join('، ')}.${tail}`;
  const studentColumn = r.columns.findIndex(c => c.label === 'الطالب');
  if (studentColumn >= 0) {
    const names = r.rows.slice(0, 5).map(row => plain(row[studentColumn]));
    return `${r.title}: ${r.total} ${r.total === 1 ? 'طالب' : r.total <= 10 ? 'طلاب' : 'طالبًا'}. ${names.join('، ')}${r.total > names.length ? ' وغيرهم' : ''}.${tail}`;
  }
  const rows = r.rows
    .slice(0, 3)
    .map(row => r.columns.map((c, i) => `${c.label} ${plain(row[i])}`).join('، '))
    .join('. ');
  return `${r.title}: ${r.total} نتيجة. ${rows}${r.total > 3 ? '، وغيرها في الجدول' : ''}.${tail}`;
}
// Text answers lose list marks and Markdown before being read, and are kept short.
export const spokenText = (text: string) =>
  text
    .replace(/[#*_`>|]/g, ' ')
    .replace(/^\s*[-•]\s*/gm, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 600);
