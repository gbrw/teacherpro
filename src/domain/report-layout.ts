import {z} from 'zod';
import type {ReportCell, ReportDocument, ReportOptions} from './reports';
import {ministryBlock} from './school-authority';

// Presentation choices for one report kind. Names refer to what the report builder produces (column headings,
// metadata labels, metric labels, table titles), so a template keeps working when data changes.
const name = z.string().trim().min(1).max(80);
const zone = z.string().max(400).default('');
export const reportSections = [
  'header',
  'title',
  'tableTitles',
  'metadata',
  'teacherLine',
  'generatedAt',
  'metrics',
  'notes',
  'signatures',
  'footer',
] as const;
export type ReportSection = (typeof reportSections)[number];
// Reports follow the official form only: the details block, teacher line, print time and statistics are never
// printed, whatever an older saved template says. The plain title shows only when the teacher types one.
export const removedSections = [
  'metadata',
  'teacherLine',
  'generatedAt',
  'metrics',
  'notes',
] as const satisfies readonly ReportSection[];
export const sectionShown = (doc: ReportDocument, section: ReportSection) =>
  !(removedSections as readonly string[]).includes(section) && !doc.style?.hidden.includes(section);
export const editableSections = reportSections.filter(s => !(removedSections as readonly string[]).includes(s));
export const logoPositions = ['right', 'center', 'left'] as const;
// The logo is stored inside the template as a small PNG/JPEG data URL (resized in the browser before saving).
const logo = z
  .string()
  .max(60000)
  .regex(/^(data:image\/(png|jpeg);base64,[A-Za-z0-9+/=]+)?$/)
  .default('');
export const reportLayoutSchema = z
  .object({
    title: z.string().trim().max(120),
    fontSize: z.int().min(8).max(16),
    density: z.enum(['compact', 'normal', 'relaxed']),
    hiddenSections: z.array(z.enum(reportSections)).max(reportSections.length),
    hiddenMetadata: z.array(name).max(40),
    hiddenMetrics: z.array(name).max(40),
    hiddenTables: z.array(name).max(20),
    // Ordered. Width is in characters (0 = automatic), the unit spreadsheets use for column widths too.
    // label: a heading the teacher typed over the original one (empty keeps the original).
    columns: z
      .array(
        z
          .object({
            name,
            hidden: z.boolean(),
            width: z.int().min(0).max(60),
            label: z.string().trim().max(80).default(''),
          })
          .strict()
      )
      .max(60),
    // Like a spreadsheet: row height in pixels (0 = automatic).
    rowHeight: z.int().min(0).max(80).default(0),
    // Official-sheet header and footer: three zones each (right, center, left), several lines, with placeholders.
    headerRight: zone,
    headerCenter: zone,
    headerLeft: zone,
    footerRight: zone,
    footerCenter: zone,
    footerLeft: zone,
    logo,
    logoPosition: z.enum(logoPositions).default('left'),
    // A «ت» column numbering the rows, a «نسبة النجاح» row under grade columns, and blank columns to fill by hand.
    rowNumbers: z.boolean().default(false),
    passRateRow: z.boolean().default(false),
    extraColumns: z.array(name).max(6).default([]),
  })
  .strict();
export type ReportLayout = z.infer<typeof reportLayoutSchema>;
export const defaultReportLayout: ReportLayout = {
  title: '',
  fontSize: 9,
  density: 'normal',
  hiddenSections: [],
  hiddenMetadata: [],
  hiddenMetrics: [],
  hiddenTables: [],
  columns: [],
  rowHeight: 0,
  headerRight: '',
  headerCenter: '',
  headerLeft: '',
  footerRight: '',
  footerCenter: '',
  footerLeft: '',
  logo: '',
  logoPosition: 'left',
  rowNumbers: false,
  passRateRow: false,
  extraColumns: [],
};
// A saved template also remembers the texts and options typed for that report kind.
export const reportTemplateSchema = z
  .object({
    header: z.string().trim().max(300),
    footer: z.string().trim().max(300),
    teacher: z.string().trim().max(100),
    signature: z.string().trim().max(100),
    orientation: z.enum(['portrait', 'landscape']),
    includeInactive: z.boolean(),
    absenceLimit: z.number().int().min(1).max(100).nullable(),
    layout: reportLayoutSchema,
  })
  .strict();
export type ReportTemplate = z.infer<typeof reportTemplateSchema>;
export type ReportTemplates = Partial<Record<ReportOptions['kind'], ReportTemplate>>;

