import {describe, it, expect} from 'vitest';
import {
  parseCsv,
  previewStudents,
  studentsCsv,
  studentsXlsx,
  readStudentFile,
  safeCell,
  validateXlsxZip,
} from '@/lib/student-files';
describe('student import and export', () => {
  it('handles quoted commas, multiline values, BOM and escaped quotes', () => {
    const rows = parseCsv('\uFEFFcode,name,phone,notes\r\nST-1,"طالب، مثال",,"سطر أول\nسطر ""ثانٍ"""');
    expect(rows[1][3]).toBe('سطر أول\nسطر "ثانٍ"');
    expect(previewStudents(rows, [])[0].errors).toEqual([]);
  });
  it('rejects broken quotes and too many records', () => {
    expect(() => parseCsv('code,name\nST-1,"never closed')).toThrow('INVALID_FILE');
    expect(() => parseCsv('code,name\n' + Array.from({length: 201}, (_, i) => `S${i},Student`).join('\n'))).toThrow(
      'ROW_LIMIT'
    );
  });
  it('reports schema errors and batch/existing duplicates independently', () => {
    const p = previewStudents(parseCsv('code,name\nST-1,Student\nst-1,Student\nST-2,x'), ['ST-1']);
    expect(p[0].duplicate).toBe(true);
    expect(p[0].errors).toContain('BATCH_DUPLICATE');
    expect(p[2].errors).toContain('name');
  });
  it('numbers students automatically when the code column or a code is missing', () => {
    const names = previewStudents(parseCsv('name\nأحمد\nعلي'), ['ST-007']);
    expect(names.map(p => p.row?.code)).toEqual(['ST-008', 'ST-009']);
    expect(names.every(p => !p.errors.length)).toBe(true);
    const mixed = previewStudents(parseCsv('code,name\n,أحمد\n12,علي\n,زيد'), []);
    expect(mixed.map(p => p.row?.code)).toEqual(['13', '12', '14']);
  });
  it('reads known headings (Arabic or English) and ignores other columns', () => {
    expect(previewStudents(parseCsv('unknown,name\nX,Student'), [])[0].row?.name).toBe('Student');
    expect(previewStudents(parseCsv('code,name\nX,Student,extra'), [])[0].errors).toEqual([]);
    expect(previewStudents(parseCsv('رمز الطالب,اسم الطالب\nST-1,طالب تجريبي'), [])[0].row?.code).toBe('ST-1');
    expect(previewStudents(parseCsv('ت,الاسم\n1,أحمد علي\n2,زيد كريم'), []).map(p => p.row?.name)).toEqual([
      'أحمد علي',
      'زيد كريم',
    ]);
  });
  it('takes any list of names: no headings, with or without a sequence column', () => {
    const plain = previewStudents(parseCsv('أحمد علي\nزيد كريم\nسارة محمد'), []);
    expect(plain.map(p => p.row?.name)).toEqual(['أحمد علي', 'زيد كريم', 'سارة محمد']);
    expect(plain.every(p => !p.errors.length)).toBe(true);
    const numbered = previewStudents(parseCsv('1,أحمد علي\n2,زيد كريم\n٣,سارة محمد\n4,'), []);
    expect(numbered.map(p => p.row?.name)).toEqual(['أحمد علي', 'زيد كريم', 'سارة محمد']);
    const headed = previewStudents(parseCsv('أسماء الطلاب\nأحمد علي'), []);
    expect(headed.map(p => p.row?.name)).toEqual(['أحمد علي']);
    expect(() => previewStudents(parseCsv('1\n2'), [])).toThrow('INVALID_FILE');
  });
  it('protects CSV formula injection and restores literal text on import', () => {
    expect(safeCell(' \t=WEBSERVICE("x")')).toMatch(/^'/);
    const original = {code: 'ST-1', name: '=HYPERLINK("x")', phone: '+964770123', notes: '@SUM(A1)'};
    const csv = studentsCsv([original]);
    expect(csv).toContain("'@SUM");
    expect(previewStudents(parseCsv(csv), [])[0].row).toEqual(original);
  });
  it('writes and reads actual XLSX with Arabic text as safe strings', async () => {
    const original = {code: 'ST-1', name: 'طالب تجريبي', phone: '+964770123', notes: '=1+1'};
    const bytes = await studentsXlsx([original]);
    validateXlsxZip(bytes);
    const file = new File([bytes.buffer as ArrayBuffer], 'students.xlsx');
    const matrix = await readStudentFile(file);
    expect(previewStudents(matrix, [])[0].row).toEqual(original);
  });
  it('reads an XLSX formula only as its saved text, and rejects unsupported file types', async () => {
    const Excel = await import('exceljs');
    const wb = new Excel.Workbook();
    const sheet = wb.addWorksheet('Students');
    sheet.addRow(['code', 'name']);
    sheet.addRow(['ST-1', {formula: 'A1&"x"', result: 'طالب محسوب'}]);
    const bytes = await wb.xlsx.writeBuffer();
    const matrix = await readStudentFile(new File([new Uint8Array(bytes).buffer], 'formula.xlsx'));
    expect(matrix[1]).toEqual(['ST-1', 'طالب محسوب']);
    await expect(readStudentFile(new File(['code,name'], 'old.xls'))).rejects.toThrow('INVALID_FILE');
  });
  it('the template is an Arabic Excel file with only the names column', async () => {
    const {studentsTemplateXlsx} = await import('@/lib/student-files');
    const bytes = await studentsTemplateXlsx();
    const matrix = await readStudentFile(new File([bytes.buffer as ArrayBuffer], 'template.xlsx'));
    expect(matrix[0]).toEqual(['اسم الطالب']);
  });
  it('rejects oversized files and invalid ZIP containers', async () => {
    await expect(readStudentFile(new File([new Uint8Array(1048577)], 'big.csv'))).rejects.toThrow('FILE_LIMIT');
    expect(() => validateXlsxZip(new Uint8Array(20))).toThrow('INVALID_FILE');
  });
});
