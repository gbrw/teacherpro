'use client';
import {useState, type KeyboardEvent} from 'react';
import {ImagePlus, Plus, Trash2, Wand2, X} from 'lucide-react';
import {logoPositions, officialSheetPreset, type ReportLayout} from '@/domain/report-layout';
import {ar} from '@/i18n/ar';

const sides = [
  {key: 'Right', label: ar.reportZoneRight},
  {key: 'Center', label: ar.reportZoneCenter},
  {key: 'Left', label: ar.reportZoneLeft},
] as const;
const positionNames = {right: ar.reportZoneRight, center: ar.reportZoneCenter, left: ar.reportZoneLeft};

// Resizes a chosen image in the browser so the logo stays small enough to live inside the saved template.
// The file is read as a data URL: the page's Content-Security-Policy allows data: images but not blob: ones.
export async function shrinkLogo(file: File): Promise<string> {
  if (!['image/png', 'image/jpeg'].includes(file.type) || file.size > 5_000_000) throw new Error('LOGO_TYPE');
  const url = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('LOGO_READ'));
    reader.readAsDataURL(file);
  });
  const img = new Image();
  img.src = url;
  await img.decode();
  const scale = Math.min(1, 240 / Math.max(img.naturalWidth, img.naturalHeight));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
  const ctx = canvas.getContext('2d')!;
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  let data = canvas.toDataURL('image/png');
  if (data.length > 58000) {
    ctx.globalCompositeOperation = 'destination-over';
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    data = canvas.toDataURL('image/jpeg', 0.85);
  }
  if (data.length > 58000) throw new Error('LOGO_TOO_BIG');
  return data;
}

// Header and footer of the printed sheet: three zones each, like an official register, plus an optional logo.
export function HeaderFooterEditor({layout, onChange}: {layout: ReportLayout; onChange: (l: ReportLayout) => void}) {
  const [logoError, setLogoError] = useState('');
  const zones = (part: 'header' | 'footer') => (
    <div className="grid gap-2 sm:grid-cols-3">
      {sides.map(({key, label}) => {
        const field = `${part}${key}` as const;
        return (
          <label key={key} className="field">
            <span className="text-xs">{label}</span>
            <textarea
              className="control min-h-24 py-2 text-sm leading-6"
              maxLength={400}
              aria-label={`${part === 'header' ? ar.reportHeaderLabel : ar.reportFooterLabel} · ${label}`}
              value={layout[field]}
              onChange={e => onChange({...layout, [field]: e.target.value})}
            />
          </label>
        );
      })}
    </div>
  );
  return (
    <fieldset className="min-w-0 space-y-4">
      <legend className="mb-1 text-sm font-bold">{ar.reportSheetTitle}</legend>
      <p className="text-xs leading-6 text-muted-foreground">{ar.reportZonesHint}</p>
      <button
        type="button"
        className="flex min-h-11 items-center gap-2 rounded-xl border border-primary/40 bg-primary/5 px-4 text-sm font-semibold text-primary"
        onClick={() => onChange({...layout, ...officialSheetPreset})}
      >
        <Wand2 className="size-4" />
        {ar.reportPreset}
      </button>
      <div className="rounded-2xl border border-dashed border-border p-3 sm:p-4">
        <p className="mb-2 text-sm font-semibold">{ar.reportHeaderLabel}</p>
        {zones('header')}
        <div className="mt-3 flex flex-wrap items-center gap-3">
          {layout.logo ? (
            <>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={layout.logo}
                alt={ar.reportLogo}
                className="size-14 rounded-lg border border-border object-contain"
              />
              <button
                type="button"
                className="flex min-h-10 items-center gap-1 rounded-lg border border-border px-3 text-sm"
                onClick={() => onChange({...layout, logo: ''})}
              >
                <Trash2 className="size-4" />
                {ar.reportLogoRemove}
              </button>
            </>
          ) : (
            <label className="flex min-h-10 cursor-pointer items-center gap-2 rounded-lg border border-border px-3 text-sm hover:bg-muted">
              <ImagePlus className="size-4" />
              {ar.reportLogoUpload}
              <input
                type="file"
                accept="image/png,image/jpeg"
                className="sr-only"
                onChange={async e => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  if (!file) return;
                  try {
                    setLogoError('');
                    onChange({...layout, logo: await shrinkLogo(file)});
                  } catch {
                    setLogoError(ar.reportLogoTooBig);
                  }
                }}
              />
            </label>
          )}
          <label className="flex items-center gap-2 text-sm">
            {ar.reportLogoPosition}
            <select
              className="control !min-h-10 !w-auto"
              value={layout.logoPosition}
              onChange={e => onChange({...layout, logoPosition: e.target.value as ReportLayout['logoPosition']})}
            >
              {logoPositions.map(p => (
                <option key={p} value={p}>
                  {positionNames[p]}
                </option>
              ))}
            </select>
          </label>
          {logoError && (
            <p role="alert" className="text-sm text-red-600">
              {logoError}
            </p>
          )}
        </div>
      </div>
      <div className="rounded-2xl border border-dashed border-border p-3 sm:p-4">
        <p className="mb-2 text-sm font-semibold">{ar.reportFooterLabel}</p>
        {zones('footer')}
      </div>
    </fieldset>
  );
}

