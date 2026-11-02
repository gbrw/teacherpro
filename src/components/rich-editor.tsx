'use client';
import {useEffect, useLayoutEffect, useRef, useState} from 'react';
import {Bold, Italic, RemoveFormatting, Underline} from 'lucide-react';
import {ar} from '@/i18n/ar';
import {fromEditor, richHtml} from '@/lib/rich-text';

const t = ar.richText;
export const textColors = ['#111827', '#c00000', '#1d4ed8', '#15803d', '#c2410c', '#7e22ce'];
const sizes = [
  ['0.85em', t.small],
  ['1em', t.normal],
  ['1.25em', t.large],
  ['1.5em', t.larger],
] as const;
// A text box with formatting, like a word processor: select a word or a line and press B, I, U, a colour or a size;
// with nothing selected the whole text is formatted. What it keeps is cleaned (see rich-text.ts).
export function RichEditor({
  value,
  onChange,
  label,
  placeholder,
  dir = 'rtl',
  onImage,
  className = 'min-h-20',
  insertRef,
  contextual = false,
}: {
  value: string;
  onChange: (value: string) => void;
  label: string;
  placeholder?: string;
  dir?: 'rtl' | 'ltr';
  onImage?: (file: File) => void;
  className?: string;
  // Lets a tool outside the box (the equation dialog) put text where the cursor was.
  insertRef?: React.RefObject<((text: string) => void) | null>;
  // The tools show only while the teacher is in the box, under the text (so the text does not move when they appear).
  contextual?: boolean;
}) {
  const box = useRef<HTMLDivElement>(null);
  const filled = useRef(false);
  const saved = useRef<Range | null>(null);
  // The box is filled from outside only when the stored text changed elsewhere (undo, a template), so typing never
  // moves the cursor.
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    if (filled.current && fromEditor(el.innerHTML) === value) return;
    el.innerHTML = richHtml(value);
    filled.current = true;
  }, [value]);
  // Toolbar buttons and the colour/size pickers take focus away; the selection is remembered and put back.
  useEffect(() => {
    const keep = () => {
      const sel = window.getSelection();
      if (sel?.rangeCount && box.current?.contains(sel.anchorNode)) saved.current = sel.getRangeAt(0).cloneRange();
    };
    document.addEventListener('selectionchange', keep);
    return () => document.removeEventListener('selectionchange', keep);
  }, []);
  useEffect(() => {
    if (!insertRef) return;
    insertRef.current = (text: string) => {
      const el = box.current;
      if (!el) return;
      el.focus();
      const sel = window.getSelection();
      if (sel && saved.current && el.contains(saved.current.commonAncestorContainer)) {
        sel.removeAllRanges();
        sel.addRange(saved.current);
      } else if (sel) {
        // No cursor in the box yet: at the end of the text.
        const range = document.createRange();
        range.selectNodeContents(el);
        range.collapse(false);
        sel.removeAllRanges();
        sel.addRange(range);
      }
      const before = el.innerHTML;
      document.execCommand('insertText', false, text);
      // A browser that refuses the command still gets the text, at the end.
      const next = el.innerHTML === before ? `${value}${text}` : fromEditor(el.innerHTML);
      if (next !== value) onChange(next);
    };
    return () => {
      insertRef.current = null;
    };
  });
  function emit() {
    const el = box.current;
    if (!el) return;
    const next = fromEditor(el.innerHTML);
    if (next !== value) onChange(next);
  }
  function apply(run: () => void) {
    const el = box.current;
    if (!el) return;
    el.focus();
    const sel = window.getSelection();
    if (!sel) return;
    if (saved.current && el.contains(saved.current.commonAncestorContainer)) {
      sel.removeAllRanges();
      sel.addRange(saved.current);
    }
    // Nothing selected: the whole text.
    const whole = !sel.rangeCount || sel.isCollapsed || !el.contains(sel.anchorNode);
    if (whole) {
      const range = document.createRange();
      range.selectNodeContents(el);
      sel.removeAllRanges();
      sel.addRange(range);
    }
    run();
    if (whole) sel.collapseToEnd();
    emit();
  }
  const command = (name: string, arg?: string) =>
    apply(() => {
      // Bold, italic and underline as <b>, <i>, <u>; a colour as a styled span (the only styles that are kept).
      document.execCommand('styleWithCSS', false, name === 'foreColor' ? 'true' : 'false');
      document.execCommand(name, false, arg);
    });
  const size = (em: string) =>
    apply(() => {
      const el = box.current!;
      document.execCommand('styleWithCSS', false, 'false');
      document.execCommand('fontSize', false, '7');
      el.querySelectorAll('font[size="7"], span[style*="xxx-large"]').forEach(node => {
        const span = document.createElement('span');
        span.style.fontSize = em;
        span.innerHTML = node.innerHTML;
        node.replaceWith(span);
      });
    });
  const clear = () =>
    apply(() => {
      document.execCommand('removeFormat');
      box.current?.querySelectorAll('span, b, i, u, font').forEach(s => s.replaceWith(...s.childNodes));
    });
  // With contextual tools: shown while the focus is in the box or its tools. Hidden only once the press that took the
  // focus away is over, so the page does not move under the pointer between pressing and releasing (the click would
  // land on something else).
  const wrap = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(false);
  const pressed = useRef(false);
  useEffect(() => {
    if (!contextual) return;
    const down = (e: PointerEvent) => (pressed.current = e.pointerType === 'mouse' || e.pointerType === 'pen');
    window.addEventListener('pointerdown', down, true);
    return () => window.removeEventListener('pointerdown', down, true);
  }, [contextual]);
  const settle = () => {
    const check = () => setTimeout(() => setActive(!!wrap.current?.contains(document.activeElement)), 0);
    if (!pressed.current) return check();
    window.addEventListener(
      'pointerup',
      () => {
        pressed.current = false;
        check();
      },
      {once: true}
    );
  };
  const tool = 'grid size-9 shrink-0 place-items-center rounded-lg border border-border bg-card hover:bg-muted';
  // Pressing a tool must not take the selection out of the text.
  const hold = (e: React.MouseEvent) => e.preventDefault();
  return (
    <div
      ref={wrap}
      className={`rounded-xl border border-input bg-background focus-within:ring-2 focus-within:ring-ring ${contextual ? 'flex flex-col' : ''}`}
      onFocus={contextual ? () => setActive(true) : undefined}
      onBlur={contextual ? settle : undefined}
    >
      <div
        hidden={contextual && !active}
        className={
          contextual
            ? 'order-last flex flex-wrap items-center gap-1 border-t border-border p-1.5 [&[hidden]]:hidden'
            : 'flex flex-wrap items-center gap-1 border-b border-border p-1.5'
        }
        role="toolbar"
        aria-label={t.toolbar}
      >
        <button
          type="button"
          className={tool}
          aria-label={t.bold}
          title={t.bold}
          onMouseDown={hold}
          onClick={() => command('bold')}
        >
          <Bold className="size-4" />
        </button>
        <button
          type="button"
          className={tool}
          aria-label={t.italic}
          title={t.italic}
          onMouseDown={hold}
          onClick={() => command('italic')}
        >
          <Italic className="size-4" />
        </button>
        <button
          type="button"
          className={tool}
          aria-label={t.underline}
          title={t.underline}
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
            aria-label={`${t.color} ${c}`}
            title={t.color}
            onMouseDown={hold}
            onClick={() => command('foreColor', c)}
          />
        ))}
        <label
          className="relative size-7 shrink-0 cursor-pointer overflow-hidden rounded-full border border-border bg-[conic-gradient(red,yellow,lime,cyan,blue,magenta,red)]"
          title={t.otherColor}
        >
          <span className="sr-only">{t.otherColor}</span>
          <input
            type="color"
            className="absolute inset-0 cursor-pointer opacity-0"
            onChange={e => command('foreColor', e.target.value)}
          />
        </label>
        <span className="mx-0.5 h-6 w-px bg-border" aria-hidden="true" />
        <select
          className="h-9 rounded-lg border border-border bg-card px-2 text-sm"
          aria-label={t.size}
          value=""
          onChange={e => e.target.value && size(e.target.value)}
        >
          <option value="">{t.size}</option>
          {sizes.map(([em, name]) => (
            <option key={em} value={em}>
              {name}
            </option>
          ))}
        </select>
        <button type="button" className={tool} aria-label={t.clear} title={t.clear} onMouseDown={hold} onClick={clear}>
          <RemoveFormatting className="size-4" />
        </button>
      </div>
      <div
        ref={box}
        role="textbox"
        aria-multiline="true"
        aria-label={label}
        contentEditable
        suppressContentEditableWarning
        dir={dir}
        data-placeholder={placeholder}
        className={`rich-editor px-3 py-2 text-base leading-7 outline-none ${className}`}
        onInput={emit}
        onBlur={emit}
        onPaste={e => {
          const file = [...e.clipboardData.files].find(f => f.type.startsWith('image/'));
          e.preventDefault();
          if (file && onImage) return onImage(file);
          // Pasted text arrives without outside styles.
          document.execCommand('insertText', false, e.clipboardData.getData('text/plain'));
        }}
      />
    </div>
  );
}
