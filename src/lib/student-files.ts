import {nextStudentCodes, studentFields, type StudentFields} from '@/domain/students';
export {IMPORT_BYTES, IMPORT_ROWS, parseCsv, validateXlsxZip} from './student-file-core';
import {readStudentFileDirect} from './student-file-core';
const headers = ['code', 'name', 'phone', 'notes'];
const aliases: Record<string, string> = {'رمز الطالب': 'code', 'اسم الطالب': 'name', الهاتف: 'phone', ملاحظات: 'notes'};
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
export function previewStudents(matrix: string[][], existing: string[]): ImportPreview[] {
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
    [headers, ...rows.map(r => headers.map(k => safeCell(r[k as keyof StudentFields])))]
      .map(row => row.map(v => '"' + v.replaceAll('"', '""') + '"').join(','))
      .join('\r\n')
  );
}
export async function studentsXlsx(rows: StudentFields[]) {
  const Excel = await import('exceljs');
  const wb = new Excel.Workbook();
  const sheet = wb.addWorksheet('Students', {views: [{rightToLeft: true, state: 'frozen', ySplit: 1}]});
  sheet.columns = headers.map(h => ({header: h, key: h, width: h === 'name' ? 28 : h === 'notes' ? 45 : 20}));
  for (const r of rows) sheet.addRow(Object.fromEntries(headers.map(k => [k, safeCell(r[k as keyof StudentFields])])));
  sheet.getRow(1).font = {bold: true, color: {argb: 'FFFFFFFF'}};
  sheet.getRow(1).fill = {type: 'pattern', pattern: 'solid', fgColor: {argb: 'FF6850D8'}};
  sheet.autoFilter = 'A1:D1';
  return new Uint8Array(await wb.xlsx.writeBuffer());
}
export function downloadFile(data: BlobPart, name: string, type: string) {
  const url = URL.createObjectURL(new Blob([data], {type}));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
