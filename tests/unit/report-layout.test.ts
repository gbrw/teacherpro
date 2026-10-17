import {describe, it, expect} from 'vitest';
import {createDemoReports} from '@/demo/report-fixtures';
import {buildReport, type ReportOptions} from '@/domain/reports';
import {
  defaultReportLayout,
  sectionShown,
  officialSheetPreset,
  applyCellEdits,
  cellKey,
  parseCellText,
  orderColumns,
  reportLayoutSchema,
  reportTemplateSchema,
  type ReportLayout,
} from '@/domain/report-layout';
import {reportCsv, reportXlsx} from '@/lib/report-files';
const stamp = '2026-10-09T12:00:00.000Z';
function setup() {
  const s = createDemoReports(),
    a = s.grades.roster.academic;
  const o: ReportOptions = {
    kind: 'grades',
    yearId: a.years[0].id,
    classId: a.classes[0].id,
    sectionId: null,
    bookId: s.grades.books[0].id,
    studentId: null,
    from: a.years[0].startsOn,
    to: a.years[0].endsOn,
    includeInactive: false,
    header: 'ترويسة',
    footer: 'تذييل',
    teacher: 'معلم',
    signature: 'مدير',
    orientation: 'landscape',
  };
  return {s, o};
}
const layout = (patch: Partial<ReportLayout>): ReportLayout => ({...defaultReportLayout, ...patch});

