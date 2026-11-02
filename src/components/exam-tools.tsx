'use client';
import {useEffect, useRef, useState} from 'react';
import {
  AlertTriangle,
  BookOpen,
  ChevronDown,
  Code,
  FlaskConical,
  Grid3x3,
  PenLine,
  Quote,
  Shapes,
  Sigma,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import {ar} from '@/i18n/ar';
import {mathHtml} from '@/lib/exam-math';
import {
  figureTypes,
  islamicPhrases,
  symbolText,
  type ExamNode,
  type SymbolGroup,
  type TablePreset,
  type ExamTool,
  type FigureType,
  type SubjectKind,
} from '@/domain/exams';
import {figureDefaults, figureFields, figureNames} from './exam-figures';
import {QuranPicker} from './quran-picker';
import {memorizeText, surahSource} from '@/domain/quran';

const t = ar.examTools;
const btn =
  'flex min-h-9 items-center gap-1.5 rounded-lg border border-border bg-card px-2.5 text-xs font-semibold hover:bg-muted disabled:opacity-40';
const iconBtn =
  'grid size-8 shrink-0 place-items-center rounded-lg border border-border bg-card hover:bg-muted disabled:opacity-30';

// ---------- Equations ----------
// Each button puts a piece of LaTeX at the cursor; an empty {} gets the cursor so the teacher types inside it.
type Key = [label: string, latex: string];
const mathKeys: Key[] = [
  ['a/b', '\\frac{}{}'],
  ['√', '\\sqrt{}'],
  ['ⁿ√', '\\sqrt[]{}'],
  ['xⁿ', '^{}'],
  ['xₙ', '_{}'],
  ['|x|', '\\left|  \\right|'],
  ['Σ', '\\sum_{i=1}^{n} '],
  ['log', '\\log_{}'],
  ['lim', '\\lim_{x \\to } '],
  ['∫', '\\int_{}^{} \\, dx'],
  ['∠', '\\angle '],
  ['°', '^{\\circ}'],
  ['π', '\\pi '],
  ['θ', '\\theta '],
  ['∞', '\\infty '],
  ['±', '\\pm '],
  ['×', '\\times '],
  ['÷', '\\div '],
  ['≤', '\\le '],
  ['≥', '\\ge '],
  ['≠', '\\ne '],
  ['≈', '\\approx '],
  ['∈', '\\in '],
  ['∉', '\\notin '],
  ['⊂', '\\subset '],
  ['∪', '\\cup '],
  ['∩', '\\cap '],
  ['∅', '\\emptyset '],
  ['ℝ', '\\mathbb{R}'],
  ['ℕ', '\\mathbb{N}'],
  ['ℤ', '\\mathbb{Z}'],
  ['sin', '\\sin '],
  ['cos', '\\cos '],
  ['tan', '\\tan '],
  ['AB̅', '\\overline{}'],
  ['v⃗', '\\vec{}'],
  ['→', '\\to '],
  ['[ ]', '\\begin{bmatrix} a & b \\\\ c & d \\end{bmatrix}'],
];
const physicsKeys: Key[] = [
  ['a/b', '\\frac{}{}'],
  ['√', '\\sqrt{}'],
  ['xⁿ', '^{}'],
  ['xₙ', '_{}'],
  ['×10ⁿ', '\\times 10^{}'],
  ['Δ', '\\Delta '],
  ['θ', '\\theta '],
  ['α', '\\alpha '],
  ['ω', '\\omega '],
  ['λ', '\\lambda '],
  ['μ', '\\mu '],
  ['ρ', '\\rho '],
  ['Ω', '\\Omega '],
  ['°', '^{\\circ}'],
  ['v⃗', '\\vec{}'],
  ['وحدة', '\\,\\mathrm{}'],
  ['m/s²', '\\,\\mathrm{m/s^2}'],
  ['≈', '\\approx '],
  ['∝', '\\propto '],
  ['×', '\\times '],
  ['→', '\\to '],
  ['sin', '\\sin '],
  ['cos', '\\cos '],
  ['tan', '\\tan '],
];
const chemistryKeys: Key[] = [
  ['→', ' -> '],
  ['⇌', ' <=> '],
  ['↑ غاز', ' ^'],
  ['↓ راسب', ' v'],
  ['+', ' + '],
  ['(aq)', '(aq)'],
  ['(s)', '(s)'],
  ['(l)', '(l)'],
  ['(g)', '(g)'],
  ['²⁻', '^2-'],
  ['⁺', '^+'],
  ['⁻', '^-'],
  ['→ Δ', ' ->[\\Delta] '],
  ['·H₂O', '*5H2O'],
];
export function EquationDialog({
  mode,
  subject,
  onInsert,
  onClose,
}: {
  mode: 'math' | 'chem';
  subject: SubjectKind;
  onInsert: (text: string) => void;
  onClose: () => void;
}) {
  const [value, setValue] = useState('');
  const [display, setDisplay] = useState(false);
  const box = useRef<HTMLTextAreaElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = dialog.current;
    if (d && !d.open) d.showModal();
    box.current?.focus();
  }, []);
  const keys = mode === 'chem' ? chemistryKeys : subject === 'physics' ? physicsKeys : mathKeys;
  const latex = mode === 'chem' ? `\\ce{${value}}` : value;
  function put(piece: string) {
    const el = box.current;
    const start = el?.selectionStart ?? value.length,
      end = el?.selectionEnd ?? value.length;
    const next = value.slice(0, start) + piece + value.slice(end);
    setValue(next);
    // The cursor goes inside the first empty {} of what was inserted, otherwise after it.
    const hole = piece.indexOf('{}');
    const at = start + (hole >= 0 ? hole + 1 : piece.length);
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(at, at);
    });
  }
  // The equation goes into the text once the dialog has closed: while it is open the page behind it cannot take focus.
  const pending = useRef('');
  const done = () => {
    if (value.trim()) pending.current = display ? `$$${latex}$$` : ` $${latex}$ `;
    dialog.current?.close();
  };
  return (
    <dialog
      ref={dialog}
      onClose={() => {
        if (pending.current) onInsert(pending.current);
        onClose();
      }}
      aria-labelledby="eq-title"
      className="m-auto w-[min(560px,calc(100vw-2rem))] rounded-2xl border border-border bg-background p-0 text-foreground shadow-2xl backdrop:bg-black/30"
    >
      <div className="space-y-3 p-4">
        <div className="flex items-center justify-between gap-2">
          <h2 id="eq-title" className="font-bold">
            {mode === 'chem' ? t.chemTitle : t.eqTitle}
          </h2>
          <button type="button" className={iconBtn} aria-label={t.cancel} onClick={() => dialog.current?.close()}>
            <X className="size-4" />
          </button>
        </div>
        <p className="text-xs text-muted-foreground">{mode === 'chem' ? t.chemHint : t.eqHint}</p>
        <div className="flex flex-wrap gap-1" role="group" aria-label={mode === 'chem' ? t.chemTitle : t.eqTitle}>
          {keys.map(([label, piece]) => (
            <button
              key={label + piece}
              type="button"
              className="btn-secondary btn-sm min-w-9"
              dir="ltr"
              onClick={() => put(piece)}
            >
              {label}
            </button>
          ))}
        </div>
        <label className="field">
          <span className="text-xs">{mode === 'chem' ? t.chemInput : t.eqInput}</span>
          <textarea
            ref={box}
            dir="ltr"
            rows={2}
            className="control font-mono text-sm"
            value={value}
            onChange={e => setValue(e.target.value)}
            onKeyDown={e => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                done();
              }
            }}
          />
        </label>
        <div>
          <p className="mb-1 text-xs font-semibold">{t.preview}</p>
          <div
            className="min-h-14 overflow-x-auto rounded-xl border border-border bg-white p-3 text-center text-lg text-black"
            role="img"
            aria-label={t.preview}
            dangerouslySetInnerHTML={{__html: value.trim() ? mathHtml(latex, true) : ''}}
          />
        </div>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={display} onChange={e => setDisplay(e.target.checked)} />
          {t.display}
        </label>
        <div className="flex justify-end gap-2">
          <button type="button" className={btn} onClick={() => dialog.current?.close()}>
            {t.cancel}
          </button>
          <button
            type="button"
            className="flex min-h-9 items-center rounded-lg bg-primary px-4 text-sm font-bold text-primary-foreground disabled:opacity-40"
            disabled={!value.trim()}
            onClick={done}
          >
            {t.insert}
          </button>
        </div>
      </div>
    </dialog>
  );
}

