import {describe, it, expect} from 'vitest';
import {createDemoReports} from '@/demo/report-fixtures';
import {buildReport, type ReportOptions} from '@/domain/reports';
import {
  defaultReportLayout,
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
            {name: 'اسم الطالب', hidden: false, width: 30},
            {name: 'رمز الطالب', hidden: false, width: 0},
            {name: 'حالة الالتحاق', hidden: true, width: 0},
          ],
        }),
      },
      stamp
    ).tables[0];
    expect(d.columns.slice(0, 3)).toEqual(['اسم الطالب', 'رمز الطالب', 'الشعبة']);
    expect(d.columns).not.toContain('حالة الالتحاق');
    expect(d.widths?.slice(0, 2)).toEqual([30, 0]);
    expect(d.rows[0][0]).toBe(plain.rows[0][1]);
    expect(d.rows[0][1]).toBe(plain.rows[0][0]);
    expect(d.rows[0]).toHaveLength(plain.rows[0].length - 1);
  });
  it('keeps columns the template does not know in their place', () => {
    const l = layout({
      columns: [
        {name: 'C', hidden: false, width: 0},
        {name: 'A', hidden: false, width: 0},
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
    expect(wb.worksheets[0].getCell('A1').font?.size).toBe(12);
  });
  it('uses template widths as spreadsheet column widths', async () => {
    const {s, o} = setup();
    const d = buildReport(
      s,
      {...o, layout: layout({columns: [{name: 'رمز الطالب', hidden: false, width: 12}]})},
      stamp
    );
    const Excel = await import('exceljs'),
      wb = new Excel.Workbook();
    await wb.xlsx.load(Buffer.from(await reportXlsx(d)) as never);
    expect(wb.worksheets[0].getColumn(1).width).toBe(12);
    expect(wb.worksheets[0].getColumn(2).width).toBe(26);
  });
  it('rejects oversized or unknown template content', () => {
    expect(reportLayoutSchema.safeParse({...defaultReportLayout, fontSize: 40}).success).toBe(false);
    expect(reportLayoutSchema.safeParse({...defaultReportLayout, extra: 1}).success).toBe(false);
    expect(
      reportLayoutSchema.safeParse({
        ...defaultReportLayout,
        columns: Array.from({length: 61}, (_, i) => ({name: `c${i}`, hidden: false, width: 0})),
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
