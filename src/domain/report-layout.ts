import {z} from 'zod';
import type {ReportDocument, ReportOptions} from './reports';

// Presentation choices for one report kind. Names refer to what the report builder produces (column headings,
// metadata labels, metric labels, table titles), so a template keeps working when data changes.
const name = z.string().trim().min(1).max(80);
export const reportSections = [
  'header',
  'metadata',
  'teacherLine',
  'generatedAt',
  'metrics',
  'notes',
  'signatures',
  'footer',
] as const;
export type ReportSection = (typeof reportSections)[number];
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
    columns: z.array(z.object({name, hidden: z.boolean(), width: z.int().min(0).max(60)}).strict()).max(60),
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

// Split tables carry a " · 1/2" suffix; templates refer to the base title.
export const baseTableTitle = (title: string) => title.replace(/ · \d+\/\d+$/, '');
const sameLayout = (a: ReportLayout) => JSON.stringify(a) === JSON.stringify(defaultReportLayout);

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

export function applyReportLayout(doc: ReportDocument, layout: ReportLayout): ReportDocument {
  if (sameLayout(layout)) return doc;
  const settings = new Map(layout.columns.map(c => [c.name, c]));
  const tables = doc.tables
    .filter(t => !layout.hiddenTables.includes(baseTableTitle(t.title)))
    .map(t => {
      const order = orderColumns(t.columns, layout).filter(i => !settings.get(t.columns[i])?.hidden);
      return {
        title: t.title,
        columns: order.map(i => t.columns[i]),
        rows: t.rows.map(r => order.map(i => r[i])),
        widths: order.map(i => settings.get(t.columns[i])?.width || 0),
      };
    })
    .filter(t => t.columns.length);
  return {
    ...doc,
    title: layout.title || doc.title,
    metadata: doc.metadata.filter(([label]) => !layout.hiddenMetadata.includes(label)),
    metrics: doc.metrics.filter(m => !layout.hiddenMetrics.includes(m.label)),
    tables,
    style: {fontSize: layout.fontSize, density: layout.density, hidden: layout.hiddenSections},
  };
}