// A ready layout shaped like the official Iraqi grade register (سجل درجات المدرسين).
export const officialSheetPreset: Partial<ReportLayout> = {
  headerRight: '{الجهة}\n{المدرسة}\nالصف والشعبة: {الصف} {الشعبة}',
  headerCenter: 'بسم الله الرحمن الرحيم\nسجل درجات المدرسين\nللسنة الدراسية: {السنة}',
  headerLeft: '',
  footerRight: '{المعلم}\nمدرس المادة',
  footerCenter: '',
  footerLeft: '{الموقّع}\nمدير المدرسة',
  logoPosition: 'left',
  rowNumbers: true,
  passRateRow: true,
  extraColumns: ['الملاحظات'],
  hiddenSections: ['title', 'tableTitles', 'metadata', 'teacherLine', 'generatedAt', 'metrics', 'notes', 'signatures'],
};

// Every report opens with the same official heading («الكليشة الرسمية») unless the teacher saved their own layout:
// the ministry block, the report's own title and year, numbered rows and the two signatures in the footer.
const officialTitles: Record<ReportOptions['kind'], string> = {
  grades: 'سجل درجات المدرسين',
  official: 'سجل درجات المدرسين',
  attendance: 'سجل الحضور والغياب',
  monthly: 'التقرير الشهري',
  results: 'نتائج الطلبة',
  passFail: 'نسب النجاح والرسوب',
  year: 'ملخص السنة الدراسية',
  student: 'تقرير الطالب',
};
export function officialLayoutFor(kind: ReportOptions['kind']): ReportLayout {
  const gradeSheet = kind === 'grades' || kind === 'official';
  return {
    ...defaultReportLayout,
    headerRight: officialSheetPreset.headerRight!,
    headerCenter: `بسم الله الرحمن الرحيم\n${officialTitles[kind]}\nللسنة الدراسية: {السنة}`,
    headerLeft: '',
    footerRight: officialSheetPreset.footerRight!,
    footerCenter: '',
    footerLeft: officialSheetPreset.footerLeft!,
    logoPosition: 'left',
    rowNumbers: kind !== 'student',
    passRateRow: gradeSheet,
    extraColumns: gradeSheet ? ['الملاحظات'] : [],
    // The heading and footer replace the plain title, details and signature lines; reports with several tables keep
    // their table titles and summaries.
    hiddenSections: gradeSheet
      ? officialSheetPreset.hiddenSections!
      : (['title', 'metadata', 'teacherLine', 'generatedAt', 'signatures'] as ReportSection[]),
  };
}

// Words a teacher can write inside header and footer zones; they are replaced with the report's own values.
export const placeholders = [
  'الجهة',
  'المدرسة',
  'السنة',
  'الصف',
  'الشعبة',
  'المادة',
  'المعلم',
  'الموقّع',
  'التاريخ',
] as const;
export function fillPlaceholders(text: string, doc: ReportDocument) {
  // Without sections the official line reads «الصف: …» instead of «الصف والشعبة: …».
  if (!doc.metadata.some(([label]) => label === 'الشعبة')) text = text.replaceAll('الصف والشعبة:', 'الصف:');
  const meta = Object.fromEntries(doc.metadata);
  // An Islamic school prints its endowment's header where the ministry block was (also in saved templates).
  if (doc.authority) text = text.replaceAll(ministryBlock, '{الجهة}');
  const values: Record<(typeof placeholders)[number], string> = {
    الجهة: doc.authority ?? ministryBlock,
    المدرسة: meta['المدرسة'] ?? '',
    السنة: meta['السنة الدراسية'] ?? '',
    الصف: meta['الصف'] ?? '',
    الشعبة: meta['الشعبة'] ?? '',
    المادة: meta['المادة'] ?? '',
    المعلم: doc.teacher,
    الموقّع: doc.signature,
    التاريخ: new Date(doc.generatedAt).toLocaleDateString('ar-IQ', {timeZone: 'Asia/Baghdad'}),
  };
  // Templates saved with the grade-register title keep their layout, but other reports show their own title.
  if (!/كشف/.test(doc.title)) text = text.replaceAll('سجل درجات المدرسين', doc.title);
  return (
    text
      .replace(/\{([^{}]+)\}/g, (all, key: string) => values[key as keyof typeof values] ?? all)
      // A label left without a value (such as an empty «المحافظة:») is not printed.
      .split('\n')
      .filter(line => !/^[^:]+:\s*$/.test(line.trim()))
      .join('\n')
  );
}

// Split tables carry a " · 1/2" suffix; templates refer to the base title.
export const baseTableTitle = (title: string) => title.replace(/ · \d+\/\d+$/, '');
const sameLayout = (a: ReportLayout) => JSON.stringify(a) === JSON.stringify(defaultReportLayout);
export const rowNumberColumn = 'ت';

// Positions held by columns the template knows are refilled in the template's order; unknown columns (a new grade
// column, another class's subjects) keep their place.
export function orderColumns(columns: string[], layout: ReportLayout) {
  const rank = new Map(layout.columns.map((c, i) => [c.name, i]));
  const known = columns.map((c, i) => [c, i] as const).filter(([c]) => rank.has(c));
  const sorted = [...known].sort((x, y) => rank.get(x[0])! - rank.get(y[0])!);
  const order = columns.map((_, i) => i);
  known.forEach(([, slot], k) => (order[slot] = sorted[k][1]));
  return order;
}

