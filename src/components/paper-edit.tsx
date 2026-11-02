'use client';
import {createContext, useContext, useEffect, useLayoutEffect, useRef} from 'react';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  Bold,
  ChevronLeft,
  Italic,
  Minus,
  Plus,
  RemoveFormatting,
  Trash2,
  Underline,
} from 'lucide-react';
import {ar} from '@/i18n/ar';
import {fromEditor, richHtml} from '@/lib/rich-text';
import {examFonts, fontNames, type ExamDocument, type ExamNode, type ExamStyle} from '@/domain/exams';
import {textColors} from './rich-editor';

// «تحرير على الورقة»: the A4 paper itself becomes the editor, like a word processor. Each text on it is typed in
// place; the toolbar formats the selected words and sets the paper's font, size, spacing, margins and frame.
// Numbering, marks and pages stay automatic. Only the visible paper is editable (never the copy used for printing).
const t = ar.paperEdit;
export type HeaderText = 'right' | 'center' | 'left' | 'note' | 'closing' | 'teacher';
export type PaperEditing = {
  node: (id: string, patch: Partial<ExamNode>) => void;
  header: (key: HeaderText, value: string) => void;
  selected: string | null;
  select: (id: string | null) => void;
};
export const PaperEdit = createContext<PaperEditing | null>(null);
export const usePaperEdit = () => useContext(PaperEdit);

const plainHtml = (v: string) =>
  v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\n/g, '<br>');
// One text typed on the paper. «rich» keeps bold, italic, underline, colour and size; plain texts keep their lines.
// The box is filled from outside only when the stored value changed elsewhere, so typing never moves the cursor.
export function PaperText({
  value,
  onChange,
  label,
  rich = true,
  block = false,
  style,
}: {
  value: string;
  onChange: (value: string) => void;
  label: string;
  rich?: boolean;
  block?: boolean;
  style?: React.CSSProperties;
}) {
  const box = useRef<HTMLElement>(null);
  const read = (el: HTMLElement) => (rich ? fromEditor(el.innerHTML) : el.innerText.replace(/\n$/, ''));
  useLayoutEffect(() => {
    const el = box.current;
    if (!el || (el.dataset.filled && read(el) === value)) return;
    el.innerHTML = rich ? richHtml(value) : plainHtml(value);
    el.dataset.filled = '1';
  });
  const emit = () => {
    const el = box.current;
    if (!el) return;
    const next = read(el);
    if (next !== value) onChange(next);
  };
  const Tag = block ? 'div' : 'span';
  return (
    <Tag
      ref={box as React.Ref<HTMLDivElement & HTMLSpanElement>}
      role="textbox"
      aria-label={label}
      aria-multiline="true"
      contentEditable
      suppressContentEditableWarning
      data-paper-edit={rich ? 'rich' : 'plain'}
      className="paper-edit"
      style={{outline: 'none', minWidth: '2em', display: block ? 'block' : 'inline-block', ...style}}
      onInput={emit}
      onBlur={emit}
      onPaste={e => {
        e.preventDefault();
        document.execCommand('insertText', false, e.clipboardData.getData('text/plain'));
      }}
    />
  );
}

// Controls over a picture on the paper: size and alignment.
export function PictureTools({node, edit}: {node: ExamNode; edit: PaperEditing}) {
  const width = node.imageWidth;
  const tool =
    'grid size-8 place-items-center rounded-md border border-slate-300 bg-white text-slate-800 hover:bg-slate-100';
  const set = (patch: Partial<ExamNode>) => edit.node(node.id, patch);
  return (
    <span
      role="toolbar"
      aria-label={t.picture}
      data-paper-tools=""
      style={{display: 'inline-flex', gap: 4, padding: 4, background: '#f8fafc', borderRadius: 8, marginBottom: 4}}
    >
      <button
        type="button"
        className={tool}
        aria-label={t.smaller}
        onClick={() => set({imageWidth: Math.max(15, width - 10)})}
      >
        <Minus className="size-4" />
      </button>
      <span style={{alignSelf: 'center', fontSize: 12, minWidth: 36, textAlign: 'center'}}>{width}%</span>
      <button
        type="button"
        className={tool}
        aria-label={t.bigger}
        onClick={() => set({imageWidth: Math.min(100, width + 10)})}
      >
        <Plus className="size-4" />
      </button>
      {(
        [
          ['right', t.alignRight, AlignRight],
          ['center', t.alignCenter, AlignCenter],
          ['left', t.alignLeft, AlignLeft],
        ] as const
      ).map(([value, name, Icon]) => (
        <button
          key={value}
          type="button"
          className={tool}
          aria-label={name}
          aria-pressed={(node.imageAlign ?? 'center') === value}
          style={(node.imageAlign ?? 'center') === value ? {background: '#ccfbf1'} : undefined}
          onClick={() => set({imageAlign: value})}
        >
          <Icon className="size-4" />
        </button>
      ))}
      <button type="button" className={tool} aria-label={t.removePicture} onClick={() => set({image: ''})}>
        <Trash2 className="size-4" />
      </button>
    </span>
  );
}