describe('saved report layouts', () => {
  it('never prints the details block, teacher line, print time or statistics, even from an older template', () => {
    const {s, o} = setup();
    const old = buildReport(s, {...o, layout: layout({hiddenSections: [], rowNumbers: true})}, stamp);
    for (const section of ['metadata', 'teacherLine', 'generatedAt', 'metrics'] as const)
      expect(sectionShown(old, section)).toBe(false);
    expect(sectionShown(old, 'title')).toBe(false);
    expect(sectionShown(old, 'footer')).toBe(true);
    expect(buildReport(s, {...o, layout: layout({title: 'كشف خاص'})}, stamp).style?.hidden).not.toContain('title');
  });
  it('the default layout leaves the report unchanged', () => {
    const {s, o} = setup();
    expect(buildReport(s, {...o, layout: defaultReportLayout}, stamp)).toEqual(buildReport(s, o, stamp));
  });
  it('hides, reorders and sizes columns while keeping each row aligned with its heading', () => {
    const {s, o} = setup();
    const plain = buildReport(s, o, stamp).tables[0];
    const d = buildReport(
      s,
      {
        ...o,
        layout: layout({
          columns: [
            {name: 'الشعبة', hidden: false, width: 30, label: ''},
            {name: 'اسم الطالب', hidden: false, width: 0, label: ''},
            {name: 'النتيجة', hidden: true, width: 0, label: ''},
          ],
        }),
      },
      stamp
    ).tables[0];
    expect(d.columns.slice(0, 2)).toEqual(['الشعبة', 'اسم الطالب']);
    expect(d.columns).not.toContain('النتيجة');
    expect(d.widths?.slice(0, 2)).toEqual([30, 0]);
    expect(d.rows[0][0]).toBe(plain.rows[0][1]);
    expect(d.rows[0][1]).toBe(plain.rows[0][0]);
    expect(d.rows[0]).toHaveLength(plain.rows[0].length - 1);
  });
  it('keeps columns the template does not know in their place', () => {
    const l = layout({
      columns: [
        {name: 'C', hidden: false, width: 0, label: ''},
        {name: 'A', hidden: false, width: 0, label: ''},
      ],
    });
    expect(orderColumns(['A', 'X', 'C', 'Y'], l)).toEqual([2, 1, 0, 3]);
  });
  it('hides tables, metadata lines, metrics and sections in the page and in exports', async () => {
    const {s, o} = setup();
    const d = buildReport(
      s,
      {
        ...o,
        layout: layout({
          title: 'كشف مخصص',
          fontSize: 12,
          hiddenTables: ['مقارنة أعمدة الدرجات والفصول'],
          hiddenMetadata: ['المساحة'],
          hiddenMetrics: ['نسبة الرسوب'],
          hiddenSections: ['notes', 'footer', 'generatedAt'],
        }),
      },
      stamp
    );
    expect(d.title).toBe('كشف مخصص');
    expect(d.tables.map(t => t.title)).not.toContain('مقارنة أعمدة الدرجات والفصول');
    expect(d.metadata.map(m => m[0])).not.toContain('المساحة');
    expect(d.metrics.map(m => m.label)).not.toContain('نسبة الرسوب');
    const csv = reportCsv(d);
    expect(csv).toContain('كشف مخصص');
    expect(csv).not.toContain('تذييل');
    expect(csv).not.toContain('تاريخ الطباعة');
    expect(csv).toContain('ترويسة');
    const Excel = await import('exceljs'),
      wb = new Excel.Workbook();
    await wb.xlsx.load(Buffer.from(await reportXlsx(d)) as never);
    expect(wb.worksheets).toHaveLength(d.tables.length);
    // The title is the template size plus 4, merged across the table.
    expect(wb.worksheets[0].getCell('A1').font?.size).toBe(16);
  });
  it('uses template widths as spreadsheet column widths', async () => {
    const {s, o} = setup();
    const d = buildReport(
      s,
      {...o, layout: layout({columns: [{name: 'اسم الطالب', hidden: false, width: 12, label: ''}]})},
      stamp
    );
    const Excel = await import('exceljs'),
      wb = new Excel.Workbook();
    await wb.xlsx.load(Buffer.from(await reportXlsx(d)) as never);
    expect(wb.worksheets[0].getColumn(1).width).toBe(12);
    // Other columns fit their content.
    expect(wb.worksheets[0].getColumn(2).width).toBeGreaterThanOrEqual(10);
    expect(wb.worksheets[0].getColumn(2).width).toBeLessThanOrEqual(40);
  });
  it('rejects oversized or unknown template content', () => {
    expect(reportLayoutSchema.safeParse({...defaultReportLayout, fontSize: 40}).success).toBe(false);
    expect(reportLayoutSchema.safeParse({...defaultReportLayout, extra: 1}).success).toBe(false);
    expect(
      reportLayoutSchema.safeParse({
        ...defaultReportLayout,
        columns: Array.from({length: 61}, (_, i) => ({name: `c${i}`, hidden: false, width: 0, label: ''})),
      }).success
    ).toBe(false);
    expect(
      reportTemplateSchema.safeParse({
        header: '',
        footer: '',
        teacher: '',
        signature: '',
        orientation: 'portrait',
        includeInactive: false,
        absenceLimit: null,
        layout: defaultReportLayout,
      }).success
    ).toBe(true);
  });
});
describe('official sheet layout', () => {
  it('adds a row-number column and blank columns that can be ordered and sized like the others', () => {
    const {s, o} = setup();
    const d = buildReport(
      s,
      {
        ...o,
        layout: layout({
          rowNumbers: true,
          extraColumns: ['الملاحظات'],
          columns: [{name: 'الملاحظات', hidden: false, width: 30, label: ''}],
        }),
      },
      stamp
    ).tables[0];
    expect(d.columns[0]).toBe('ت');
    expect(d.rows.map(r => r[0])).toEqual(d.rows.map((_, i) => i + 1));
    expect(d.columns).toContain('الملاحظات');
    expect(d.rows[0][d.columns.indexOf('الملاحظات')]).toBe('');
    expect(d.widths?.[d.columns.indexOf('الملاحظات')]).toBe(30);
  });
  it('computes the pass rate of each grade column against the pass mark, only when asked', () => {
    const {s, o} = setup();
    expect(buildReport(s, o, stamp).tables[0].passRates).toBeUndefined();
    const doc = buildReport(s, {...o, layout: layout({passRateRow: true})}, stamp);
    const t = doc.tables[0];
    expect(t.passRates).toBeDefined();
    t.columns.forEach((c, i) => {
      const max = doc.gradeMax?.[c];
      if (!max) return expect(t.passRates![i]).toBeNull();
      const values = t.rows.map(r => r[i]).filter((v): v is number => typeof v === 'number');
      if (!values.length) return;
      const expected = (values.filter(v => (v / max) * 100 >= 50).length / values.length) * 100;
      expect(t.passRates![i]).toBeCloseTo(expected);
    });
  });
  it('fills header and footer zones with the report values and exports them with the pass-rate row', async () => {
    const {s, o} = setup();
    const d = buildReport(s, {...o, layout: layout({...officialSheetPreset, rowHeight: 30})}, stamp);
    expect(d.style?.headerZones?.[0]).toContain(s.grades.roster.academic.workspace.schoolName);
    expect(d.style?.headerZones?.[1]).toContain(s.grades.roster.academic.years[0].name);
    expect(d.style?.footerZones?.[0]).toBe('معلم\nمدرس المادة');
    expect(d.style?.footerZones?.[2]).toBe('مدير\nمدير المدرسة');
    const csv = reportCsv(d);
    expect(csv).toContain('جمهورية العراق');
    expect(csv).toContain('نسبة النجاح');
    expect(csv).toContain('مدرس المادة');
    const Excel = await import('exceljs'),
      wb = new Excel.Workbook();
    await wb.xlsx.load(Buffer.from(await reportXlsx(d)) as never);
    const sheet = wb.worksheets[0];
    expect(sheet.getCell('A1').value).toBe('جمهورية العراق');
    const values: string[] = [];
    sheet.eachRow(r => r.eachCell(c => values.push(String(c.value))));
    expect(values).toContain('نسبة النجاح');
    expect(values).toContain('مدير المدرسة');
    const firstStudent = values.indexOf('1');
    expect(firstStudent).toBeGreaterThan(-1);
  });
  it('accepts templates saved before these options existed', () => {
    const old = {...defaultReportLayout} as Record<string, unknown>;
    for (const k of ['rowHeight', 'headerRight', 'logo', 'rowNumbers', 'passRateRow', 'extraColumns']) delete old[k];
    const parsed = reportLayoutSchema.safeParse(old);
    expect(parsed.success).toBe(true);
    expect(parsed.data).toEqual(defaultReportLayout);
    expect(reportLayoutSchema.safeParse({...defaultReportLayout, logo: 'javascript:alert(1)'}).success).toBe(false);
  });
});
describe('report sheet editing', () => {
  it('parses typed numbers in either digit system and applies cell edits by original column', () => {
    expect(parseCellText(' ٨٥ ')).toBe(85);
    expect(parseCellText('72.5')).toBe(72.5);
    expect(parseCellText('غائب')).toBe('غائب');
    const {s, o} = setup();
    const d = buildReport(
      s,
      {...o, layout: layout({columns: [{name: 'اسم الطالب', hidden: false, width: 0, label: 'الاسم الكامل'}]})},
      stamp
    );
    const t = d.tables[0];
    expect(t.columns).toContain('الاسم الكامل');
    expect(t.sources).toContain('اسم الطالب');
    const edited = applyCellEdits(d, {
      [cellKey(0, 0, 'اسم الطالب')]: 'اسم معدّل',
      [cellKey(0, 1, 'الفصل الأول')]: '٩٩',
    });
    const name = t.columns.indexOf('الاسم الكامل');
    expect(edited.tables[0].rows[0][name]).toBe('اسم معدّل');
    expect(edited.tables[0].rows[1][t.sources!.indexOf('الفصل الأول')]).toBe(99);
    expect(d.tables[0].rows[0][name]).not.toBe('اسم معدّل');
  });
});