// Adds the template's own columns (row numbers first, blank columns last) to the student tables, or to the first
// table when no table lists students. The customizer shows them like any other column.
export function addLayoutColumns(doc: ReportDocument, layout: ReportLayout): ReportDocument {
  if (!layout.rowNumbers && !layout.extraColumns.length) return doc;
  const students = doc.tables.some(t => t.columns.includes('اسم الطالب'));
  return {
    ...doc,
    tables: doc.tables.map((t, ti) => {
      if (students ? !t.columns.includes('اسم الطالب') : ti > 0) return t;
      const extra = layout.extraColumns.filter(c => !t.columns.includes(c));
      return {
        ...t,
        columns: [...(layout.rowNumbers ? [rowNumberColumn] : []), ...t.columns, ...extra],
        rows: t.rows.map((r, i) => [...(layout.rowNumbers ? [i + 1] : []), ...r, ...extra.map(() => '')]),
      };
    }),
  };
}

// Cell edits typed on the report sheet, keyed «table|row|original column». They change only this printout or file,
// never the saved grades. Numbers typed in either digit system stay numbers.
export const cellKey = (table: number, row: number, column: string) => `${table}|${row}|${column}`;
export function parseCellText(text: string): ReportCell {
  const t = text.trim();
  const latin = t.replace(/[٠-٩]/g, d => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d))).replace(/[٫,]/g, '.');
  return t === '' ? '' : /^-?\d+(\.\d+)?$/.test(latin) ? Number(latin) : t;
}
export function applyCellEdits(doc: ReportDocument, edits: Record<string, string>): ReportDocument {
  if (!Object.keys(edits).length) return doc;
  return {
    ...doc,
    tables: doc.tables.map((t, ti) => ({
      ...t,
      rows: t.rows.map((r, ri) =>
        r.map((v, ci) => {
          const key = cellKey(ti, ri, t.sources?.[ci] ?? t.columns[ci]);
          return key in edits ? parseCellText(edits[key]) : v;
        })
      ),
    })),
  };
}

// Share of recorded values reaching the pass mark, for columns headed «… / maximum». Other columns get null.
function passRates(columns: string[], rows: ReportCell[][], passing: number, gradeMax: Record<string, number> = {}) {
  return columns.map((c, i) => {
    const max = gradeMax[c] ?? Number(/\/\s*(\d+(?:\.\d+)?)\s*$/.exec(c)?.[1] ?? NaN);
    if (!max) return null;
    const values = rows.map(r => r[i]).filter((v): v is number => typeof v === 'number');
    if (!values.length) return null;
    return (values.filter(v => (v / max) * 100 >= passing).length / values.length) * 100;
  });
}

export function applyReportLayout(doc: ReportDocument, layout: ReportLayout): ReportDocument {
  if (sameLayout(layout)) return doc;
  const settings = new Map(layout.columns.map(c => [c.name, c]));
  const tables = addLayoutColumns(doc, layout)
    .tables.filter(t => !layout.hiddenTables.includes(baseTableTitle(t.title)))
    .map(t => {
      const order = orderColumns(t.columns, layout).filter(i => !settings.get(t.columns[i])?.hidden);
      const columns = order.map(i => t.columns[i]);
      const rows = t.rows.map(r => order.map(i => r[i]));
      const rates =
        layout.passRateRow && rows.length ? passRates(columns, rows, doc.passingScore ?? 50, doc.gradeMax) : null;
      return {
        title: t.title,
        columns: columns.map(c => settings.get(c)?.label || c),
        sources: columns,
        rows,
        widths: order.map(i => settings.get(t.columns[i])?.width || 0),
        ...(rates && rates.some(r => r !== null) ? {passRates: rates} : {}),
        ...(t.breakBefore ? {breakBefore: true} : {}),
      };
    })
    .filter(t => t.columns.length);
  const fill = (text: string) => fillPlaceholders(text, doc);
  return {
    ...doc,
    title: layout.title || doc.title,
    metadata: doc.metadata.filter(([label]) => !layout.hiddenMetadata.includes(label)),
    metrics: doc.metrics.filter(m => !layout.hiddenMetrics.includes(m.label)),
    tables,
    style: {
      fontSize: layout.fontSize,
      density: layout.density,
      hidden: [
        ...new Set<ReportSection>([
          ...layout.hiddenSections,
          ...removedSections,
          ...(layout.title ? [] : (['title'] as const)),
        ]),
      ],
      rowHeight: layout.rowHeight,
      headerZones: [fill(layout.headerRight), fill(layout.headerCenter), fill(layout.headerLeft)],
      footerZones: [fill(layout.footerRight), fill(layout.footerCenter), fill(layout.footerLeft)],
      logo: layout.logo,
      logoPosition: layout.logoPosition,
    },
  };
}