const sizes = [
  ['0.85em', ar.richText.small],
  ['1em', ar.richText.normal],
  ['1.25em', ar.richText.large],
  ['1.5em', ar.richText.larger],
] as const;
const spacing = [1.2, 1.4, 1.6, 1.8, 2, 2.4];
// The toolbar above the paper, like a word processor's: formatting for the selected words, then the paper's own
// settings. Pressing a tool keeps the selection in the text.
export function PaperRibbon({doc, setStyle}: {doc: ExamDocument; setStyle: (p: Partial<ExamStyle>) => void}) {
  const saved = useRef<Range | null>(null);
  useEffect(() => {
    const keep = () => {
      const sel = window.getSelection();
      const host = sel?.anchorNode && (sel.anchorNode.parentElement ?? null)?.closest('[data-paper-edit]');
      if (sel?.rangeCount && host) saved.current = sel.getRangeAt(0).cloneRange();
    };
    document.addEventListener('selectionchange', keep);
    return () => document.removeEventListener('selectionchange', keep);
  }, []);
  // The text the selection is in: rich texts only (plain ones keep no formatting).
  function apply(run: (host: HTMLElement) => void) {
    const sel = window.getSelection();
    const range = saved.current;
    const node = range?.commonAncestorContainer;
    const host = (node instanceof HTMLElement ? node : node?.parentElement)?.closest<HTMLElement>(
      '[data-paper-edit="rich"]'
    );
    if (!sel || !range || !host) return;
    host.focus();
    sel.removeAllRanges();
    sel.addRange(range);
    // Nothing selected: the whole text.
    const whole = sel.isCollapsed;
    if (whole) {
      const all = document.createRange();
      all.selectNodeContents(host);
      sel.removeAllRanges();
      sel.addRange(all);
    }
    run(host);
    if (whole) sel.collapseToEnd();
    host.dispatchEvent(new Event('input', {bubbles: true}));
  }
  const command = (name: string, arg?: string) =>
    apply(() => {
      document.execCommand('styleWithCSS', false, name === 'foreColor' ? 'true' : 'false');
      document.execCommand(name, false, arg);
    });
  const size = (em: string) =>
    apply(host => {
      document.execCommand('styleWithCSS', false, 'false');
      document.execCommand('fontSize', false, '7');
      host.querySelectorAll('font[size="7"], span[style*="xxx-large"]').forEach(n => {
        const span = document.createElement('span');
        span.style.fontSize = em;
        span.innerHTML = n.innerHTML;
        n.replaceWith(span);
      });
    });
  const clear = () =>
    apply(host => {
      document.execCommand('removeFormat');
      host.querySelectorAll('span, b, i, u, font').forEach(s => s.replaceWith(...s.childNodes));
    });
  const hold = (e: React.MouseEvent) => e.preventDefault();
  const tool = 'grid size-9 shrink-0 place-items-center rounded-lg border border-border bg-card hover:bg-muted';
  const select = 'h-9 rounded-lg border border-border bg-card px-2 text-sm';
  const s = doc.style;
  return (
    <div className="z-10 mb-2 space-y-1.5 rounded-xl border border-border bg-card p-2 shadow-sm lg:sticky lg:top-0">
      <div className="flex flex-wrap items-center gap-1" role="toolbar" aria-label={t.textTools}>
        <button
          type="button"
          className={tool}
          aria-label={ar.richText.bold}
          onMouseDown={hold}
          onClick={() => command('bold')}
        >
          <Bold className="size-4" />
        </button>
        <button
          type="button"
          className={tool}
          aria-label={ar.richText.italic}
          onMouseDown={hold}
          onClick={() => command('italic')}
        >
          <Italic className="size-4" />
        </button>
        <button
          type="button"
          className={tool}
          aria-label={ar.richText.underline}
          onMouseDown={hold}
          onClick={() => command('underline')}
        >
          <Underline className="size-4" />
        </button>
        <span className="mx-0.5 h-6 w-px bg-border" aria-hidden="true" />
        {textColors.map(c => (
          <button
            key={c}
            type="button"
            className="size-7 shrink-0 rounded-full border-2 border-white shadow ring-1 ring-border dark:border-black"
            style={{background: c}}
            aria-label={`${ar.richText.color} ${c}`}
            onMouseDown={hold}
            onClick={() => command('foreColor', c)}
          />
        ))}
        <label className="relative size-7 shrink-0 cursor-pointer overflow-hidden rounded-full border border-border bg-[conic-gradient(red,yellow,lime,cyan,blue,magenta,red)]">
          <span className="sr-only">{ar.richText.otherColor}</span>
          <input
            type="color"
            className="absolute inset-0 cursor-pointer opacity-0"
            onChange={e => command('foreColor', e.target.value)}
          />
        </label>
        <select
          className={select}
          aria-label={ar.richText.size}
          value=""
          onChange={e => e.target.value && size(e.target.value)}
        >
          <option value="">{ar.richText.size}</option>
          {sizes.map(([em, name]) => (
            <option key={em} value={em}>
              {name}
            </option>
          ))}
        </select>
        <button type="button" className={tool} aria-label={ar.richText.clear} onMouseDown={hold} onClick={clear}>
          <RemoveFormatting className="size-4" />
        </button>
      </div>
      <details className="group">
        <summary className="flex min-h-8 cursor-pointer list-none items-center gap-1.5 text-xs font-semibold [&::-webkit-details-marker]:hidden">
          <ChevronLeft aria-hidden="true" className="size-4 text-primary transition-transform group-open:-rotate-90" />
          {t.paperTools}
        </summary>
        <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs" role="group" aria-label={t.paperTools}>
          <select
            className={select}
            aria-label={t.font}
            value={s.font}
            onChange={e => setStyle({font: e.target.value as ExamStyle['font']})}
          >
            {examFonts.map(f => (
              <option key={f} value={f}>
                {fontNames[f]}
              </option>
            ))}
          </select>
          <span className="flex items-center gap-1" role="group" aria-label={t.fontSize}>
            <button
              type="button"
              className={tool}
              aria-label={t.smallerText}
              disabled={s.fontSize <= 9}
              onClick={() => setStyle({fontSize: Math.max(9, s.fontSize - 1)})}
            >
              <Minus className="size-4" />
            </button>
            <span className="min-w-8 text-center text-sm" aria-live="polite">
              {s.fontSize}
            </span>
            <button
              type="button"
              className={tool}
              aria-label={t.biggerText}
              disabled={s.fontSize >= 22}
              onClick={() => setStyle({fontSize: Math.min(22, s.fontSize + 1)})}
            >
              <Plus className="size-4" />
            </button>
          </span>
          <select
            className={select}
            aria-label={t.spacing}
            value={spacing.reduce((a, b) => (Math.abs(b - s.lineHeight) < Math.abs(a - s.lineHeight) ? b : a))}
            onChange={e => setStyle({lineHeight: Number(e.target.value)})}
          >
            {spacing.map(v => (
              <option key={v} value={v}>
                {t.spacingValue(v)}
              </option>
            ))}
          </select>
          <select
            className={select}
            aria-label={t.margins}
            value={s.margins}
            onChange={e => setStyle({margins: e.target.value as ExamStyle['margins']})}
          >
            {(['narrow', 'normal', 'wide'] as const).map(m => (
              <option key={m} value={m}>
                {t.marginNames[m]}
              </option>
            ))}
          </select>
          <select
            className={select}
            aria-label={t.frame}
            value={s.frame}
            onChange={e => setStyle({frame: e.target.value as ExamStyle['frame']})}
          >
            {(['none', 'simple', 'double'] as const).map(m => (
              <option key={m} value={m}>
                {t.frameNames[m]}
              </option>
            ))}
          </select>
          <label className="flex items-center gap-1">
            <span>{t.frameColor}</span>
            <input
              type="color"
              className="h-8 w-9 cursor-pointer rounded border border-border bg-card"
              aria-label={t.frameColor}
              value={s.frameColor}
              onChange={e => setStyle({frameColor: e.target.value})}
            />
          </label>
        </div>
      </details>
      <p className="text-xs text-muted-foreground">{t.hint}</p>
    </div>
  );
}
