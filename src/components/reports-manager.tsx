'use client';
import {ClassOptions} from './class-options';
import {convertDigits, useDigits} from './digits-provider';
import {requireReportFeatures, type Entitlements} from '@/domain/billing';
import {
  useEffect,
  useState,
  useSyncExternalStore,
  type ComponentProps,
  type CSSProperties,
  type ReactNode,
} from 'react';
import {
  Award,
  CalendarCheck,
  CalendarRange,
  ClipboardList,
  Download,
  FileDown,
  Printer,
  UserRound,
  type LucideIcon,
} from 'lucide-react';
import {ReportFit} from './report-fit';
import {
  buildReport,
  displayReportCell,
  reportKinds,
  reportNames,
  type ReportDocument,
  type ReportOptions,
  type ReportSnapshot,
} from '@/domain/reports';
import {classSections} from '@/domain/academic';
import {
  addLayoutColumns,
  applyCellEdits,
  applyReportLayout,
  cellKey,
  orderColumns,
  sectionShown,
  officialLayoutFor,
  reportTemplateSchema,
  type ReportLayout,
  type ReportSection,
  type ReportTemplate,
  type ReportTemplates,
} from '@/domain/report-layout';
import {ReportCustomizer} from './report-customizer';
import {useApple} from '@/lib/device';
import {reportCsv, reportXlsx} from '@/lib/report-files';
import {downloadFile} from '@/lib/student-files';
import {formatPrintDate, pageFooterText, printDateText, usePrintDate} from '@/lib/print-date';
import {PrintDateField} from './print-date-field';
import {ar} from '@/i18n/ar';
import {DateInput} from './date-input';
import {todayBaghdad} from '@/lib/digits';