// ---------- The tools of one question, branch or point ----------
const quoteIcons = {quran: BookOpen, hadith: Quote, poem: PenLine, box: Square, code: Code} as const;
export function NodeTools({
  node,
  level,
  tools,
  figures,
  label,
  update,
  onEquation,
  onInsert,
  sections = [],
  tables = [],
  symbols = [],
}: {
  node: ExamNode;
  level: number;
  tools: ExamTool[];
  figures: FigureType[];
  label: string;
  update: (patch: Partial<ExamNode>) => void;
  onEquation: (mode: 'math' | 'chem') => void;
  // Puts text at the cursor in the question text (ﷺ and the like).
  onInsert?: (text: string) => void;
  // Ready section headings for the paper's subject.
  sections?: string[];
  // Ready tables and hard-to-type characters for the paper's subject.
  tables?: TablePreset[];
  symbols?: SymbolGroup[];
}) {
  const has = (tool: ExamTool) => tools.includes(tool);
  const children = 'children' in node ? (node.children as ExamNode[]) : [];
  const quoteStyles = (['quran', 'hadith', 'poem', 'box', 'code'] as const).filter(has);
  const answerKinds = (['lines', 'space', 'grid'] as const).filter(k => k === 'lines' || has(k));
  const [mushaf, setMushaf] = useState(false);
  // Section heading and «new page» are used on few questions: kept folded until asked for (open when already set).
  const [more, setMore] = useState(() => !!(node.section || node.newPage));
  return (
    <div className="mt-2 space-y-2">
      <div className="flex flex-wrap items-center gap-1.5" role="toolbar" aria-label={`${t.title}: ${label}`}>
        {has('equation') && (
          <button type="button" className={btn} onClick={() => onEquation('math')}>
            <Sigma className="size-4" />
            {t.equation}
          </button>
        )}
        {has('chemistry') && (
          <button type="button" className={btn} onClick={() => onEquation('chem')}>
            <FlaskConical className="size-4" />
            {t.chemistry}
          </button>
        )}
        {has('table') && !node.table && (
          <button
            type="button"
            className={btn}
            onClick={() =>
              update({
                table: {
                  rows: [
                    ['', '', ''],
                    ['', '', ''],
                    ['', '', ''],
                  ],
                  header: true,
                  caption: '',
                },
              })
            }
          >
            <Grid3x3 className="size-4" />
            {t.table}
          </button>
        )}
        {has('table') &&
          !node.table &&
          tables.map(preset => (
            <button
              key={preset.name}
              type="button"
              className={`${btn} border-dashed`}
              aria-label={`${t.tablePresets}: ${preset.name}`}
              onClick={() => update({table: {rows: preset.rows.map(r => [...r]), header: true, caption: ''}})}
            >
              <Grid3x3 className="size-4" />
              {preset.name}
            </button>
          ))}
        {has('figure') && figures.length > 0 && !node.figure && (
          <button
            type="button"
            className={btn}
            onClick={() => update({figure: {type: figures[0], values: figureDefaults(figures[0])}})}
          >
            <Shapes className="size-4" />
            {t.figure}
          </button>
        )}
        {has('quran') && (
          <button type="button" className={btn} aria-expanded={mushaf} onClick={() => setMushaf(v => !v)}>
            <BookOpen className="size-4" />
            {t.quranPicker.open}
          </button>
        )}
        {!node.quote &&
          quoteStyles.map(style => {
            const Icon = quoteIcons[style];
            return (
              <button
                key={style}
                type="button"
                className={btn}
                onClick={() => update({quote: {style, text: '', source: '', start: 1}})}
              >
                <Icon className="size-4" />
                {t[style]}
              </button>
            );
          })}
        {node.lines > 0 && answerKinds.length > 1 && (
          <label className="flex items-center gap-1 text-xs">
            {t.answer}
            <select
              className="control control-sm !w-auto !py-1 text-xs"
              aria-label={`${t.answer}: ${label}`}
              value={node.answer}
              onChange={e => update({answer: e.target.value as ExamNode['answer']})}
            >
              {answerKinds.map(k => (
                <option key={k} value={k}>
                  {k === 'lines' ? t.answerLines : k === 'space' ? t.answerSpace : t.answerGrid}
                </option>
              ))}
            </select>
          </label>
        )}
        {level < 3 && children.length >= 2 && (
          <label className="flex items-center gap-1 text-xs">
            {t.choose}
            <input
              type="number"
              min={0}
              max={children.length - 1}
              className="control control-sm !w-14 !px-2 !py-1 text-xs"
              aria-label={`${t.choose}: ${label}`}
              value={node.choose}
              onChange={e =>
                update({choose: Math.max(0, Math.min(children.length - 1, Math.trunc(Number(e.target.value) || 0)))})
              }
            />
            {t.chooseOf}
          </label>
        )}
      </div>
      {mushaf && (
        <QuranPicker
          label={label}
          onClose={() => setMushaf(false)}
          onVerses={(verses, range) =>
            update({
              quote: {
                style: 'quran',
                text: verses.map(v => v.text).join('\n'),
                source: surahSource(range),
                start: range.from,
              },
            })
          }
          // The question asks for the verses; they become its model answer. Answer lines are the teacher's choice.
          onMemorize={(verses, range) =>
            update({
              text: memorizeText(verses),
              solution: `${verses.map(v => `${v.text} (${v.n.toLocaleString('ar-IQ')})`).join(' ')}\n${surahSource(range)}`,
            })
          }
        />
      )}
      {has('quran') && onInsert && (
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={`${t.phrases}: ${label}`}>
          <span className="text-xs text-muted-foreground">{t.phrases}</span>
          {islamicPhrases.map(p => (
            <button
              key={p}
              type="button"
              className={`${btn} font-[Amiri,serif]`}
              aria-label={`${t.insertPhrase} ${p}`}
              onClick={() => onInsert(p)}
            >
              {p}
            </button>
          ))}
        </div>
      )}
      {onInsert &&
        symbols.map(group => (
          <div
            key={group.name}
            className="flex flex-wrap items-center gap-1"
            role="group"
            aria-label={`${t.symbols} ${group.name}: ${label}`}
          >
            <span className="text-xs text-muted-foreground">{group.name}</span>
            {group.items.map(item => (
              <button
                key={item}
                type="button"
                className="min-h-8 min-w-8 rounded-lg border bg-background px-1.5 text-base leading-none hover:bg-muted"
                aria-label={t.symbolInsert(symbolText(item))}
                // Keeps the cursor in the question text while the button is pressed.
                onMouseDown={e => e.preventDefault()}
                onClick={() => onInsert(symbolText(item))}
              >
                {item}
              </button>
            ))}
          </div>
        ))}
      {level === 1 && (
        <button
          type="button"
          className="flex items-center gap-1 text-xs font-semibold text-muted-foreground hover:text-foreground"
          aria-expanded={more}
          onClick={() => setMore(v => !v)}
        >
          <ChevronDown className={`size-3.5 transition-transform ${more ? 'rotate-180' : ''}`} />
          {more ? t.lessOptions : t.moreOptions}
        </button>
      )}
      {level === 1 && more && (
        <label className="flex items-center gap-2 text-xs">
          <span className="shrink-0">{t.section}</span>
          <input
            className="control control-sm text-sm"
            aria-label={`${t.section}: ${label}`}
            placeholder={t.sectionPlaceholder}
            maxLength={80}
            value={node.section}
            onChange={e => update({section: e.target.value})}
          />
        </label>
      )}
      {level === 1 && more && !node.section.trim() && sections.length > 0 && (
        <div className="flex flex-wrap gap-1.5" role="group" aria-label={`${t.sectionPicks}: ${label}`}>
          {sections.map(name => (
            <button
              key={name}
              type="button"
              className="min-h-8 rounded-full border border-dashed border-primary/40 px-3 text-xs text-primary hover:bg-primary/10"
              onClick={() => update({section: name})}
            >
              {name}
            </button>
          ))}
        </div>
      )}
      {level === 1 && more && (
        <label className="flex items-center gap-2 text-xs">
          <input type="checkbox" checked={node.newPage ?? false} onChange={e => update({newPage: e.target.checked})} />
          {t.newPage}
        </label>
      )}
      <details
        className="rounded-xl border border-emerald-600/30 bg-emerald-50/60 p-2 dark:bg-emerald-950/30"
        open={!!node.solution}
      >
        <summary className="cursor-pointer text-xs font-semibold text-success">{t.solution}</summary>
        <textarea
          className="control mt-1.5 min-h-14 py-2 text-sm"
          aria-label={`${t.solution}: ${label}`}
          placeholder={t.solutionHint}
          maxLength={3000}
          value={node.solution ?? ''}
          onChange={e => update({solution: e.target.value})}
        />
      </details>
      {node.quote && <QuoteEditor node={node} label={label} update={update} />}
      {node.table && <TableEditor node={node} label={label} update={update} />}
      {node.figure && <FigureEditor node={node} label={label} figures={figures} update={update} />}
    </div>
  );
}
function Panel({title, onRemove, children}: {title: string; onRemove: () => void; children: React.ReactNode}) {
  return (
    <div className="rounded-xl border border-primary/25 bg-primary/5 p-2.5">
      <div className="mb-2 flex items-center justify-between gap-2">
        <b className="text-xs text-primary">{title}</b>
        <button type="button" className={iconBtn} aria-label={`${t.remove}: ${title}`} onClick={onRemove}>
          <Trash2 className="size-3.5" />
        </button>
      </div>
      {children}
    </div>
  );
}
function QuoteEditor({node, label, update}: {node: ExamNode; label: string; update: (p: Partial<ExamNode>) => void}) {
  const q = node.quote!;
  const area = useRef<HTMLTextAreaElement>(null);
  // Wraps the selected words in __…__ so the paper underlines them.
  const underline = () => {
    const el = area.current;
    if (!el || el.selectionStart === el.selectionEnd) return;
    const [a, b] = [el.selectionStart, el.selectionEnd];
    const picked = q.text.slice(a, b).trim();
    if (!picked) return;
    update({quote: {...q, text: `${q.text.slice(0, a)}__${picked}__${q.text.slice(b)}`}});
  };
  return (
    <Panel title={t[q.style]} onRemove={() => update({quote: null})}>
      {(q.style === 'quran' || q.style === 'hadith') && (
        <div className="mb-1.5 flex flex-wrap items-center gap-2">
          <button
            type="button"
            className={btn}
            // Keeps the selection in the text box while the button is pressed.
            onMouseDown={e => e.preventDefault()}
            onClick={underline}
          >
            <u>{t.underline}</u>
          </button>
          {q.style === 'quran' && (
            <label className="flex items-center gap-1 text-xs">
              {t.firstVerse}
              <input
                type="number"
                min={1}
                max={286}
                className="control control-sm !w-16 !px-2 !py-1 text-xs"
                aria-label={`${t.firstVerse}: ${label}`}
                value={q.start ?? 1}
                onChange={e =>
                  update({quote: {...q, start: Math.max(1, Math.min(286, Math.trunc(Number(e.target.value) || 1)))}})
                }
              />
            </label>
          )}
          <span className="text-xs text-muted-foreground">{t.underlineHint}</span>
        </div>
      )}
      <textarea
        ref={area}
        className={`control min-h-20 py-2 ${q.style === 'code' ? 'leading-6' : 'leading-8'}`}
        dir={q.style === 'code' ? 'ltr' : 'rtl'}
        spellCheck={q.style !== 'code'}
        style={
          q.style === 'quran'
            ? {fontFamily: "'Amiri Quran', 'Amiri', serif", fontSize: 18}
            : q.style === 'code'
              ? {fontFamily: "Consolas, 'Courier New', monospace", fontSize: 14, tabSize: 4}
              : undefined
        }
        onKeyDown={e => {
          // In code, Tab indents instead of leaving the box.
          if (q.style !== 'code' || e.key !== 'Tab' || e.shiftKey) return;
          e.preventDefault();
          const el = e.currentTarget;
          const [a, b] = [el.selectionStart, el.selectionEnd];
          update({quote: {...q, text: `${q.text.slice(0, a)}    ${q.text.slice(b)}`}});
          requestAnimationFrame(() => el.setSelectionRange(a + 4, a + 4));
        }}
        aria-label={`${t.quoteText[q.style]}: ${label}`}
        placeholder={t.quoteText[q.style]}
        maxLength={4000}
        value={q.text}
        onChange={e => update({quote: {...q, text: e.target.value}})}
      />
      <input
        className="control mt-1.5 !min-h-9 text-sm"
        aria-label={`${t.quoteSource[q.style]}: ${label}`}
        placeholder={t.quoteSource[q.style]}
        maxLength={150}
        value={q.source}
        onChange={e => update({quote: {...q, source: e.target.value}})}
      />
    </Panel>
  );
}
function TableEditor({node, label, update}: {node: ExamNode; label: string; update: (p: Partial<ExamNode>) => void}) {
  const table = node.table!;
  const set = (patch: Partial<typeof table>) => update({table: {...table, ...patch}});
  const cols = table.rows[0]?.length ?? 1;
  return (
    <Panel title={t.table} onRemove={() => update({table: null})}>
      <input
        className="control mb-1.5 !min-h-9 text-sm"
        aria-label={`${t.tableCaption}: ${label}`}
        placeholder={t.tableCaption}
        maxLength={120}
        value={table.caption}
        onChange={e => set({caption: e.target.value})}
      />
      <div className="overflow-x-auto">
        <table className="border-separate border-spacing-1">
          <tbody>
            {table.rows.map((row, r) => (
              <tr key={r}>
                {row.map((cell, c) => (
                  <td key={c}>
                    <input
                      className={`control !min-h-8 !w-28 !px-2 !py-1 text-sm ${r === 0 && table.header ? 'font-bold' : ''}`}
                      aria-label={`${t.cell(r + 1, c + 1)}: ${label}`}
                      maxLength={200}
                      value={cell}
                      onChange={e =>
                        set({
                          rows: table.rows.map((x, i) =>
                            i === r ? x.map((y, j) => (j === c ? e.target.value : y)) : x
                          ),
                        })
                      }
                    />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          className={btn}
          disabled={table.rows.length >= 12}
          onClick={() => set({rows: [...table.rows, Array(cols).fill('')]})}
        >
          {t.addRow}
        </button>
        <button
          type="button"
          className={btn}
          disabled={cols >= 8}
          onClick={() => set({rows: table.rows.map(x => [...x, ''])})}
        >
          {t.addCol}
        </button>
        <button
          type="button"
          className={btn}
          disabled={table.rows.length <= 1}
          onClick={() => set({rows: table.rows.slice(0, -1)})}
        >
          {t.removeRow}
        </button>
        <button
          type="button"
          className={btn}
          disabled={cols <= 1}
          onClick={() => set({rows: table.rows.map(x => x.slice(0, -1))})}
        >
          {t.removeCol}
        </button>
        <label className="flex items-center gap-1 text-xs">
          <input type="checkbox" checked={table.header} onChange={e => set({header: e.target.checked})} />
          {t.tableHeader}
        </label>
      </div>
      <p className="mt-1 text-[11px] text-muted-foreground">{t.tableHint}</p>
    </Panel>
  );
}
function FigureEditor({
  node,
  label,
  figures,
  update,
}: {
  node: ExamNode;
  label: string;
  figures: FigureType[];
  update: (p: Partial<ExamNode>) => void;
}) {
  const f = node.figure!;
  const choices = figures.includes(f.type) ? figures : [f.type, ...figures];
  return (
    <Panel title={`${t.figure}: ${figureNames[f.type]}`} onRemove={() => update({figure: null})}>
      <div className="grid gap-1.5 sm:grid-cols-2">
        <label className="field">
          <span className="text-xs">{t.figureType}</span>
          <select
            className="control control-sm text-sm"
            value={f.type}
            onChange={e => {
              const type = e.target.value as FigureType;
              update({figure: {type, values: figureDefaults(type)}});
            }}
          >
            {choices
              .filter(x => figureTypes.includes(x))
              .map(x => (
                <option key={x} value={x}>
                  {figureNames[x]}
                </option>
              ))}
          </select>
        </label>
        <label className="field">
          <span className="text-xs">{t.figureSize}</span>
          <select
            className="control control-sm text-sm"
            value={f.values.size ?? 'medium'}
            onChange={e => update({figure: {...f, values: {...f.values, size: e.target.value}}})}
          >
            <option value="small">{t.small}</option>
            <option value="medium">{t.medium}</option>
            <option value="large">{t.large}</option>
          </select>
        </label>
        {figureFields[f.type].map(field => (
          <label key={field.key} className="field">
            <span className="text-xs">{field.label}</span>
            <input
              className="control control-sm text-sm"
              aria-label={`${field.label}: ${label}`}
              maxLength={40}
              value={f.values[field.key] ?? ''}
              onChange={e => update({figure: {...f, values: {...f.values, [field.key]: e.target.value}}})}
            />
          </label>
        ))}
      </div>
    </Panel>
  );
}

// ---------- Checked before printing ----------
export function PrintCheck({
  warnings,
  onContinue,
  onClose,
}: {
  warnings: string[];
  onContinue: () => void;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = dialog.current;
    if (d && !d.open) d.showModal();
  }, []);
  return (
    <dialog
      ref={dialog}
      onClose={onClose}
      aria-labelledby="check-title"
      className="m-auto w-[min(480px,calc(100vw-2rem))] rounded-2xl border border-border bg-background p-0 text-foreground shadow-2xl backdrop:bg-black/30"
    >
      <div className="space-y-3 p-5">
        <h2 id="check-title" className="flex items-center gap-2 font-bold">
          <AlertTriangle className="size-5 text-amber-500" />
          {t.checkTitle}
        </h2>
        <ul className="list-disc space-y-1 ps-5 text-sm leading-7">
          {warnings.map(w => (
            <li key={w}>{w}</li>
          ))}
        </ul>
        <div className="flex justify-end gap-2">
          <button
            type="button"
            className="flex min-h-10 items-center rounded-xl bg-primary px-4 text-sm font-bold text-primary-foreground"
            onClick={() => dialog.current?.close()}
          >
            {t.backToEdit}
          </button>
          <button
            type="button"
            className="flex min-h-10 items-center rounded-xl border border-border bg-card px-4 text-sm"
            onClick={() => {
              dialog.current?.close();
              onContinue();
            }}
          >
            {t.printAnyway}
          </button>
        </div>
      </div>
    </dialog>
  );
}
