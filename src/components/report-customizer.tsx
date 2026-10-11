'use client';
import {ArrowDown, ArrowUp, RotateCcw, Save, SlidersHorizontal} from 'lucide-react';
import {
  baseTableTitle,
  orderColumns,
  reportSections,
  type ReportLayout,
  type ReportSection,
} from '@/domain/report-layout';
import type {ReportDocument} from '@/domain/reports';
import {ar} from '@/i18n/ar';

const widths = [0, 6, 8, 10, 12, 16, 20, 24, 32, 40];
const sectionNames: Record<ReportSection, string> = {
  header: ar.reportSection_header,
  metadata: ar.reportSection_metadata,
  teacherLine: ar.reportSection_teacherLine,
  generatedAt: ar.reportSection_generatedAt,
  metrics: ar.reportSection_metrics,
  notes: ar.reportSection_notes,
  signatures: ar.reportSection_signatures,
  footer: ar.reportSection_footer,
};
const toggle = (list: string[], value: string) =>
  list.includes(value) ? list.filter(v => v !== value) : [...list, value];

function Chips({
  title,
  items,
  hidden,
  onToggle,
}: {
  title: string;
  items: {value: string; label: string}[];
  hidden: string[];
  onToggle: (value: string) => void;
}) {
  if (!items.length) return null;
  return (
    <fieldset>
      <legend className="mb-2 text-sm font-bold">{title}</legend>
      <div className="flex flex-wrap gap-2">
        {items.map(item => (
          <label
            key={item.value}
            className="flex min-h-10 cursor-pointer items-center gap-2 rounded-xl border border-border bg-card px-3 text-sm has-[:checked]:border-primary/50 has-[:checked]:bg-primary/5"
          >
            <input type="checkbox" checked={!hidden.includes(item.value)} onChange={() => onToggle(item.value)} />
            {item.label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

// Edits the layout of the report kind on screen. `base` is the report built without any layout, so every column,
// table, metadata line and metric the builder can produce is offered here.
export function ReportCustomizer({
  base,
  layout,
  onChange,
  status,
  onSave,
  onReset,
  canReset,
}: {
  base: ReportDocument;
  layout: ReportLayout;
  onChange: (layout: ReportLayout) => void;
  status: 'saved' | 'unsaved' | 'saving' | 'error';
  onSave: () => void;
  onReset: () => void;
  canReset: boolean;
}) {
  const all = [...new Set(base.tables.flatMap(t => t.columns))];
  const ordered = orderColumns(all, layout).map(i => all[i]);
  const setting = (name: string) => layout.columns.find(c => c.name === name) ?? {name, hidden: false, width: 0};
  // Writes every visible column in its current order, so later changes never shuffle the others.
  const saveColumns = (
    names: string[],
    change?: (c: ReportLayout['columns'][number]) => ReportLayout['columns'][number]
  ) => {
    const current = names.map(n => (change ? change(setting(n)) : setting(n)));
    const others = layout.columns.filter(c => !names.includes(c.name));
    onChange({...layout, columns: [...current, ...others].slice(0, 60)});
  };
  const move = (index: number, step: number) => {
    const names = [...ordered];
    const target = index + step;
    if (target < 0 || target >= names.length) return;
    [names[index], names[target]] = [names[target], names[index]];
    saveColumns(names);
  };
  const tables = [...new Set(base.tables.map(t => baseTableTitle(t.title)))];
  return (
    <details className="report-controls panel group">
      <summary className="flex min-h-14 cursor-pointer list-none flex-wrap items-center justify-between gap-2 px-5 py-3">
        <span className="flex items-center gap-2 font-bold">
          <SlidersHorizontal className="size-4" />
          {ar.reportCustomize}
        </span>
        <span
          className={
            'rounded-full px-3 py-1 text-xs ' +
            (status === 'unsaved' || status === 'error'
              ? 'bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-100'
              : 'bg-emerald-100 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-100')
          }
          role="status"
        >
          {status === 'saving'
            ? ar.reportSaving
            : status === 'unsaved'
              ? ar.reportUnsaved
              : status === 'error'
                ? ar.reportSaveError
                : ar.reportSaved}
        </span>
      </summary>
      <div className="space-y-6 border-t border-border p-5">
        <p className="text-xs leading-6 text-muted-foreground">{ar.reportCustomizeHint}</p>
        <div className="grid gap-4 sm:grid-cols-3">
          <label className="field">
            <span>{ar.reportCustomTitle}</span>
            <input
              className="control"
              maxLength={120}
              placeholder={base.title}
              value={layout.title}
              onChange={e => onChange({...layout, title: e.target.value})}
            />
          </label>
          <label className="field">
            <span>{ar.reportFontSize}</span>
            <select
              className="control"
              value={layout.fontSize}
              onChange={e => onChange({...layout, fontSize: Number(e.target.value)})}
            >
              {[8, 9, 10, 11, 12, 13, 14, 16].map(n => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>{ar.reportDensity}</span>
            <select
              className="control"
              value={layout.density}
              onChange={e => onChange({...layout, density: e.target.value as ReportLayout['density']})}
            >
              <option value="compact">{ar.reportDensityCompact}</option>
              <option value="normal">{ar.reportDensityNormal}</option>
              <option value="relaxed">{ar.reportDensityRelaxed}</option>
            </select>
          </label>
        </div>
        <Chips
          title={ar.reportSectionsTitle}
          items={reportSections.map(s => ({value: s, label: sectionNames[s]}))}
          hidden={layout.hiddenSections}
          onToggle={v => onChange({...layout, hiddenSections: toggle(layout.hiddenSections, v) as ReportSection[]})}
        />
        {ordered.length > 0 && (
          <fieldset>
            <legend className="mb-1 text-sm font-bold">{ar.reportColumnsTitle}</legend>
            <p className="mb-3 text-xs text-muted-foreground">{ar.reportColumnsHint}</p>
            <ol className="divide-y divide-border rounded-xl border border-border">
              {ordered.map((name, i) => {
                const c = setting(name);
                return (
                  <li key={name} className="flex items-center gap-2 px-3 py-2">
                    <label className="flex min-h-10 min-w-0 flex-1 items-center gap-2 text-sm">
                      <input
                        type="checkbox"
                        checked={!c.hidden}
                        onChange={() => saveColumns(ordered, s => (s.name === name ? {...s, hidden: !s.hidden} : s))}
                      />
                      <span className={c.hidden ? 'text-muted-foreground line-through' : ''}>{name}</span>
                    </label>
                    <select
                      className="control !min-h-10 !w-[4.5rem] shrink-0 !px-2"
                      aria-label={`${ar.reportColumnWidth}: ${name}`}
                      value={c.width}
                      onChange={e =>
                        saveColumns(ordered, s => (s.name === name ? {...s, width: Number(e.target.value)} : s))
                      }
                    >
                      {widths.map(w => (
                        <option key={w} value={w}>
                          {w || ar.reportWidthAuto}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      className="grid size-9 shrink-0 place-items-center rounded-lg border border-border disabled:opacity-40"
                      aria-label={`${ar.reportMoveUp}: ${name}`}
                      disabled={i === 0}
                      onClick={() => move(i, -1)}
                    >
                      <ArrowUp className="size-4" />
                    </button>
                    <button
                      type="button"
                      className="grid size-9 shrink-0 place-items-center rounded-lg border border-border disabled:opacity-40"
                      aria-label={`${ar.reportMoveDown}: ${name}`}
                      disabled={i === ordered.length - 1}
                      onClick={() => move(i, 1)}
                    >
                      <ArrowDown className="size-4" />
                    </button>
                  </li>
                );
              })}
            </ol>
          </fieldset>
        )}
        {tables.length > 1 && (
          <Chips
            title={ar.reportTablesTitle}
            items={tables.map(t => ({value: t, label: t}))}
            hidden={layout.hiddenTables}
            onToggle={v => onChange({...layout, hiddenTables: toggle(layout.hiddenTables, v)})}
          />
        )}
        <Chips
          title={ar.reportMetadataTitle}
          items={base.metadata.map(([label]) => ({value: label, label}))}
          hidden={layout.hiddenMetadata}
          onToggle={v => onChange({...layout, hiddenMetadata: toggle(layout.hiddenMetadata, v)})}
        />
        <Chips
          title={ar.reportMetricsTitle}
          items={base.metrics.map(m => ({value: m.label, label: m.label}))}
          hidden={layout.hiddenMetrics}
          onToggle={v => onChange({...layout, hiddenMetrics: toggle(layout.hiddenMetrics, v)})}
        />
        <div className="flex flex-wrap gap-3">
          <button
            type="button"
            className="flex min-h-11 items-center gap-2 rounded-xl bg-primary px-4 text-sm text-white disabled:opacity-50"
            disabled={status === 'saving' || status === 'saved'}
            onClick={onSave}
          >
            <Save className="size-4" />
            {status === 'saving' ? ar.reportSaving : ar.reportSaveTemplate}
          </button>
          <button
            type="button"
            className="flex min-h-11 items-center gap-2 rounded-xl border border-border bg-card px-4 text-sm disabled:opacity-50"
            disabled={status === 'saving' || !canReset}
            onClick={onReset}
          >
            <RotateCcw className="size-4" />
            {ar.reportResetTemplate}
          </button>
        </div>
      </div>
    </details>
  );
}
