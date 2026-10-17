import {nextStudentCodes, studentFields, type StudentFields} from '@/domain/students';
export {IMPORT_BYTES, IMPORT_ROWS, parseCsv, validateXlsxZip} from './student-file-core';
import {readStudentFileDirect} from './student-file-core';
const headers = ['code', 'name', 'phone', 'notes'];
// Files and exports use Arabic headings; English ones are still read.
const arabic: Record<string, string> = {code: 'رمز الطالب', name: 'اسم الطالب', phone: 'الهاتف', notes: 'ملاحظات'};
const aliases: Record<string, string> = {
  'رمز الطالب': 'code',
  الرمز: 'code',
  'اسم الطالب': 'name',
  الاسم: 'name',
  اسم: 'name',
  الأسماء: 'name',
  الاسماء: 'name',
  'أسماء الطلاب': 'name',
  'اسماء الطلاب': 'name',
  الطالب: 'name',
  'الاسم الكامل': 'name',
  الهاتف: 'phone',
  'رقم الهاتف': 'phone',
  ملاحظات: 'notes',
  الملاحظات: 'notes',
  ملاحظة: 'notes',
};
// A sequence column (ت، تسلسل…) is ignored.
const sequence = new Set(['ت', 'تسلسل', 'التسلسل', 'م', '#', 'no', 'no.', 'seq', 'رقم', 'الرقم', 'العدد']);
const isNumber = (v: string) => /^[\d\u0660-\u0669\u06F0-\u06F9]+[.)\-]?$/.test(v.trim());
// Any list of names becomes the import table: with known headings it is read as it is; otherwise every row gives
// one name (its first cell that is not a number), and a heading row or a sequence column is skipped.
export function normalizeStudentMatrix(matrix: string[][]): string[][] {
  const rows = matrix.map(r => r.map(v => String(v ?? '').trim())).filter(r => r.some(v => v !== ''));
  if (!rows.length) return [];
  const first = rows[0].map(v => v.toLowerCase());
  const mapped = first.map(v => aliases[v] ?? (headers.includes(v) ? v : sequence.has(v) ? 'seq' : ''));
  if (mapped.includes('name')) {
    const keep = mapped.map((m, i) => (m && m !== 'seq' ? i : -1)).filter(i => i >= 0);
    const named = keep.filter((i, k) => keep.findIndex(j => mapped[j] === mapped[i]) === k);
    return rows.map((r, n) => named.map(i => (n === 0 ? mapped[i] : (r[i] ?? ''))));
  }
  const names: string[][] = [['name']];
  rows.forEach((r, n) => {
    const name = r.find(v => v !== '' && !isNumber(v)) ?? '';
    if (!name) return;
    if (n === 0 && (sequence.has(name.toLowerCase()) || aliases[name.toLowerCase()] === 'name')) return;
    names.push([name]);
  });
  return names;
}
export function readStudentFile(file: File): Promise<string[][]> {
  if (typeof Worker === 'undefined') return readStudentFileDirect(file);
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./student-file-worker.ts', import.meta.url), {type: 'module'});
    const timer = setTimeout(() => {
      worker.terminate();
      reject(new Error('FILE_LIMIT'));
    }, 10000);
    worker.onmessage = (event: MessageEvent<{rows?: string[][]; error?: string}>) => {
      clearTimeout(timer);
      worker.terminate();
      if (event.data.error) reject(new Error(event.data.error));
      else resolve(event.data.rows ?? []);
    };
    worker.onerror = () => {
      clearTimeout(timer);
      worker.terminate();
      reject(new Error('INVALID_FILE'));
    };
    worker.postMessage(file);
  });
}
export type ImportPreview = {line: number; row: StudentFields | null; errors: string[]; duplicate: boolean};
export function previewStudents(raw: string[][], existing: string[]): ImportPreview[] {
  const matrix = normalizeStudentMatrix(raw);
  if (matrix.length < 2) throw new Error('INVALID_FILE');
  const cols = matrix[0].map(v => aliases[v.trim()] ?? v.trim().toLowerCase());
  if (!cols.includes('name') || new Set(cols).size !== cols.length || cols.some(c => !headers.includes(c)))
    throw new Error('INVALID_FILE');
  const known = new Set(existing.map(v => v.toLocaleLowerCase()));
  const body = matrix.slice(1);
  const given = body.map(row => (cols.includes('code') ? (row[cols.indexOf('code')] ?? '').trim() : ''));
  // Rows without a code (or a file without the code column) get the next free numbers automatically.
  const generated = nextStudentCodes([...existing, ...given.filter(Boolean)], given.filter(c => !c).length);
  const codes = given.map(c => c || generated.shift()!);
  const counts = new Map<string, number>();
  for (const code of codes) counts.set(code.toLocaleLowerCase(), (counts.get(code.toLocaleLowerCase()) ?? 0) + 1);
  return body.map((cells, i) => {
    const data = Object.fromEntries(
      headers.map(k => {
        if (k === 'code') return [k, codes[i]];
        let value = cells[cols.indexOf(k)] ?? '';
        if (value.startsWith("'") && /^[\s\u0000-\u001f]*[=+@-]/.test(value.slice(1))) value = value.slice(1);
        return [k, value];
      })
    );
    const parsed = studentFields.safeParse(data);
    const code = String(data.code).trim().toLocaleLowerCase();
    const errors: string[] = [];
    if (cells.length !== cols.length) errors.push('COLUMN_COUNT');
    if (!parsed.success) errors.push(...parsed.error.issues.map(e => String(e.path[0])));
    if ((counts.get(code) ?? 0) > 1) errors.push('BATCH_DUPLICATE');
    return {line: i + 2, row: parsed.success ? parsed.data : null, errors, duplicate: known.has(code)};
  });
}
export function safeCell(value: string) {
  return /^[\s\u0000-\u001f]*[=+@-]/.test(value) ? `'${value}` : value;
}
export function studentsCsv(rows: StudentFields[]) {
  return (
    '\uFEFF' +
    [headers.map(h => arabic[h]), ...rows.map(r => headers.map(k => safeCell(r[k as keyof StudentFields])))]
      .map(row => row.map(v => '"' + v.replaceAll('"', '""') + '"').join(','))
      .join('\r\n')
  );
}
export async function studentsXlsx(rows: StudentFields[]) {
  const Excel = await import('exceljs');
  const wb = new Excel.Workbook();
  const sheet = wb.addWorksheet('الطلاب', {views: [{rightToLeft: true, state: 'frozen', ySplit: 1}]});
  sheet.columns = [
    {header: 'ت', key: 'seq', width: 6},
    ...headers.map(h => ({header: arabic[h], key: h, width: h === 'name' ? 32 : h === 'notes' ? 40 : 16})),
  ];
  rows.forEach((r, i) =>
    sheet.addRow({seq: i + 1, ...Object.fromEntries(headers.map(k => [k, safeCell(r[k as keyof StudentFields])]))})
  );
  tidySheet(sheet, 1);
  sheet.autoFilter = 'A1:E1';
  return new Uint8Array(await wb.xlsx.writeBuffer());
}
// The import template: one Arabic column for the names, nothing else.
export async function studentsTemplateXlsx() {
  const Excel = await import('exceljs');
  const wb = new Excel.Workbook();
  const sheet = wb.addWorksheet('أسماء الطلاب', {views: [{rightToLeft: true, state: 'frozen', ySplit: 1}]});
  sheet.columns = [{header: 'اسم الطالب', key: 'name', width: 40}];
  for (let i = 0; i < 30; i++) sheet.addRow({name: ''});
  tidySheet(sheet, 1);
  return new Uint8Array(await wb.xlsx.writeBuffer());
}
// A tidy table: a coloured bold heading, thin borders, right-aligned Arabic text and centred numbers.
export function tidySheet(sheet: import('exceljs').Worksheet, headRow: number) {
  const border = {style: 'thin' as const, color: {argb: 'FFBFC5D2'}};
  sheet.eachRow((row, n) => {
    if (n < headRow) return;
    row.eachCell({includeEmpty: true}, cell => {
      cell.border = {top: border, bottom: border, left: border, right: border};
      cell.alignment = {
        vertical: 'middle',
        horizontal: n === headRow || typeof cell.value === 'number' ? 'center' : 'right',
        wrapText: true,
      };
    });
    if (n === headRow) {
      row.font = {bold: true, color: {argb: 'FFFFFFFF'}};
      row.fill = {type: 'pattern', pattern: 'solid', fgColor: {argb: 'FF2563EB'}};
      row.height = 24;
    }
  });
}
export function downloadFile(data: BlobPart, name: string, type: string) {
  const url = URL.createObjectURL(new Blob([data], {type}));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
