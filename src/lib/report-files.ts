import type {ReportCell, ReportDocument} from '@/domain/reports';
// Includes bidi/control prefixes: a spreadsheet must never interpret user text as a formula.
export function reportSafeCell(value: ReportCell): string | number {
  return value === null
    ? ''
    : typeof value === 'number'
      ? value
      : /^[\s\u0000-\u001f\u200b-\u200f\u202a-\u202e\u2060-\u2069]*[=+@-]/u.test(value)
        ? `'${value}`
        : value;
}
export function reportCsv(doc: ReportDocument) {
  const rows: ReportCell[][] = [
    [doc.title],
    [doc.header],
    ...doc.metadata,
    ['المعلم', doc.teacher],
    ['تاريخ الطباعة', doc.generatedAt],
    ...doc.tables.flatMap(t => [[t.title], t.columns, ...t.rows, []]),
    ['الإحصائية', 'القيمة'],
    ...doc.metrics.map(m => [m.label, m.value, m.suffix ?? '']),
    ...doc.notes.map(n => [n]),
    [doc.footer],
    ['التوقيع', doc.signature],
  ];
  return (
    '\uFEFF' +
    rows.map(row => row.map(v => '"' + String(reportSafeCell(v)).replaceAll('"', '""') + '"').join(',')).join('\r\n')
  );
}
export async function reportXlsx(doc: ReportDocument) {
  const Excel = await import('exceljs');
  const wb = new Excel.Workbook();
  wb.creator = 'TeacherPro';
  for (const [index, table] of doc.tables.entries()) {
    const sheet = wb.addWorksheet(`تقرير ${index + 1}`, {
      views: [{rightToLeft: true, state: 'frozen', ySplit: doc.metadata.length + 6}],
      pageSetup: {paperSize: 9, orientation: doc.orientation, fitToPage: true, fitToWidth: 1, fitToHeight: 0},
    });
    const add = (row: ReportCell[]) => sheet.addRow(row.map(reportSafeCell));
    add([doc.title]);
    add([doc.header]);
    for (const row of doc.metadata) add(row);
    add(['المعلم', doc.teacher]);
    add(['تاريخ الطباعة', doc.generatedAt]);
    add([table.title]);
    const head = add(table.columns);
    head.font = {bold: true, color: {argb: 'FFFFFFFF'}};
    head.fill = {type: 'pattern', pattern: 'solid', fgColor: {argb: 'FF6553D5'}};
    for (const row of table.rows) add(row);
    for (const metric of doc.metrics) add([metric.label, metric.value, metric.suffix ?? '']);
    for (const note of doc.notes) add([note]);
    add([doc.footer]);
    add(['التوقيع', doc.signature]);
    sheet.columns.forEach((col, i) => {
      col.width = i < 4 ? 26 : 20;
    });
    sheet.eachRow(row => {
      row.alignment = {vertical: 'top', horizontal: 'right', wrapText: true};
    });
    sheet.pageSetup.printTitlesRow = `${head.number}:${head.number}`;
  }
  return new Uint8Array(await wb.xlsx.writeBuffer());
}