// Table-wide choices: row height, the «ت» column, the pass-rate row, and blank columns to fill by hand.
export function TableOptions({layout, onChange}: {layout: ReportLayout; onChange: (l: ReportLayout) => void}) {
  const [extra, setExtra] = useState('');
  const addExtra = () => {
    const name = extra.trim().replace(/\s+/g, ' ');
    if (!name || name.length > 80 || layout.extraColumns.includes(name) || layout.extraColumns.length >= 6) return;
    onChange({...layout, extraColumns: [...layout.extraColumns, name]});
    setExtra('');
  };
  return (
    <fieldset className="min-w-0 space-y-4">
      <legend className="mb-1 text-sm font-bold">{ar.reportTableOptions}</legend>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="field">
          <span>
            {ar.reportRowHeight}: <b>{layout.rowHeight ? `${layout.rowHeight}px` : ar.reportWidthAuto}</b>
          </span>
          <input
            type="range"
            min={0}
            max={80}
            step={2}
            value={layout.rowHeight}
            onChange={e => onChange({...layout, rowHeight: Number(e.target.value)})}
          />
        </label>
        <div className="space-y-2">
          <label className="flex min-h-10 items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={layout.rowNumbers}
              onChange={e => onChange({...layout, rowNumbers: e.target.checked})}
            />
            {ar.reportRowNumbers}
          </label>
          <label className="flex min-h-10 items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={layout.passRateRow}
              onChange={e => onChange({...layout, passRateRow: e.target.checked})}
            />
            {ar.reportPassRateRow}
          </label>
        </div>
      </div>
      <div>
        <p className="mb-2 text-sm">{ar.reportExtraColumns}</p>
        <div className="flex gap-2">
          <input
            className="control"
            aria-label={ar.reportExtraColumns}
            placeholder={ar.reportExtraPlaceholder}
            maxLength={80}
            value={extra}
            onChange={e => setExtra(e.target.value)}
            onKeyDown={(e: KeyboardEvent<HTMLInputElement>) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                addExtra();
              }
            }}
          />
          <button
            type="button"
            className="flex min-h-11 shrink-0 items-center gap-1 rounded-xl border border-border px-4 text-sm"
            onClick={addExtra}
          >
            <Plus className="size-4" />
            {ar.add}
          </button>
        </div>
        {layout.extraColumns.length > 0 && (
          <ul className="mt-2 flex flex-wrap gap-2" aria-label={ar.reportExtraColumns}>
            {layout.extraColumns.map(c => (
              <li
                key={c}
                className="flex items-center gap-1 rounded-full bg-primary/10 py-1 ps-3 pe-1 text-sm text-primary"
              >
                {c}
                <button
                  type="button"
                  className="grid size-6 place-items-center rounded-full hover:bg-primary/20"
                  aria-label={`${ar.remove} ${c}`}
                  onClick={() => onChange({...layout, extraColumns: layout.extraColumns.filter(x => x !== c)})}
                >
                  <X className="size-3.5" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </fieldset>
  );
}
