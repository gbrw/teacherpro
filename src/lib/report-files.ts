import type {ReportCell, ReportDocument} from '@/domain/reports';
import {sectionShown} from '@/domain/report-layout';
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
const shown = sectionShown;
// Header or footer zones as rows of [right, center, left], one row per line, placed at the given columns.
function zoneRows(zones: [string, string, string] | undefined, width: number): ReportCell[][] {
  if (!zones?.some(Boolean)) return [];
  const lines = zones.map(z => (z ? z.split('\n') : []));
  const cols = [0, Math.max(1, Math.floor((width - 1) / 2)), Math.max(2, width - 1)];
  return Array.from({length: Math.max(...lines.map(l => l.length))}, (_, i) => {
    const row: ReportCell[] = Array(cols[2] + 1).fill('');
    lines.forEach((l, z) => (row[cols[z]] = l[i] ?? ''));
    return row;
  });
}
// The «نسبة النجاح» row: rates under grade columns, the label just before the first one.
function passRateRow(t: ReportDocument['tables'][number]): ReportCell[] | null {
  if (!t.passRates) return null;
  const first = t.passRates.findIndex(r => r !== null);
  return t.passRates.map((r, i) =>
    r !== null ? `${Math.round(r * 100) / 100}%` : i === first - 1 ? 'نسبة النجاح' : ''
  );
}
function heading(doc: ReportDocument, width = 3): ReportCell[][] {
  return [
    ...(doc.date ? [['التاريخ', doc.date]] : []),
    ...(shown(doc, 'header') ? zoneRows(doc.style?.headerZones, width) : []),
    ...(shown(doc, 'title') ? [[doc.title]] : []),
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
function footerZones(doc: ReportDocument, width = 3): ReportCell[][] {
  return shown(doc, 'footer') ? zoneRows(doc.style?.footerZones, width) : [];
}
export function reportCsv(doc: ReportDocument) {
  const rows: ReportCell[][] = [
    ...heading(doc),
    ...doc.tables.flatMap(t => [
      ...(shown(doc, 'tableTitles') ? [[t.title]] : []),
      t.columns,
      ...t.rows,
      ...(passRateRow(t) ? [passRateRow(t)!] : []),
      [],
    ]),
    ...closing(doc, true),
    ...footerZones(doc),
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
  const size = doc.style?.fontSize ?? 10;
  const logo = /^data:image\/(png|jpeg);base64,(.+)$/.exec(doc.style?.logo ?? '');
  const logoId = logo ? wb.addImage({base64: logo[2], extension: logo[1] as 'png' | 'jpeg'}) : null;
  const used = new Set<string>();
  for (const [index, table] of doc.tables.entries()) {
    const top = heading(doc, Math.max(3, table.columns.length));
    // The sheet is named after its table (Excel allows 31 characters and no : \ / ? * [ ]).
    let name =
      (table.title || doc.title || `تقرير ${index + 1}`)
        .replace(/[:\\/?*[\]]/g, ' ')
        .trim()
        .slice(0, 28) || 'تقرير';
    for (let n = 2; used.has(name); n++) name = `${name.slice(0, 26)} ${n}`;
    used.add(name);
    const sheet = wb.addWorksheet(name, {
      views: [{rightToLeft: true, state: 'frozen', ySplit: top.length + (shown(doc, 'tableTitles') ? 2 : 1)}],
      pageSetup: {paperSize: 9, orientation: doc.orientation, fitToPage: true, fitToWidth: 1, fitToHeight: 0},
    });
    const add = (row: ReportCell[]) => sheet.addRow(row.map(reportSafeCell));
    const span = Math.max(1, table.columns.length);
    for (const row of top) {
      const r = add(row);
      // The report title spans the table, large and centred; label: value lines have a bold label.
      if (row.length === 1 && row[0] === doc.title) {
        sheet.mergeCells(r.number, 1, r.number, span);
        r.font = {bold: true, size: size + 4};
        r.alignment = {horizontal: 'center', vertical: 'middle'};
        r.height = 26;
      } else if (row.length === 2) r.getCell(1).font = {bold: true, size};
    }
    if (shown(doc, 'tableTitles')) {
      const t = add([table.title]);
      sheet.mergeCells(t.number, 1, t.number, span);
      t.font = {bold: true, size: size + 1};
    }
    const head = add(table.columns);
    head.font = {bold: true, color: {argb: 'FFFFFFFF'}};
    head.fill = {type: 'pattern', pattern: 'solid', fgColor: {argb: 'FF2563EB'}};
    head.height = 24;
    const first = head.number;
    for (const row of table.rows) {
      const r = add(row);
      // Template row height is in pixels; spreadsheets measure rows in points.
      if (doc.style?.rowHeight) r.height = doc.style.rowHeight * 0.75;
    }
    const rates = passRateRow(table);
    if (rates) add(rates).font = {bold: true};
    const last = sheet.lastRow?.number ?? first;
    for (const row of closing(doc, false)) add(row);
    add([]);
    for (const row of footerZones(doc, Math.max(3, table.columns.length))) add(row).font = {bold: true};
    if (logoId !== null && shown(doc, 'header') && doc.style?.logoPosition) {
      const last = Math.max(2, table.columns.length - 1);
      const col = {right: 0, center: Math.floor(last / 2), left: last}[doc.style.logoPosition];
      sheet.addImage(logoId, {tl: {col, row: 0}, ext: {width: 70, height: 70}});
    }
    // A width chosen in the template wins; otherwise each column fits its longest value (within limits).
    for (let i = 0; i < Math.max(span, sheet.columnCount); i++) {
      const longest = Math.max(
        String(table.columns[i] ?? '').length,
        ...table.rows.map(r => String(r[i] ?? '').length)
      );
      sheet.getColumn(i + 1).width = table.widths?.[i] || (i < span ? Math.min(40, Math.max(10, longest + 3)) : 20);
    }
    const border = {style: 'thin' as const, color: {argb: 'FFBFC5D2'}};
    sheet.eachRow(row => {
      const inTable = row.number >= first && row.number <= last;
      row.eachCell({includeEmpty: inTable}, (cell, col) => {
        cell.font = {...cell.font, size: cell.font?.size ?? size};
        if (inTable && col <= span) {
          cell.border = {top: border, bottom: border, left: border, right: border};
          cell.alignment = {
            vertical: 'middle',
            horizontal: row.number === first || typeof cell.value === 'number' ? 'center' : 'right',
            wrapText: true,
          };
        } else if (!cell.alignment?.horizontal) cell.alignment = {vertical: 'top', horizontal: 'right', wrapText: true};
      });
    });
    sheet.pageSetup.printTitlesRow = `${head.number}:${head.number}`;
  }
  return new Uint8Array(await wb.xlsx.writeBuffer());
}
