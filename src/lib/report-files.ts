import type {ReportCell, ReportDocument} from '@/domain/reports';
import type {ReportSection} from '@/domain/report-layout';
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
// Sections a saved template hides are left out of every export, not only the printed page.
const shown = (doc: ReportDocument, section: ReportSection) => !doc.style?.hidden.includes(section);
function heading(doc: ReportDocument): ReportCell[][] {
  return [
    [doc.title],
    ...(shown(doc, 'header') ? [[doc.header]] : []),
    ...(shown(doc, 'metadata') ? doc.metadata : []),
    ...(shown(doc, 'teacherLine') ? [['المعلم', doc.teacher]] : []),
    ...(shown(doc, 'generatedAt') ? [['تاريخ الطباعة', doc.generatedAt]] : []),
  ];
}
function closing(doc: ReportDocument, withMetricHead: boolean): ReportCell[][] {
  return [
    ...(shown(doc, 'metrics')
      ? [
          ...(withMetricHead ? [['الإحصائية', 'القيمة']] : []),
          ...doc.metrics.map(m => [m.label, m.value, m.suffix ?? '']),
        ]
      : []),
    ...(shown(doc, 'notes') ? doc.notes.map(n => [n]) : []),
    ...(shown(doc, 'footer') ? [[doc.footer]] : []),
    ...(shown(doc, 'signatures') ? [['التوقيع', doc.signature]] : []),
  ];
}
export function reportCsv(doc: ReportDocument) {
  const rows: ReportCell[][] = [
    ...heading(doc),
    ...doc.tables.flatMap(t => [[t.title], t.columns, ...t.rows, []]),
    ...closing(doc, true),
  ];
  return (
    '\uFEFF' +
    rows.map(row => row.map(v => '"' + String(reportSafeCell(v)).replaceAll('"', '""') + '"').join(',')).join('\r\n')
  );
}
export async function reportXlsx(doc: ReportDocument) {
  const Excel = await import('exceljs');
  const wb = new Excel.Workbook();
  wb.creator = 'Masar';
  const top = heading(doc);
  const size = doc.style?.fontSize ?? 10;
  for (const [index, table] of doc.tables.entries()) {
    const sheet = wb.addWorksheet(`تقرير ${index + 1}`, {
      views: [{rightToLeft: true, state: 'frozen', ySplit: top.length + 2}],
      pageSetup: {paperSize: 9, orientation: doc.orientation, fitToPage: true, fitToWidth: 1, fitToHeight: 0},
    });
    const add = (row: ReportCell[]) => sheet.addRow(row.map(reportSafeCell));
    for (const row of top) add(row);
    add([table.title]);
    const head = add(table.columns);
    head.font = {bold: true, color: {argb: 'FFFFFFFF'}};
    head.fill = {type: 'pattern', pattern: 'solid', fgColor: {argb: 'FF2563EB'}};
    for (const row of table.rows) add(row);
    for (const row of closing(doc, false)) add(row);
    sheet.columns.forEach((col, i) => {
      // A width chosen in the template wins; otherwise the earlier defaults.
      col.width = table.widths?.[i] || (i < 4 ? 26 : 20);
    });
    sheet.eachRow(row => {
      row.alignment = {vertical: 'top', horizontal: 'right', wrapText: true};
      row.eachCell(cell => {
        cell.font = {...cell.font, size};
      });
    });
    sheet.pageSetup.printTitlesRow = `${head.number}:${head.number}`;
  }
  return new Uint8Array(await wb.xlsx.writeBuffer());
}
