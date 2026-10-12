'use client';
import {useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent} from 'react';
import {ChevronLeft, ChevronRight, RotateCcw, Save, SlidersHorizontal} from 'lucide-react';
import {HeaderFooterEditor, TableOptions} from './report-sheet-settings';
import {useDigits} from './digits-provider';
import {
  addLayoutColumns,
  baseTableTitle,
  orderColumns,
  editableSections,
  type ReportLayout,
  type ReportSection,
} from '@/domain/report-layout';
import {displayReportCell, type ReportDocument} from '@/domain/reports';
import {ar} from '@/i18n/ar';

const sectionNames: Record<ReportSection, string> = {
  header: ar.reportSection_header,
  title: ar.reportSection_title,
  tableTitles: ar.reportSection_tableTitles,
  metadata: ar.reportSection_metadata,
  teacherLine: ar.reportSection_teacherLine,
  generatedAt: ar.reportSection_generatedAt,
  metrics: ar.reportSection_metrics,
  notes: ar.reportSection_notes,
  signatures: ar.reportSection_signatures,
  footer: ar.reportSection_footer,
};
const autoWidth = 12; // the starting point when an automatic column is first resized, in characters
const pxPerChar = 8;

// The report's columns laid out like a spreadsheet: tick a heading to show or hide it, drag its edge (or use the
// arrow keys on it) to change the width, and move it with the arrows. Sample rows show the result immediately.
function ColumnSheet({
  base,
  columns,
  setting,
  onToggle,
  onWidth,
  onMove,
  onLabel,
  rowHeight,
  onRowHeight,
}: {
  base: ReportDocument;
  columns: string[];
  setting: (name: string) => ReportLayout['columns'][number];
  onToggle: (name: string) => void;
  onWidth: (name: string, width: number) => void;
  onMove: (index: number, step: number) => void;
  onLabel: (name: string, label: string) => void;
  rowHeight: number;
  onRowHeight: (height: number) => void;
}) {
  // Tap a column name (or a row number) to open its settings under the table; simple on phones.
  const [selected, setSelected] = useState<string>(columns[0] ?? '');
  const current = selected === ROWS || columns.includes(selected) ? selected : (columns[0] ?? '');
  const [dragHeight, setDragHeight] = useState<number | null>(null);
  const height = dragHeight ?? rowHeight;
  // Row height, like a spreadsheet row border: drag the line under the first sample row, or use the arrow keys.
  function startRowResize(e: ReactPointerEvent<HTMLSpanElement>) {
    e.preventDefault();
    const startY = e.clientY,
      start = rowHeight || (e.currentTarget.closest('tr')?.getBoundingClientRect().height ?? 28);
    let current = Math.round(start);
    const target = e.currentTarget;
    target.setPointerCapture(e.pointerId);
    const moveTo = (ev: PointerEvent) => {
      current = clampHeight(Math.round(start + ev.clientY - startY));
      setDragHeight(current);
    };
    const end = () => {
      target.removeEventListener('pointermove', moveTo);
      target.removeEventListener('pointerup', end);
      target.removeEventListener('pointercancel', end);
      setDragHeight(null);
      if (current !== rowHeight) onRowHeight(current);
    };
    target.addEventListener('pointermove', moveTo);
    target.addEventListener('pointerup', end);
    target.addEventListener('pointercancel', end);
  }
  function rowKey(e: KeyboardEvent<HTMLSpanElement>) {
    const h = rowHeight || 28;
    const next =
      e.key === 'ArrowDown'
        ? clampHeight(h + 2)
        : e.key === 'ArrowUp'
          ? clampHeight(h - 2)
          : e.key === 'Delete' || e.key === 'Backspace' || e.key === 'Home'
            ? 0
            : null;
    if (next === null) return;
    e.preventDefault();
    onRowHeight(next);
  }
  // While dragging, the width lives here and is saved once on release, so the preview below is not rebuilt per pixel.
  const [drag, setDrag] = useState<{name: string; width: number} | null>(null);
  const digits = useDigits();
  const widthOf = (name: string) => (drag?.name === name ? drag.width : setting(name).width);
  const sample = (name: string) => {
    const table = base.tables.find(t => t.columns.includes(name));
    const i = table?.columns.indexOf(name) ?? -1;
    return table ? table.rows.slice(0, 3).map(r => r[i]) : [];
  };
  const rows = Math.max(0, ...columns.map(c => sample(c).length));
  function startResize(e: ReactPointerEvent<HTMLSpanElement>, name: string) {
    e.preventDefault();
    const startX = e.clientX,
      start = setting(name).width || autoWidth;
    let current = start;
    const target = e.currentTarget;
    target.setPointerCapture(e.pointerId);
    const moveTo = (ev: PointerEvent) => {
      // Right-to-left: the edge sits on the left, so dragging left widens the column.
      current = clampWidth(start + Math.round((startX - ev.clientX) / pxPerChar));
      setDrag({name, width: current});
    };
    const end = () => {
      target.removeEventListener('pointermove', moveTo);
      target.removeEventListener('pointerup', end);
      target.removeEventListener('pointercancel', end);
      setDrag(null);
      if (current !== setting(name).width) onWidth(name, current);
    };
    target.addEventListener('pointermove', moveTo);
    target.addEventListener('pointerup', end);
    target.addEventListener('pointercancel', end);
  }
  function resizeKey(e: KeyboardEvent<HTMLSpanElement>, name: string) {
    const w = setting(name).width || autoWidth;
    const next =
      e.key === 'ArrowLeft'
        ? clampWidth(w + 2)
        : e.key === 'ArrowRight'
          ? clampWidth(w - 2)
          : e.key === 'Delete' || e.key === 'Backspace' || e.key === 'Home'
            ? 0
            : null;
    if (next === null) return;
    e.preventDefault();
    onWidth(name, next);
  }
  const index = columns.indexOf(current);
  const col = index >= 0 ? setting(current) : null;
  const w = index >= 0 ? widthOf(current) : 0;
  return (
    <div className="space-y-3">
      <div
        className="overflow-x-auto rounded-xl border border-border"
        role="region"
        aria-label={ar.reportColumnsTitle}
        tabIndex={0}
      >
        <table className="border-collapse text-right text-xs" style={{tableLayout: 'fixed'}}>
          <thead>
            <tr>
              <th className="w-12 border-b border-l border-border bg-muted p-1">
                <button
                  type="button"
                  className={`min-h-10 w-full rounded-md text-[11px] font-semibold ${current === ROWS ? 'bg-primary text-white' : 'hover:bg-card'}`}
                  aria-pressed={current === ROWS}
                  onClick={() => setSelected(ROWS)}
                >
                  {ar.reportRowsButton}
                </button>
              </th>
              {columns.map(name => {
                const c = setting(name),
                  cw = widthOf(name);
                return (
                  <th
                    key={name}
                    scope="col"
                    style={{width: cw ? `${cw}ch` : '8rem', minWidth: cw ? `${cw}ch` : '8rem'}}
                    className={`relative border-b border-l border-border p-1.5 align-top font-normal ${c.hidden ? 'bg-muted/60' : 'bg-primary/5'} ${current === name ? 'outline outline-2 -outline-offset-2 outline-primary' : ''}`}
                  >
                    <div className="flex items-start gap-1.5">
                      <input
                        type="checkbox"
                        className="mt-2 shrink-0"
                        aria-label={name}
                        checked={!c.hidden}
                        onChange={() => onToggle(name)}
                      />
                      <button
                        type="button"
                        className="min-h-9 flex-1 text-start text-[13px] font-semibold leading-5"
                        aria-pressed={current === name}
                        aria-label={`${ar.reportSelectColumn}: ${name}`}
                        onClick={() => setSelected(name)}
                      >
                        <span className={c.hidden ? 'text-muted-foreground line-through' : ''}>{c.label || name}</span>
                        <span className="block text-[11px] font-normal text-muted-foreground">
                          {cw ? `${cw} ${ar.reportChars}` : ar.reportWidthAuto}
                        </span>
                      </button>
                    </div>
                    {/* Drag handle for mouse users; on touch screens the settings panel is used instead. */}
                    <span
                      role="separator"
                      aria-orientation="vertical"
                      aria-label={`${ar.reportColumnWidth}: ${name}`}
                      aria-valuemin={0}
                      aria-valuemax={60}
                      aria-valuenow={cw}
                      aria-valuetext={cw ? `${cw} ${ar.reportChars}` : ar.reportWidthAuto}
                      tabIndex={0}
                      title={ar.reportResizeHint}
                      onPointerDown={e => startResize(e, name)}
                      onKeyDown={e => resizeKey(e, name)}
                      onDoubleClick={() => onWidth(name, 0)}
                      className="absolute inset-y-0 left-0 w-2 -translate-x-1 cursor-col-resize touch-none hover:bg-primary/40 focus-visible:bg-primary/60 focus-visible:outline-none pointer-coarse:hidden"
                    />
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {Array.from({length: rows}, (_, r) => (
              <tr key={r} style={height ? {height} : undefined}>
                <th
                  scope="row"
                  className="relative border-b border-l border-border bg-muted p-0 text-center text-[11px] font-normal"
                >
                  <button
                    type="button"
                    className="min-h-8 w-full text-muted-foreground"
                    aria-label={`${ar.reportRowsButton} ${r + 1}`}
                    onClick={() => setSelected(ROWS)}
                  >
                    {r + 1}
                  </button>
                  {r === 0 && (
                    <span
                      role="separator"
                      aria-orientation="horizontal"
                      aria-label={ar.reportRowHeight}
                      aria-valuemin={0}
                      aria-valuemax={80}
                      aria-valuenow={height}
                      aria-valuetext={height ? `${height}px` : ar.reportWidthAuto}
                      tabIndex={0}
                      title={ar.reportRowResizeHint}
                      onPointerDown={startRowResize}
                      onKeyDown={rowKey}
                      onDoubleClick={() => onRowHeight(0)}
                      className="absolute inset-x-0 bottom-0 h-2 translate-y-1 cursor-row-resize touch-none hover:bg-primary/40 focus-visible:bg-primary/60 focus-visible:outline-none pointer-coarse:hidden"
                    />
                  )}
                </th>
                {columns.map(name => (
                  <td
                    key={name}
                    className={`truncate border-b border-l border-border px-2 py-1.5 ${setting(name).hidden ? 'bg-muted/60 text-muted-foreground/60' : ''}`}
                  >
                    {sample(name)[r] === undefined || sample(name)[r] === ''
                      ? ''
                      : displayReportCell(sample(name)[r] ?? null, digits)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {current === ROWS ? (
        <div
          role="group"
          aria-label={ar.reportRowsSettings}
          className="space-y-3 rounded-xl border border-primary/30 bg-primary/5 p-4"
        >
          <p className="font-bold">{ar.reportRowsSettings}</p>
          <Stepper
            label={ar.reportRowHeight}
            value={height ? `${height}px` : ar.reportWidthAuto}
            less={ar.reportShorter}
            more={ar.reportTaller}
            onLess={() => onRowHeight(clampHeight((height || 28) - 4))}
            onMore={() => onRowHeight(clampHeight((height || 28) + 4))}
          />
          <Presets
            label={ar.reportRowHeight}
            value={height}
            options={[
              [0, ar.reportWidthAuto],
              [22, ar.reportCompactRows],
              [30, ar.reportNormalRows],
              [40, ar.reportWideRows],
            ]}
            onPick={onRowHeight}
          />
        </div>
      ) : col ? (
        <div
          role="group"
          aria-label={`${ar.reportColumnSettings}: ${current}`}
          className="space-y-4 rounded-xl border border-primary/30 bg-primary/5 p-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="font-bold">
              {ar.reportColumnSettings}: {col.label || current}
            </p>
            <label className="flex min-h-11 items-center gap-2 rounded-xl border border-border bg-card px-3 text-sm">
              <input type="checkbox" checked={!col.hidden} onChange={() => onToggle(current)} />
              {ar.reportShowColumn}
            </label>
          </div>
          <Stepper
            label={ar.reportColumnWidth}
            value={w ? `${w} ${ar.reportChars}` : ar.reportWidthAuto}
            less={ar.reportNarrower}
            more={ar.reportWider}
            onLess={() => onWidth(current, clampWidth((w || autoWidth) - 2))}
            onMore={() => onWidth(current, clampWidth((w || autoWidth) + 2))}
          />
          <Presets
            label={ar.reportColumnWidth}
            value={w}
            options={[
              [0, ar.reportWidthAuto],
              [8, ar.reportNarrow],
              [14, ar.reportMedium],
              [24, ar.reportWide],
              [36, ar.reportVeryWide],
            ]}
            onPick={v => onWidth(current, v)}
          />
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className="flex min-h-11 flex-1 items-center justify-center gap-1 rounded-xl border border-border bg-card px-3 text-sm disabled:opacity-40"
              aria-label={`${ar.reportMoveUp}: ${current}`}
              disabled={index === 0}
              onClick={() => onMove(index, -1)}
            >
              <ChevronRight className="size-4" />
              {ar.reportEarlier}
            </button>
            <button
              type="button"
              className="flex min-h-11 flex-1 items-center justify-center gap-1 rounded-xl border border-border bg-card px-3 text-sm disabled:opacity-40"
              aria-label={`${ar.reportMoveDown}: ${current}`}
              disabled={index === columns.length - 1}
              onClick={() => onMove(index, 1)}
            >
              {ar.reportLater}
              <ChevronLeft className="size-4" />
            </button>
          </div>
          <label className="field">
            <span className="text-sm">{ar.reportColumnLabel}</span>
            <input
              key={current}
              className="control"
              maxLength={80}
              placeholder={current}
              defaultValue={col.label}
              onBlur={e => e.target.value.trim() !== col.label && onLabel(current, e.target.value.trim())}
            />
          </label>
        </div>
      ) : null}
    </div>
  );
}
const ROWS = '__rows__';
// A value with big − / + buttons, easy to use with a thumb.
function Stepper({
  label,
  value,
  less,
  more,
  onLess,
  onMore,
}: {
  label: string;
  value: string;
  less: string;
  more: string;
  onLess: () => void;
  onMore: () => void;
}) {
  return (
    <div className="flex items-center gap-3">
      <span className="text-sm">{label}</span>
      <div className="ms-auto flex items-center gap-2">
        <button
          type="button"
          className="grid size-11 place-items-center rounded-xl border border-border bg-card text-lg font-bold"
          aria-label={less}
          onClick={onLess}
        >
          −
        </button>
        <b className="min-w-20 text-center text-sm" aria-live="polite">
          {value}
        </b>
        <button
          type="button"
          className="grid size-11 place-items-center rounded-xl border border-border bg-card text-lg font-bold"
          aria-label={more}
          onClick={onMore}
        >
          +
        </button>
      </div>
    </div>
  );
}
function Presets({
  label,
  value,
  options,
  onPick,
}: {
  label: string;
  value: number;
  options: [number, string][];
  onPick: (v: number) => void;
}) {
  return (
    <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={label}>
      {options.map(([v, l]) => (
        <button
          key={v}
          type="button"
          role="radio"
          aria-checked={value === v}
          className={`min-h-10 rounded-full border px-4 text-sm ${value === v ? 'border-primary bg-primary/10 font-semibold text-primary' : 'border-border bg-card'}`}
          onClick={() => onPick(v)}
        >
          {l}
        </button>
      ))}
    </div>
  );
}
const clampWidth = (w: number) => Math.min(60, Math.max(4, w));
const clampHeight = (h: number) => Math.min(80, Math.max(16, h));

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
  // The template's own columns (row numbers, blank columns) appear in the sheet like any other column.
  const sheetBase = addLayoutColumns(base, layout);
  const all = [...new Set(sheetBase.tables.flatMap(t => t.columns))];
  const ordered = orderColumns(all, layout).map(i => all[i]);
  const setting = (name: string) =>
    layout.columns.find(c => c.name === name) ?? {name, hidden: false, width: 0, label: ''};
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
    <details className="report-controls panel group min-w-0">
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
              // A title typed here is meant to be seen, even under the official heading.
              onChange={e =>
                onChange({
                  ...layout,
                  title: e.target.value,
                  hiddenSections: e.target.value.trim()
                    ? layout.hiddenSections.filter(s => s !== 'title')
                    : layout.hiddenSections,
                })
              }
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
          items={editableSections.map(s => ({value: s, label: sectionNames[s]}))}
          hidden={layout.hiddenSections}
          onToggle={v => onChange({...layout, hiddenSections: toggle(layout.hiddenSections, v) as ReportSection[]})}
        />
        <HeaderFooterEditor layout={layout} onChange={onChange} />
        <TableOptions layout={layout} onChange={onChange} />
        {ordered.length > 0 && (
          <fieldset className="min-w-0">
            <legend className="mb-1 text-sm font-bold">{ar.reportColumnsTitle}</legend>
            <p className="mb-3 text-xs text-muted-foreground">{ar.reportColumnsHint}</p>
            <ColumnSheet
              base={sheetBase}
              rowHeight={layout.rowHeight}
              onRowHeight={rowHeight => onChange({...layout, rowHeight})}
              columns={ordered}
              setting={setting}
              onToggle={name => saveColumns(ordered, s => (s.name === name ? {...s, hidden: !s.hidden} : s))}
              onWidth={(name, width) => saveColumns(ordered, s => (s.name === name ? {...s, width} : s))}
              onLabel={(name, label) => saveColumns(ordered, s => (s.name === name ? {...s, label} : s))}
              onMove={move}
            />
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