const field = 'control';
const demoTemplatesKey = 'masar-report-templates';
const padding = {compact: '2px', normal: '4px', relaxed: '7px'};
// Three zones like an official sheet: right, center and left (the first child sits on the right in RTL), with the
// logo in one of them. Nothing is drawn when every zone is empty.
function Zones({
  zones,
  logo,
  position,
  className,
  label,
  date,
}: {
  // The date line, at the top of the left part of the header.
  date?: ReactNode;
  zones?: [string, string, string];
  logo?: string;
  position?: 'right' | 'center' | 'left';
  className: string;
  label: string;
}) {
  if (!zones?.some(Boolean) && !logo && !date) return null;
  const sides = ['right', 'center', 'left'] as const;
  return (
    <div className={`grid grid-cols-3 items-start gap-4 text-sm leading-6 ${className}`} aria-label={label}>
      {sides.map((side, i) => (
        <div
          key={side}
          className={`whitespace-pre-line font-semibold ${side === 'center' ? 'text-center' : side === 'left' ? 'text-left' : 'text-right'}`}
        >
          {logo && position === side && (
            <div>
              {/* A data URL chosen by the teacher; next/image adds nothing here. */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={logo} alt="" className="mb-1 inline-block max-h-20 max-w-28 object-contain" />
            </div>
          )}
          {side === 'left' && date}
          {zones?.[i]}
        </div>
      ))}
    </div>
  );
}
type SheetEditing = {
  onCell: (key: string, text: string) => void;
  onHeader: (source: string, text: string) => void;
  edited: Set<string>;
};
// Enter moves to the cell below, like a spreadsheet.
function nextCellDown(td: HTMLTableCellElement) {
  const row = td.parentElement as HTMLTableRowElement | null;
  const index = td.cellIndex;
  const below = row?.nextElementSibling as HTMLTableRowElement | null;
  (below?.cells[index] as HTMLElement | undefined)?.focus();
}
const noHost = () => () => {};
export function ReportView({doc, editing}: {doc: ReportDocument; editing?: SheetEditing}) {
  const digits = useDigits();
  const printDate = usePrintDate();
  const dateLine = (
    <p className="report-date mb-1 text-left text-sm font-semibold">
      {ar.printDate}: <bdi dir="ltr">{convertDigits(formatPrintDate(printDate), digits)}</bdi>
    </p>
  );
  const host = useSyncExternalStore(
    noHost,
    () => window.location.host,
    () => ''
  );
  const show = (section: ReportSection) => sectionShown(doc, section);
  const style = doc.style
    ? ({'--report-pad': padding[doc.style.density], '--report-font': `${doc.style.fontSize}pt`} as CSSProperties)
    : undefined;
  return (
    <section
      id="report-print"
      className={'panel report-paper p-5 sm:p-8' + (doc.style ? ' report-styled' : '')}
      style={style}
      aria-label={ar.reportPreview}
    >
      <style>{`@media print {@page {size:A4 ${doc.orientation};margin:0;} body:not(.print-only){padding:12mm!important;box-decoration-break:clone;-webkit-box-decoration-break:clone;} .workspace-shell,main{min-height:0!important;height:auto!important;} .workspace-shell{padding:0!important;} .workspace-shell>aside,.workspace-shell>header,.workspace-shell>nav,.demo-banner,.report-controls,.report-charts{display:none!important;} main{padding:0!important;max-width:none!important;} body{background:white!important;color:black!important;} .report-paper{border:0;border-radius:0;padding:0!important;background:white!important;color:black!important;} .report-table-wrap{overflow:visible!important;} .report-paper table{width:100%;table-layout:fixed;font-size:var(--report-font,8pt)!important;} .report-paper th,.report-paper td{padding:var(--report-pad,3px)!important;overflow-wrap:anywhere;border:1px solid #bbb;} .report-paper thead{display:table-header-group;} .report-paper tr{break-inside:avoid;} .report-paper h2,.report-paper h3{break-after:avoid;} .report-paper .report-table{break-inside:auto;} .report-paper .report-metadata{font-size:9pt;margin:10px 0!important;gap:6px!important;} .report-paper .report-table{margin:12px 0!important;} .report-paper h2{font-size:18pt;} .report-paper h3{margin-bottom:6px!important;} .report-paper .report-metrics{margin:10px 0!important;gap:8px 16px!important;font-size:9pt;} .report-paper .report-notes{font-size:8pt;line-height:1.6;} .report-paper .report-signatures{margin-top:12px!important;padding-top:8px!important;} .report-paper .report-signatures{break-inside:avoid;} .report-paper .text-muted-foreground{color:#333!important;} .report-paper .excel-chrome{display:none!important;} .report-paper .cell-edited{background:none!important;} }`}</style>
      {printDate && !show('header') && dateLine}
      {show('header') && (
        <Zones
          date={printDate ? dateLine : undefined}
          zones={doc.style?.headerZones}
          logo={doc.style?.logo}
          position={doc.style?.logoPosition}
          className="report-head mb-4 border-b border-border pb-4"
          label={ar.reportHeaderZones}
        />
      )}
      {show('title') && <h2 className="text-center text-2xl font-bold">{doc.title}</h2>}
      <dl className="report-metadata my-6 grid gap-3 text-sm sm:grid-cols-2">
        {(show('metadata') ? doc.metadata : []).map(([label, value]) => (
          <div key={label} className="flex gap-2">
            <dt className="font-bold">{label}:</dt>
            <dd>
              <bdi dir={/^[0-9]/.test(value) ? 'ltr' : 'auto'}>{value}</bdi>
            </dd>
          </div>
        ))}
        {show('teacherLine') && (
          <div className="flex gap-2">
            <dt className="font-bold">{ar.reportTeacher}:</dt>
            <dd>{doc.teacher || '—'}</dd>
          </div>
        )}
        {show('generatedAt') && (
          <div className="flex gap-2">
            <dt className="font-bold">{ar.reportGenerated}:</dt>
            <dd>
              <bdi>{new Date(doc.generatedAt).toLocaleString('ar-IQ', {timeZone: 'Asia/Baghdad'})}</bdi>
            </dd>
          </div>
        )}
      </dl>
      {show('metrics') && doc.metrics.length > 0 && (
        <dl className="report-metrics my-5 flex flex-wrap gap-x-6 gap-y-3 text-sm">
          {doc.metrics.map(m => (
            <div key={m.label}>
              <dt className="inline">{m.label}: </dt>
              <dd className="inline font-bold">
                {displayReportCell(m.value, digits)}
                {m.value !== null ? m.suffix : ''}
              </dd>
            </div>
          ))}
        </dl>
      )}
      {doc.tables.map((t, i) => (
        <div className="report-table my-7" key={i} style={t.breakBefore ? {breakBefore: 'page'} : undefined}>
          {t.breakBefore && show('header') && (
            <Zones
              date={printDate ? dateLine : undefined}
              zones={doc.style?.headerZones}
              logo={doc.style?.logo}
              position={doc.style?.logoPosition}
              className="report-head mb-6 border-b border-border pb-4"
              label={ar.reportHeaderZones}
            />
          )}
          {show('tableTitles') && <h3 className="mb-3 text-base font-bold">{t.title}</h3>}
          {!t.rows.length ? (
            <p className="py-4 text-sm text-muted-foreground">{ar.reportEmpty}</p>
          ) : (
            <div
              tabIndex={0}
              role="region"
              aria-label={t.title}
              className="report-table-wrap overflow-x-auto rounded-xl border border-border"
            >
              <table
                className="report-grid w-full border-collapse text-right text-xs"
                style={doc.style ? {fontSize: `${doc.style.fontSize}pt`} : undefined}
                aria-label={t.title}
              >
                <thead className="bg-muted">
                  <tr>
                    {t.columns.map((c, j) => (
                      <th
                        key={j}
                        scope="col"
                        className={(t.widths?.[j] ? '' : 'min-w-20 ') + 'border border-border px-3 py-4 font-bold'}
                        style={t.widths?.[j] ? {width: `${t.widths[j]}ch`} : undefined}
                        contentEditable={editing ? 'plaintext-only' : undefined}
                        suppressContentEditableWarning
                        spellCheck={false}
                        onBlur={
                          editing
                            ? e => {
                                const text = (e.currentTarget.textContent ?? '').trim();
                                if (text !== convertDigits(c, digits)) editing.onHeader(t.sources?.[j] ?? c, text);
                              }
                            : undefined
                        }
                        onKeyDown={
                          editing ? e => e.key === 'Enter' && (e.preventDefault(), e.currentTarget.blur()) : undefined
                        }
                      >
                        {convertDigits(c, digits)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {t.rows.map((row, j) => (
                    <tr key={j} style={doc.style?.rowHeight ? {height: doc.style.rowHeight} : undefined}>
                      {row.map((v, k) => {
                        const key = cellKey(i, j, t.sources?.[k] ?? t.columns[k]);
                        const shown = v === '' ? '' : displayReportCell(v, digits);
                        return (
                          <td
                            key={`${k}:${shown}`}
                            className={
                              'border border-border px-3 py-3' + (editing?.edited.has(key) ? ' cell-edited' : '')
                            }
                            contentEditable={editing ? 'plaintext-only' : undefined}
                            suppressContentEditableWarning
                            spellCheck={false}
                            onBlur={
                              editing
                                ? e => {
                                    const text = e.currentTarget.textContent ?? '';
                                    if (text.trim() !== String(shown).trim()) editing.onCell(key, text);
                                  }
                                : undefined
                            }
                            onKeyDown={
                              editing
                                ? e => {
                                    if (e.key !== 'Enter') return;
                                    e.preventDefault();
                                    const td = e.currentTarget;
                                    td.blur();
                                    nextCellDown(td);
                                  }
                                : undefined
                            }
                          >
                            {shown}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
                {t.passRates && (
                  <tfoot className="bg-muted font-bold">
                    <tr>
                      {t.passRates.map((rate, k) => (
                        <td key={k} className="border border-border px-3 py-2">
                          {rate !== null
                            ? `${displayReportCell(rate, digits)}%`
                            : k === t.passRates!.findIndex(r => r !== null) - 1
                              ? ar.reportPassRate
                              : ''}
                        </td>
                      ))}
                    </tr>
                  </tfoot>
                )}
              </table>
            </div>
          )}
        </div>
      ))}
      {show('notes') && (
        <div className="report-notes space-y-2 text-xs leading-6 text-muted-foreground">
          {doc.notes.map(n => (
            <p key={n}>{n}</p>
          ))}
        </div>
      )}
      {/* Signatures and footer stay together at the bottom of the (last) page; see fitFooterToPage. */}
      <div className="report-end flow-root">
        {show('signatures') && (
          <div className="report-signatures mt-8 grid grid-cols-2 gap-8 border-t border-border pt-5 text-sm">
            <p>
              {ar.reportTeacher}: {doc.teacher || '________________'}
            </p>
            <p>
              {ar.reportSignature}: {doc.signature || '________________'}
            </p>
          </div>
        )}
        {show('footer') && (
          <Zones
            zones={doc.style?.footerZones}
            className="report-foot mt-8 break-inside-avoid"
            label={ar.reportFooterZones}
          />
        )}
      </div>
      {/* On paper: «منصة مسار» and the platform link, centred at the bottom of every page. */}
      <p className="print-page-footer" aria-hidden="true">
        {ar.printFooter} · <bdi dir="ltr">{host}</bdi>
      </p>
    </section>
  );
}
// Demo pages keep templates in this browser only, so they are read after hydration.
const pickable: {kind: ReportOptions['kind']; icon: LucideIcon}[] = [
  {kind: 'grades', icon: ClipboardList},
  {kind: 'results', icon: Award},
  {kind: 'attendance', icon: CalendarCheck},
  {kind: 'monthly', icon: CalendarRange},
  {kind: 'student', icon: UserRound},
];
const isoDay = (d: Date) => d.toISOString().slice(0, 10);
function readDemoTemplates(): ReportTemplates {
  const stored: ReportTemplates = {};
  try {
    const raw = JSON.parse(localStorage.getItem(demoTemplatesKey) ?? '{}') as Record<string, unknown>;
    for (const k of reportKinds) {
      const parsed = reportTemplateSchema.safeParse(raw[k]);
      if (parsed.success) stored[k] = parsed.data;
    }
  } catch {
    /* Without storage the defaults are used. */
  }
  return stored;
}
const noSubscribe = () => () => {};
export function ReportsManager(props: ComponentProps<typeof ReportsWorkspace>) {
  const hydrated = useSyncExternalStore(
    noSubscribe,
    () => true,
    () => false
  );
  if (!props.demo) return <ReportsWorkspace {...props} />;
  if (!hydrated)
    return (
      <p role="status" className="text-sm">
        {ar.reportPreview}…
      </p>
    );
  return <ReportsWorkspace {...props} initialTemplates={readDemoTemplates()} principal={readDemoPrincipal()} />;
}
// The local demo keeps its settings (and the principal's name) in this browser.
function readDemoPrincipal() {
  try {
    const v = JSON.parse(localStorage.getItem('teacherpro-demo-settings') ?? 'null')?.principalName;
    return typeof v === 'string' ? v : '';
  } catch {
    return '';
  }
}
function ReportsWorkspace({
  initial,
  demo = false,
  teacher = '',
  principal = '',
  generatedAt,
  initialEntitlements,
  initialTemplates,
  openStudent,
}: {
  // A student whose own report opens first (from the student's file).
  openStudent?: string;
  initial: ReportSnapshot;
  demo?: boolean;
  teacher?: string;
  // The principal named in settings signs every report unless a saved template says otherwise.
  principal?: string;
  generatedAt: string;
  initialEntitlements?: Entitlements;
  initialTemplates?: ReportTemplates;
}) {
  const [entitlements] = useState(initialEntitlements);
  const apple = useApple();
  const [state] = useState(initial);
  const a = state.grades.roster.academic,
    ws = a.workspace;
  const start = a.years.find(y => y.isCurrent) ?? a.years[0],
    firstClass = a.classes.find(c => c.yearId === start.id && !c.archived);
  const defaultTeacher = teacher || (demo ? 'مدرّس تجريبي' : '');
  // Texts and options a saved template remembers; without one the current texts stay as typed.
  const templateOptions = (t: ReportTemplate | undefined, fallback?: ReportOptions) =>
    t
      ? {
          header: '',
          footer: '',
          teacher: t.teacher,
          signature: t.signature || principal,
          orientation: t.orientation,
          includeInactive: t.includeInactive,
          absenceLimit: t.absenceLimit,
        }
      : {
          header: '',
          footer: '',
          teacher: fallback?.teacher ?? defaultTeacher,
          signature: fallback?.signature || principal,
          orientation: fallback?.orientation ?? ('landscape' as const),
          includeInactive: fallback?.includeInactive ?? false,
          absenceLimit: fallback?.absenceLimit ?? null,
        };
  const [templates, setTemplates] = useState<ReportTemplates>(initialTemplates ?? {});
  const [layout, setLayout] = useState<ReportLayout>(initialTemplates?.grades?.layout ?? officialLayoutFor('grades'));
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'error'>('idle');
  const opened = openStudent
    ? state.grades.roster.enrollments.find(e => e.studentId === openStudent && e.yearId === start.id)
    : undefined;
  const [options, setOptions] = useState<ReportOptions>({
    ...templateOptions(initialTemplates?.grades),
    kind: opened ? 'student' : 'grades',
    yearId: start.id,
    classId: opened ? opened.classId : (firstClass?.id ?? null),
    sectionId: opened ? opened.sectionId : null,
    bookId: opened
      ? null
      : (state.grades.books.find(b => b.yearId === start.id && b.classId === firstClass?.id)?.id ?? null),
    studentId: opened ? openStudent! : null,
    from: start.startsOn,
    to: start.endsOn,
  });
  const [stamp] = useState(generatedAt),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false),
    [printDoc, setPrintDoc] = useState<ReportDocument | null>(null),
    [printReady, setPrintReady] = useState(false),
    [studentQuery, setStudentQuery] = useState(''),
    [pdfFile, setPdfFile] = useState<File | null>(null);
  // Cells typed over on the sheet; they apply to this printout or file only and reset when the report changes.
  const [edits, setEdits] = useState<Record<string, string>>({});
  const update = (patch: Partial<ReportOptions>) => {
    setOptions(o => ({...o, ...patch}));
    setPrintDoc(null);
    setError('');
    setEdits({});
  };
  const year = a.years.find(y => y.id === options.yearId)!,
    classes = a.classes.filter(c => c.yearId === options.yearId),
    sections = a.sections.filter(s => s.classId === options.classId && s.yearId === options.yearId && !s.archived),
    books = state.grades.books.filter(
      b => b.yearId === options.yearId && (!options.classId || b.classId === options.classId)
    );
  const students = state.grades.roster.students.filter(st =>
    state.grades.roster.enrollments.some(
      e =>
        e.studentId === st.id &&
        e.yearId === options.yearId &&
        (!options.classId || e.classId === options.classId) &&
        (!options.sectionId || e.sectionId === options.sectionId)
    )
  );
  const chosenStudent = state.grades.roster.students.find(st => st.id === options.studentId) ?? null;
  const needle = studentQuery.trim().toLocaleLowerCase();
  const matches = needle
    ? students
        .filter(st => st.name.toLocaleLowerCase().includes(needle) || st.code.toLocaleLowerCase().includes(needle))
        .slice(0, 8)
        .map(st => {
          const e = state.grades.roster.enrollments.find(x => x.studentId === st.id && x.yearId === options.yearId);
          const place = e
            ? [
                a.classes.find(c => c.id === e.classId)?.name,
                classSections(a, e.yearId, e.classId).length > 1
                  ? a.sections.find(x => x.id === e.sectionId)?.name
                  : '',
              ]
                .filter(Boolean)
                .join(' · ')
            : '';
          return {...st, place};
        })
    : [];
  let base: ReportDocument | null = null,
    doc: ReportDocument | null = null;
  try {
    base = buildReport(state, options, stamp);
    doc = printDoc ?? applyReportLayout(base, layout);
  } catch {
    /* Incomplete scope is represented by the prompt below. */
  }
  const current: ReportTemplate = {
    header: options.header,
    footer: options.footer,
    teacher: options.teacher,
    signature: options.signature,
    orientation: options.orientation,
    includeInactive: options.includeInactive,
    absenceLimit: options.absenceLimit ?? null,
    layout,
  };
  const saved = templates[options.kind];
  const saveable = (t: Pick<ReportTemplate, 'layout' | 'orientation' | 'includeInactive' | 'absenceLimit'>) =>
    JSON.stringify([t.layout, t.orientation, t.includeInactive, t.absenceLimit ?? null]);
  const dirty =
    saveable(current) !==
    saveable(
      saved ?? {
        layout: officialLayoutFor(options.kind),
        orientation: 'landscape',
        includeInactive: false,
        absenceLimit: null,
      }
    );
  // Report settings save themselves a moment after the last change; there is no save button.
  const currentKey = JSON.stringify(current);
  useEffect(() => {
    if (!dirty || saveState !== 'idle') return;
    const timer = setTimeout(() => void saveTemplate(false), 1000);
    return () => clearTimeout(timer);
    // saveTemplate reads the latest options and layout from this render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentKey, dirty, saveState]);
  function changeLayout(next: ReportLayout) {
    setLayout(next);
    setPrintDoc(null);
    setSaveState('idle');
  }
  // A heading typed over on the sheet becomes the column's label in the customization (saved with it).
  function renameColumn(source: string, text: string) {
    const label = text === source ? '' : text.slice(0, 80);
    const table = base ? addLayoutColumns(base, layout).tables.find(t => t.columns.includes(source)) : undefined;
    const names = table ? orderColumns(table.columns, layout).map(i => table.columns[i]) : [source];
    const get = (n: string) => layout.columns.find(c => c.name === n) ?? {name: n, hidden: false, width: 0, label: ''};
    const current = names.map(n => (n === source ? {...get(n), label} : get(n)));
    const others = layout.columns.filter(c => !names.includes(c.name));
    changeLayout({...layout, columns: [...current, ...others].slice(0, 60)});
  }
  const editing = {
    onCell: (key: string, text: string) => setEdits(e => ({...e, [key]: text})),
    onHeader: renameColumn,
    edited: new Set(Object.keys(edits)),
  };
  async function saveTemplate(reset: boolean) {
    const kind = options.kind;
    const parsed = reportTemplateSchema.safeParse(current);
    if (!reset && !parsed.success) {
      setSaveState('error');
      return;
    }
    const template = reset ? null : parsed.data!;
    setSaveState('saving');
    try {
      const next = {...templates};
      if (template) next[kind] = template;
      else delete next[kind];
      if (demo) localStorage.setItem(demoTemplatesKey, JSON.stringify(next));
      else if (template || templates[kind]) {
        const r = await fetch('/api/reports/templates', {
          method: 'POST',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify({workspaceId: ws.id, kind, template}),
        });
        if (!r.ok) throw new Error();
      }
      setTemplates(next);
      if (template) setOptions(o => ({...o, ...templateOptions(template)}));
      else setLayout(officialLayoutFor(options.kind));
      setPrintDoc(null);
      setSaveState('idle');
    } catch {
      setSaveState('error');
    }
  }
  async function exportReport(format: 'csv' | 'xlsx' | 'print' | 'pdf') {
    if (!doc) return;
    if (!demo) {
      try {
        if (!entitlements) throw new Error();
        requireReportFeatures(entitlements, format === 'pdf' ? 'print' : format, options.kind);
      } catch {
        setError('هذه الميزة غير متاحة ضمن الباقة الحالية. راجع صفحة الاشتراك.');
        return;
      }
    }
    setBusy(true);
    setError('');
    try {
      let document = applyCellEdits(buildReport(state, {...options, layout}, new Date().toISOString()), edits);
      document = {...document, date: printDateText()};
      const edited = Object.keys(edits).length > 0;
      if (demo) {
        if (format === 'csv') downloadFile(reportCsv(document), 'masar-report.csv', 'text/csv;charset=utf-8');
        if (format === 'xlsx')
          downloadFile(
            (await reportXlsx(document)).buffer as ArrayBuffer,
            'masar-report.xlsx',
            'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
          );
      } else {
        // With typed-over cells the server still builds and authorizes the report; the file is then made here with
        // the edits applied.
        const serverFormat = format === 'pdf' || format === 'xlsx' || edited ? 'print' : format;
        const r = await fetch('/api/reports', {
          method: 'POST',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify({
            workspaceId: ws.id,
            workspaceVersion: ws.version,
            format: serverFormat,
            options: {...options, layout},
          }),
        });
        if (!r.ok) {
          const body = await r.json();
          throw new Error(body.error?.code);
        }
        if (serverFormat === 'print') {
          document = {...(await r.json()).document, date: printDateText()};
          if (format === 'csv')
            downloadFile(reportCsv(applyCellEdits(document, edits)), 'masar-report.csv', 'text/csv;charset=utf-8');
          if (format === 'xlsx')
            downloadFile(
              (await reportXlsx(applyCellEdits(document, edits))).buffer as ArrayBuffer,
              'masar-report.xlsx',
              'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
            );
        } else
          downloadFile(
            await r.blob(),
            `masar-report.${format}`,
            r.headers.get('content-type') ?? 'application/octet-stream'
          );
      }
      if (format === 'pdf') {
        setPrintDoc(document);
        await documentFontsReady();
        await new Promise<void>(r => requestAnimationFrame(() => requestAnimationFrame(() => r())));
        const element = window.document.getElementById('report-print');
        if (!element) throw new Error('PDF_RENDER');
        const {reportToPdf} = await import('@/lib/report-pdf');
        const file = new File(
          [await reportToPdf(element, document.orientation, {pageFooter: pageFooterText()})],
          'masar-report.pdf',
          {
            type: 'application/pdf',
          }
        );
        if (tapStillActive()) await deliverPdf(file);
        else setPdfFile(file);
      }
      if (format === 'print') {
        setPrintDoc(document);
        await documentFontsReady();
        await new Promise<void>(r => requestAnimationFrame(() => requestAnimationFrame(() => r())));
        // Phones only allow printing during the tap itself. If preparing took longer, ask for one more tap.
        await footerForPrint(document.orientation);
        if (tapStillActive()) window.print();
        else setPrintReady(true);
      }
    } catch (e) {
      setError(
        e instanceof Error && e.message === 'VERSION_CONFLICT'
          ? ar.reportStale
          : e instanceof Error && ['SUBSCRIPTION_READ_ONLY', 'FEATURE_NOT_ENABLED'].includes(e.message)
            ? ar.reportReadOnly
            : ar.reportExportError
      );
    } finally {
      setBusy(false);
    }
  }
  function setYear(id: string) {
    const y = a.years.find(y => y.id === id)!,
      c = a.classes.find(c => c.yearId === id && !c.archived),
      b = state.grades.books.find(b => b.yearId === id && b.classId === c?.id);
    update({
      yearId: id,
      classId: c?.id ?? null,
      sectionId: null,
      bookId: b?.id ?? null,
      studentId: null,
      from: y.startsOn,
      to: y.endsOn,
    });
  }
  // Each report opens with what it needs already chosen: a class and its first subject for grade sheets, a class for
  // the results, and the current month (inside the year) for the monthly report.
  function scopeFor(k: ReportOptions['kind']): Partial<ReportOptions> {
    const needsBook = ['grades', 'passFail', 'official'].includes(k);
    const yearBooks = state.grades.books.filter(b => b.yearId === options.yearId);
    let classId = options.classId;
    if ((needsBook || k === 'results' || k === 'student') && !classId)
      classId = (needsBook ? yearBooks[0]?.classId : undefined) ?? classes.find(c => !c.archived)?.id ?? null;
    const bookId = needsBook
      ? ((
          yearBooks.find(b => b.id === options.bookId && b.classId === classId) ??
          yearBooks.find(b => b.classId === classId)
        )?.id ?? null)
      : null;
    const scope: Partial<ReportOptions> = {
      kind: k,
      classId,
      bookId,
      sectionId: classId === options.classId ? options.sectionId : null,
      studentId: k === 'student' ? null : options.studentId,
    };
    if (k === 'monthly') {
      const today = todayBaghdad();
      const day = today < year.startsOn ? year.startsOn : today > year.endsOn ? year.endsOn : today;
      const first = `${day.slice(0, 7)}-01`;
      const last = new Date(Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)), 0)).toISOString().slice(0, 10);
      scope.from = first < year.startsOn ? year.startsOn : first;
      scope.to = last > year.endsOn ? year.endsOn : last;
    } else if (options.kind === 'monthly') {
      scope.from = year.startsOn;
      scope.to = year.endsOn;
    }
    return scope;
  }
  const inYear = (d: string) => (d < year.startsOn ? year.startsOn : d > year.endsOn ? year.endsOn : d);
  // On leaving a date typed by hand: it is brought inside the school year, and «from» never comes after «to»
  // (the other end moves with it), so the report is never refused for its period.
  const settlePeriod = (key: 'from' | 'to', value: string) => {
    if (!value) return update({[key]: key === 'from' ? year.startsOn : year.endsOn});
    const d = inYear(value);
    update(
      key === 'from'
        ? {from: d, to: d > options.to ? d : inYear(options.to)}
        : {to: d, from: d < options.from ? d : inYear(options.from)}
    );
  };
  const monthRange = (m: string) => ({
    from: inYear(`${m}-01`),
    to: inYear(isoDay(new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5, 7)), 0)))),
  });
  const yearMonths: string[] = [];
  for (
    let d = new Date(`${year.startsOn.slice(0, 7)}-01T00:00:00Z`);
    isoDay(d) <= year.endsOn;
    d.setUTCMonth(d.getUTCMonth() + 1)
  )
    yearMonths.push(isoDay(d).slice(0, 7));
  const monthLabel = (m: string) =>
    new Intl.DateTimeFormat('ar-IQ', {month: 'long', year: 'numeric', timeZone: 'UTC'}).format(
      new Date(`${m}-01T00:00:00Z`)
    );
  // Sunday to Saturday; 0 = this week, 1 = last week.
  const weekRange = (back: number) => {
    const today = Date.parse(`${todayBaghdad()}T00:00:00Z`);
    const sunday = today - (new Date(today).getUTCDay() + 7 * back) * 86400000;
    return {from: inYear(isoDay(new Date(sunday))), to: inYear(isoDay(new Date(sunday + 6 * 86400000)))};
  };
  const thisMonth = inYear(todayBaghdad()).slice(0, 7);
  const quickPeriods = [
    {label: ar.reportPeriods.thisWeek, range: weekRange(0)},
    {label: ar.reportPeriods.lastWeek, range: weekRange(1)},
    {label: ar.reportPeriods.thisMonth, range: monthRange(thisMonth)},
    {label: ar.reportPeriods.wholeYear, range: {from: year.startsOn, to: year.endsOn}},
  ].filter(p => p.range.from <= p.range.to);
  function setClass(id: string) {
    update({
      classId: id || null,
      sectionId: null,
      studentId: null,
      bookId: state.grades.books.find(b => b.yearId === options.yearId && (!id || b.classId === id))?.id ?? null,
    });
  }
  return (
    <div className="reports-manager space-y-6">
      <div className="report-controls">
        <h1 className="text-2xl font-bold">{ar.reports}</h1>
        <p className="mt-2 text-sm leading-7 text-muted-foreground">{ar.reportsDescription}</p>
        {demo && <p className="mt-2 text-xs text-muted-foreground">{ar.reportDemoHint}</p>}
      </div>
      <section className="report-controls space-y-3" aria-labelledby="report-kind-title">
        <h2 id="report-kind-title" className="font-bold">
          {ar.reportPick}
        </h2>
        <div
          className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5"
          role="radiogroup"
          aria-label={ar.reportType}
        >
          {pickable
            .filter(p => reportKinds.includes(p.kind))
            .map(({kind: k, icon: Icon}) => {
              const locked =
                !demo &&
                (['student', 'monthly', 'results', 'year', 'official'].includes(k)
                  ? !entitlements?.features.advanced_reports
                  : k === 'passFail'
                    ? !entitlements?.features.advanced_analytics
                    : false);
              const selected = options.kind === k;
              return (
                <button
                  key={k}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  disabled={locked}
                  onClick={() => {
                    // Each report kind opens with its own saved customization.
                    setLayout(templates[k]?.layout ?? officialLayoutFor(k));
                    setSaveState('idle');
                    update({
                      ...templateOptions(templates[k], options),
                      ...scopeFor(k),
                    });
                    setStudentQuery('');
                  }}
                  className={`flex items-start gap-3 rounded-2xl border p-3 text-right transition last:col-span-2 disabled:opacity-50 md:last:col-span-1 ${selected ? 'border-primary bg-primary/10 ring-1 ring-primary' : 'border-border bg-card hover:bg-muted'}`}
                >
                  <span
                    aria-hidden="true"
                    className={`grid size-9 shrink-0 place-items-center rounded-xl ${selected ? 'bg-primary text-primary-foreground' : 'bg-primary/10 text-primary'}`}
                  >
                    <Icon className="size-[18px]" />
                  </span>
                  <span className="min-w-0">
                    <b className="block text-sm">{reportNames[k]}</b>
                    <span className="mt-1 block text-xs leading-5 text-muted-foreground">
                      {locked ? ar.reportLocked : ar.reportKindHints[k]}
                    </span>
                  </span>
                </button>
              );
            })}
        </div>
      </section>
      <div className="report-controls panel grid grid-cols-2 items-start gap-3 p-4 lg:grid-cols-4">
        <label className="field">
          <span>{ar.reportYear}</span>
          <select className={field} value={options.yearId} onChange={e => setYear(e.target.value)}>
            {a.years.map(y => (
              <option key={y.id} value={y.id}>
                {y.name}
              </option>
            ))}
          </select>
        </label>
        {options.kind === 'student' ? (
          <>
            <label className="field">
              <span>{ar.reportClass}</span>
              <select className={field} value={options.classId ?? ''} onChange={e => setClass(e.target.value)}>
                <ClassOptions classes={classes} label={c => `${c.name}${c.archived ? ' (مؤرشف)' : ''}`} />
              </select>
            </label>
            <div className="field col-span-2">
              <label htmlFor="report-student-search">{ar.reportStudentSearch}</label>
              <input
                id="report-student-search"
                className={field}
                type="search"
                autoComplete="off"
                placeholder={ar.reportStudentSearchHint}
                value={studentQuery}
                onChange={e => {
                  setStudentQuery(e.target.value);
                  if (options.studentId) update({studentId: null});
                }}
              />
              {chosenStudent ? (
                <p className="mt-2 flex flex-wrap items-center gap-2 text-sm">
                  <span className="rounded-full bg-primary/10 px-3 py-1 font-bold text-primary">
                    {chosenStudent.name}
                  </span>
                  <button
                    type="button"
                    className="text-xs text-muted-foreground underline"
                    onClick={() => {
                      update({studentId: null});
                      setStudentQuery('');
                    }}
                  >
                    {ar.reportStudentChange}
                  </button>
                </p>
              ) : (
                studentQuery.trim() && (
                  <ul
                    className="mt-2 max-h-64 overflow-y-auto rounded-xl border border-border"
                    aria-label={ar.reportStudentResults}
                  >
                    {matches.length ? (
                      matches.map(st => (
                        <li key={st.id}>
                          <button
                            type="button"
                            className="flex w-full items-center justify-between gap-2 border-b border-border px-3 py-2 text-right text-sm last:border-0 hover:bg-muted"
                            onClick={() => {
                              update({studentId: st.id});
                              setStudentQuery(st.name);
                            }}
                          >
                            <b>{st.name}</b>
                            <span className="text-xs text-muted-foreground">{st.place}</span>
                          </button>
                        </li>
                      ))
                    ) : (
                      <li className="px-3 py-2 text-sm text-muted-foreground">{ar.reportStudentNone}</li>
                    )}
                  </ul>
                )
              )}
              {!chosenStudent && !studentQuery.trim() && (
                <p className="mt-2 text-xs text-muted-foreground">{ar.reportWholeClass}</p>
              )}
            </div>
          </>
        ) : (
          <>
            <label className="field">
              <span>{ar.reportClass}</span>
              <select className={field} value={options.classId ?? ''} onChange={e => setClass(e.target.value)}>
                <option value="">{ar.reportAllClasses}</option>
                <ClassOptions classes={classes} label={c => `${c.name}${c.archived ? ' (مؤرشف)' : ''}`} />
              </select>
            </label>
            {sections.length > 1 && (
              <label className="field">
                <span>{ar.reportSection}</span>
                <select
                  className={field}
                  value={options.sectionId ?? ''}
                  onChange={e => update({sectionId: e.target.value || null, studentId: null})}
                >
                  <option value="">{ar.reportAllSections}</option>
                  {sections.map(s => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {['grades', 'official', 'passFail'].includes(options.kind) && (
              <label className="field">
                <span>{ar.reportBook}</span>
                <select
                  className={field}
                  value={options.bookId ?? ''}
                  onChange={e => update({bookId: e.target.value || null})}
                >
                  <option value="">{ar.reportAllSubjects}</option>
                  {books.map(b => (
                    <option key={b.id} value={b.id}>
                      {a.subjects.find(s => s.id === b.subjectId)?.name}
                      {options.classId ? '' : ` · ${a.classes.find(c => c.id === b.classId)?.name}`}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {options.kind === 'monthly' && (
              <label className="field">
                <span>{ar.reportPeriods.month}</span>
                <select
                  className={field}
                  value={options.from.slice(0, 7)}
                  onChange={e => update(monthRange(e.target.value))}
                >
                  {yearMonths.map(m => (
                    <option key={m} value={m}>
                      {monthLabel(m)}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {options.kind === 'attendance' && (
              <>
                <div
                  className="col-span-full flex flex-wrap items-center gap-2"
                  role="group"
                  aria-label={ar.reportPeriods.quick}
                >
                  <span className="text-sm font-semibold">{ar.reportPeriods.quick}</span>
                  {quickPeriods.map(p => {
                    const on = options.from === p.range.from && options.to === p.range.to;
                    return (
                      <button
                        key={p.label}
                        type="button"
                        aria-pressed={on}
                        onClick={() => update(p.range)}
                        className={`inline-flex min-h-9 items-center rounded-full border px-3.5 text-sm font-semibold transition-colors ${on ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-card hover:bg-muted'}`}
                      >
                        {p.label}
                      </button>
                    );
                  })}
                </div>
                <label className="field">
                  <span>{ar.periodFrom}</span>
                  <DateInput
                    className={field}
                    min={year.startsOn}
                    max={year.endsOn}
                    value={options.from}
                    onChange={e => update({from: e.target.value})}
                    onBlur={e => settlePeriod('from', e.target.value)}
                  />
                </label>
                <label className="field">
                  <span>{ar.periodTo}</span>
                  <DateInput
                    className={field}
                    min={year.startsOn}
                    max={year.endsOn}
                    value={options.to}
                    onChange={e => update({to: e.target.value})}
                    onBlur={e => settlePeriod('to', e.target.value)}
                  />
                </label>
              </>
            )}
          </>
        )}
      </div>
      <div className="report-controls flex flex-wrap items-center gap-3">
        <PrintDateField />
        <button
          className="flex min-h-11 items-center gap-2 rounded-xl bg-primary px-4 text-sm text-primary-foreground disabled:opacity-50"
          disabled={busy || !doc || (!demo && !entitlements?.features.export_pdf)}
          onClick={() => exportReport('pdf')}
        >
          <FileDown className="size-4" />
          {busy ? ar.reportPdfBuilding : apple ? ar.quickExport.pdf : ar.reportPdf}
        </button>
        {/* iPhone and iPad print from the PDF's share sheet; a separate print button is for computers. */}
        {!apple && (
          <button
            className="flex min-h-11 items-center gap-2 rounded-xl border border-border bg-card px-4 text-sm disabled:opacity-50"
            disabled={busy || !doc || (!demo && !entitlements?.features.export_pdf)}
            onClick={() => exportReport('print')}
          >
            <Printer className="size-4" />
            {ar.reportPrint}
          </button>
        )}
        <button
          className="flex min-h-11 items-center gap-2 rounded-xl border border-border bg-card px-4 text-sm disabled:opacity-50"
          disabled={busy || !doc || (!demo && !entitlements?.features.export_excel)}
          onClick={() => exportReport('xlsx')}
        >
          <Download className="size-4" />
          {ar.reportExcel}
        </button>
      </div>
      {pdfFile && (
        <div
          role="status"
          className="report-controls sticky bottom-20 z-10 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-primary/30 bg-card p-4 shadow-lg lg:bottom-4"
        >
          <p className="text-sm font-semibold">{ar.reportPdfReady}</p>
          <button
            className="flex min-h-11 items-center gap-2 rounded-xl bg-primary px-4 text-sm text-white"
            onClick={() => {
              const file = pdfFile;
              setPdfFile(null);
              void deliverPdf(file);
            }}
          >
            <FileDown className="size-4" />
            {ar.reportPdfOpen}
          </button>
        </div>
      )}
      {printReady && (
        <div
          role="status"
          className="report-controls sticky bottom-20 z-10 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-primary/30 bg-card p-4 shadow-lg lg:bottom-4"
        >
          <p className="text-sm font-semibold">{ar.reportPrintReady}</p>
          <button
            className="flex min-h-11 items-center gap-2 rounded-xl bg-primary px-4 text-sm text-white"
            onClick={() => {
              setPrintReady(false);
              void footerForPrint(doc?.orientation ?? 'landscape').then(() => window.print());
            }}
          >
            <Printer className="size-4" />
            {ar.reportPrintNow}
          </button>
          {inAppBrowser() && <p className="w-full text-xs leading-6 text-muted-foreground">{ar.reportInAppBrowser}</p>}
        </div>
      )}
      {error && (
        <p className="report-controls text-sm text-danger" role="alert">
          {error}
        </p>
      )}
      {/* Everything optional in one folded section: print options and the column/heading customization. */}
      <details className="report-controls report-advanced panel p-5">
        <summary className="cursor-pointer text-sm font-bold">{ar.reportAdvanced}</summary>
        <h3 className="mt-4 text-sm font-bold">{ar.reportPrintOptions}</h3>
        <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <label className="field">
            <span>{ar.reportOrientation}</span>
            <select
              className={field}
              value={options.orientation}
              onChange={e => update({orientation: e.target.value as ReportOptions['orientation']})}
            >
              <option value="portrait">{ar.reportPortrait}</option>
              <option value="landscape">{ar.reportLandscape}</option>
            </select>
          </label>
          <label className="field">
            <span>{ar.reportTeacher}</span>
            <input
              className={field}
              maxLength={100}
              value={options.teacher}
              onChange={e => update({teacher: e.target.value})}
            />
          </label>
          <label className="field">
            <span>{ar.reportSignature}</span>
            <input
              className={field}
              maxLength={100}
              value={options.signature}
              onChange={e => update({signature: e.target.value})}
            />
          </label>
          {['attendance', 'monthly'].includes(options.kind) && (
            <label className="field">
              <span>{ar.reportAbsenceLimit}</span>
              <input
                className={field}
                type="number"
                min={1}
                max={100}
                step={1}
                placeholder={ar.reportAbsenceLimitOff}
                value={options.absenceLimit ?? ''}
                onChange={e =>
                  update({
                    absenceLimit:
                      e.target.value === '' ? null : Math.min(100, Math.max(1, Math.trunc(Number(e.target.value)))),
                  })
                }
              />
            </label>
          )}
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={options.includeInactive}
              onChange={e => update({includeInactive: e.target.checked})}
            />
            {ar.reportIncludeInactive}
          </label>
        </div>
        {base && (
          <div className="mt-6 border-t border-border pt-4">
            <ReportCustomizer
              base={base}
              layout={layout}
              onChange={changeLayout}
              status={saveState === 'saving' ? 'saving' : saveState === 'error' ? 'error' : dirty ? 'unsaved' : 'saved'}
              onReset={() => saveTemplate(true)}
              canReset={!!saved || JSON.stringify(layout) !== JSON.stringify(officialLayoutFor(options.kind))}
            />
          </div>
        )}
      </details>
      {!doc ? (
        <p className="report-controls panel p-6 text-sm" role="status">
          {options.kind === 'student' && !options.studentId
            ? ar.reportPickStudent
            : ['grades', 'passFail', 'official'].includes(options.kind) && !options.bookId
              ? ar.reportNoBook
              : ar.reportScopeHint}
        </p>
      ) : (
        <>
          <div className="report-controls flex flex-wrap items-center gap-3 text-xs leading-6 text-muted-foreground">
            <span>{ar.reportEditHint}</span>
            {Object.keys(edits).length > 0 && (
              <button
                type="button"
                className="rounded-lg border border-border px-3 py-1.5 text-foreground"
                onClick={() => setEdits({})}
              >
                {ar.reportEditsReset} ({Object.keys(edits).length})
              </button>
            )}
          </div>
          <ReportFit paused={busy}>
            <ReportView doc={applyCellEdits(doc, edits)} editing={editing} />
          </ReportFit>
        </>
      )}
    </div>
  );
}
// Phones: the share sheet (WhatsApp, Files, Print…). Computers or no share support: a normal download.
export async function deliverPdf(file: File) {
  const touch = matchMedia('(pointer: coarse)').matches;
  if (touch && navigator.canShare?.({files: [file]})) {
    try {
      await navigator.share({files: [file], title: file.name});
      return;
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') return;
    }
  }
  const url = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = url;
  a.download = file.name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
// The printed page: the report is laid out at A4 width for a moment so the footer can be placed at the bottom of the
// last page (spacers are removed after printing). A small reserve keeps a slightly taller print layout on one page.
async function footerForPrint(orientation: 'portrait' | 'landscape') {
  const el = window.document.getElementById('report-print');
  if (!el) return;
  const {fitFooterToPage} = await import('@/lib/report-pdf');
  el.querySelectorAll('.footer-spacer').forEach(e => e.remove());
  const mm = 96 / 25.4,
    [width, height] = orientation === 'portrait' ? [186, 273] : [273, 186];
  const previous = el.style.width;
  el.classList.add('print-measure');
  el.style.width = `${width}mm`;
  fitFooterToPage(
    el,
    (height - 12) * mm,
    'tr, .report-table, p, dl, .report-metadata, .report-signatures',
    '.report-end'
  );
  el.style.width = previous;
  el.classList.remove('print-measure');
  window.addEventListener('afterprint', () => el.querySelectorAll('.footer-spacer').forEach(e => e.remove()), {
    once: true,
  });
}
// navigator.userActivation tells whether the original tap still allows window.print(); unknown means "ask again".
function tapStillActive() {
  const activation = (navigator as Navigator & {userActivation?: {isActive: boolean}}).userActivation;
  return activation?.isActive ?? false;
}
// Browsers inside WhatsApp, Instagram or Facebook usually cannot print at all.
function inAppBrowser() {
  return /FBAN|FBAV|Instagram|WhatsApp|Line\/|; wv\)/i.test(navigator.userAgent);
}
async function documentFontsReady() {
  await document.fonts.ready;
}
