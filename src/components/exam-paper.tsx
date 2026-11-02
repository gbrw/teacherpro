'use client';
import 'katex/dist/katex.min.css';
import {Fragment, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode} from 'react';
import {createPortal} from 'react-dom';
import {richHtml} from '@/lib/rich-text';
import {isolate, textWithMath, withMath} from '@/lib/exam-math';
import {ExamFigure} from './exam-figures';
import {PaperEdit, PaperText, PictureTools, usePaperEdit, type PaperEditing} from './paper-edit';
import {ar} from '@/i18n/ar';
import {
  arabicNumber,
  blankMarks,
  branchLabel,
  chooseText,
  examNumber,
  paperDigits,
  paperInstruction,
  fontFamilies,
  marksText,
  nodeMarks,
  optionLabel,
  pointLabel,
  questionLabel,
  quoteSource,
  sectionMarks,
  underlineRuns,
  totalMarks,
  type ExamDocument,
  type ExamNode,
  type ExamStyle,
} from '@/domain/exams';

// The printable paper, laid out as real A4 pages (794 × 1123 px at 96 dpi). Every part of the paper is a block; the
// blocks are measured off screen, then placed page by page so that nothing is cut, a question's first line never ends
// a page alone, the closing line and the teacher's name sit at the bottom of the last page, and each page shows
// «الصفحة ١ من ٢» with «يتبع ←» when more follows. Inline styles keep the preview, PNG and PDF identical.
const PAGE = {w: 794, h: 1123};
const pagePadding = {narrow: 28, normal: 44, wide: 64};
const frames = {none: 'none', simple: '2px solid', double: '5px double'};
const frameWidth = {none: 0, simple: 2, double: 5};
const FOOTER = 26;
// breakBefore: the block starts a new page («صفحة جديدة» on a question).
type Block = {key: string; node: ReactNode; keepNext?: boolean; indent?: number; breakBefore?: boolean};

const html = (value: string) => ({__html: value});
function Editable({fallback, children}: {fallback: ReactNode; children: (edit: PaperEditing) => ReactNode}) {
  const edit = usePaperEdit();
  return <>{edit ? children(edit) : fallback}</>;
}
// The blank of a fill-in question, drawn where the teacher typed «...» or «___».
const blankLine = '<span style="display:inline-block;min-width:7em;border-bottom:1px solid #333">&nbsp;</span>';
type Lang = 'ar' | 'en';
const cellHtml = (text: string, lang: Lang) => textWithMath(text, lang).replace(blankMarks, blankLine);
const textHtml = (n: ExamNode, lang: Lang) => {
  let out = withMath(isolate(richHtml(n.text), lang));
  if (n.kind === 'blank' || n.kind === 'choice') out = out.replace(blankMarks, blankLine);
  return out;
};
const arabicDigits = arabicNumber;

function Body({n, style, label}: {n: ExamNode; style: ExamStyle; label: string}) {
  const edit = usePaperEdit();
  return (
    <span style={{whiteSpace: 'pre-wrap', flex: 1}}>
      {edit ? (
        <PaperText
          value={n.text}
          label={`${ar.paperEdit.textOf}: ${label}`}
          onChange={text => edit.node(n.id, {text})}
          style={{minWidth: '60%'}}
        />
      ) : (
        <span dangerouslySetInnerHTML={html(textHtml(n, style.language))} />
      )}
      {n.kind === 'truefalse' && (
        <span style={{whiteSpace: 'nowrap'}}>&nbsp;&nbsp;(&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;)</span>
      )}
      {n.kind === 'choice' && n.options.some(Boolean) && (
        <span
          style={{whiteSpace: 'nowrap', marginInlineStart: 8}}
          dangerouslySetInnerHTML={html(
            `( ${n.options
              .filter(Boolean)
              .map(o => cellHtml(o, style.language))
              .join(style.language === 'en' ? ' / ' : ' ، ')} )`
          )}
        />
      )}
      {(n.choose ?? 0) > 0 && 'children' in n && (
        <b style={{marginInlineStart: 6}}>{chooseText(n.choose, style, 'parts')}</b>
      )}
    </span>
  );
}
function Marks({value, style}: {value: number | null; style: ExamStyle}) {
  if (!style.showMarks || value === null) return null;
  return <b style={{whiteSpace: 'nowrap', marginInlineStart: 12}}>{marksText(value, style)}</b>;
}
function Line({
  label,
  n,
  marks,
  style,
  bold = true,
}: {
  label: string;
  n: ExamNode;
  marks: number | null;
  style: ExamStyle;
  bold?: boolean;
}) {
  return (
    <div style={{display: 'flex', gap: 6, alignItems: 'baseline'}}>
      {bold ? <b style={{whiteSpace: 'nowrap'}}>{label}</b> : <span style={{whiteSpace: 'nowrap'}}>{label}</span>}
      <Body n={n} style={style} label={label} />
      <Marks value={marks} style={style} />
    </div>
  );
}
function Quote({n, lang}: {n: ExamNode; lang: Lang}) {
  const q = n.quote;
  if (!q || !q.text.trim()) return null;
  const lines = q.text
    .split('\n')
    .map(l => l.trim())
    .filter(Boolean);
  const src = quoteSource(q.style, q.source);
  const source = src && <div style={{fontSize: '0.78em', marginTop: 2, fontFamily: fontFamilies.amiri}}>{src}</div>;
  // Words the teacher marked with __…__ are underlined (for «استخرج الحكم فيما تحته خط»).
  const marked = (text: string) =>
    underlineRuns(text).map((r, i) =>
      r.underline ? (
        <u key={i} style={{textUnderlineOffset: 6}}>
          {r.text}
        </u>
      ) : (
        <Fragment key={i}>{r.text}</Fragment>
      )
    );
  const start = q.start ?? 1;
  // Code keeps every space and line exactly as typed, left to right.
  if (q.style === 'code')
    return (
      <figure style={{margin: '8px 0'}} dir="ltr">
        {q.source.trim() && (
          <figcaption style={{fontSize: '0.75em', fontWeight: 700, marginBottom: 2}}>{q.source.trim()}</figcaption>
        )}
        <pre
          style={{
            margin: 0,
            padding: '6px 10px',
            border: '1px solid #9ca3af',
            borderRadius: 4,
            fontFamily: "Consolas, 'Courier New', monospace",
            fontSize: '0.86em',
            lineHeight: 1.5,
            whiteSpace: 'pre-wrap',
            overflowWrap: 'anywhere',
            textAlign: 'left',
          }}
        >
          {q.text.replace(/\s+$/, '')}
        </pre>
      </figure>
    );
  if (q.style === 'quran')
    return (
      <div style={{textAlign: 'center', margin: '8px 0'}}>
        <div style={{fontFamily: "'Amiri Quran', 'Amiri', serif", fontSize: '1.3em', lineHeight: 2.1}}>
          ﴿
          {lines.map((l, i) => (
            <Fragment key={i}>
              {marked(l)} {`۝${arabicDigits(start + i)}`}
              {i < lines.length - 1 ? ' ' : ''}
            </Fragment>
          ))}
          ﴾
        </div>
        {source}
      </div>
    );
  if (q.style === 'hadith')
    return (
      <div style={{textAlign: 'center', margin: '8px 0'}}>
        <div style={{fontFamily: fontFamilies.amiri, fontSize: '1.18em', fontWeight: 700, lineHeight: 1.9}}>
          «{marked(lines.join(' '))}»
        </div>
        {source}
      </div>
    );
  if (q.style === 'poem') {
    // Each line holds a verse as «صدر | عجز»; without the bar, every two lines make one verse.
    const verses = lines.some(l => l.includes('|'))
      ? lines.map(l => l.split('|').map(x => x.trim()))
      : lines.reduce<string[][]>((all, l, i) => (i % 2 ? (all[all.length - 1].push(l), all) : [...all, [l]]), []);
    return (
      <div
        style={{margin: '8px auto', maxWidth: '92%', fontFamily: fontFamilies.amiri, fontSize: '1.12em', lineHeight: 2}}
      >
        {verses.map((v, i) => (
          <div key={i} style={{display: 'grid', gridTemplateColumns: '1fr 1fr', columnGap: '3em'}}>
            <span style={{textAlign: 'center'}}>{v[0]}</span>
            <span style={{textAlign: 'center'}}>{v[1] ?? ''}</span>
          </div>
        ))}
        {source && <div style={{textAlign: 'center'}}>{source}</div>}
      </div>
    );
  }
  return (
    <div
      style={{
        border: '1px solid #333',
        borderRadius: 4,
        padding: '6px 12px',
        margin: '8px 0',
        textAlign: 'justify',
        whiteSpace: 'pre-wrap',
      }}
      dangerouslySetInnerHTML={html(cellHtml(q.text, lang))}
    />
  );
}
function Table({n, lang}: {n: ExamNode; lang: Lang}) {
  const t = n.table;
  if (!t) return null;
  const cell: CSSProperties = {border: '1px solid #333', padding: '3px 8px', textAlign: 'center', minWidth: 48};
  return (
    <div style={{margin: '8px 0', textAlign: 'center'}}>
      {t.caption && <div style={{fontWeight: 700, marginBottom: 4}}>{t.caption}</div>}
      <table style={{borderCollapse: 'collapse', margin: '0 auto'}}>
        <tbody>
          {t.rows.map((row, r) => (
            <tr key={r} style={r === 0 && t.header ? {background: '#f0f0f0', fontWeight: 700} : undefined}>
              {row.map((c, k) => (
                <td key={k} style={cell} dangerouslySetInnerHTML={html(cellHtml(c, lang))} />
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
function Extras({n, style}: {n: ExamNode; style: ExamStyle}) {
  if (n.kind === 'mcq' && n.options.some(Boolean)) {
    const long = n.options.some(o => o.length > 22);
    return (
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: long ? '1fr 1fr' : 'repeat(4, 1fr)',
          gap: '2px 16px',
          margin: '4px 1.6em',
        }}
      >
        {n.options.map((o, i) => (
          <span key={i}>
            {optionLabel(i, style)}) <span dangerouslySetInnerHTML={html(cellHtml(o, style.language))} />
          </span>
        ))}
      </div>
    );
  }
  if (n.kind === 'match' && n.pairs.some(p => p.a || p.b))
    return (
      <table style={{width: 'calc(100% - 3.2em)', margin: '6px 1.6em', borderCollapse: 'collapse'}}>
        <tbody>
          {n.pairs.map((p, i) => (
            <tr key={i}>
              <td style={{padding: '2px 8px', width: '50%'}}>
                {examNumber(i + 1, style)}- <span dangerouslySetInnerHTML={html(cellHtml(p.a, style.language))} />
              </td>
              <td style={{padding: '2px 8px'}}>
                {optionLabel(i, style)}- <span dangerouslySetInnerHTML={html(cellHtml(p.b, style.language))} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    );
  return null;
}
// The answer room: ruled lines, blank space, or a squared grid for drawing.
function Answer({n, style}: {n: ExamNode; style: ExamStyle}) {
  if (!n.lines) return null;
  const h = Math.round(style.fontSize * style.lineHeight * 1.5);
  if (n.answer === 'space') return <div aria-hidden="true" style={{height: h * n.lines}} />;
  if (n.answer === 'grid')
    return (
      <div
        aria-hidden="true"
        style={{
          height: h * n.lines,
          margin: '4px 0',
          border: '1px solid #9a9a9a',
          backgroundImage:
            'linear-gradient(#cfcfcf 1px, transparent 1px), linear-gradient(90deg, #cfcfcf 1px, transparent 1px)',
          backgroundSize: '18px 18px',
        }}
      />
    );
  return (
    <div aria-hidden="true">
      {Array.from({length: n.lines}, (_, i) => (
        <div key={i} style={{height: h, borderBottom: '1px dotted #8a8a8a'}} />
      ))}
    </div>
  );
}
// What follows a node's first line: quote, picture, table, drawing, choices and the answer room, one block each.
function parts(n: ExamNode, style: ExamStyle, key: string, indent: number, answers = false): Block[] {
  const out: Block[] = [];
  if (n.quote?.text.trim()) out.push({key: `${key}q`, indent, node: <Quote n={n} lang={style.language} />});
  if (n.image)
    out.push({
      key: `${key}i`,
      indent,
      node: <Picture n={n} />,
    });
  if (n.table) out.push({key: `${key}t`, indent, node: <Table n={n} lang={style.language} />});
  if (n.figure)
    out.push({
      key: `${key}f`,
      indent,
      node: (
        <div style={{textAlign: 'center', margin: '6px 0'}}>
          <ExamFigure type={n.figure.type} values={n.figure.values} />
        </div>
      ),
    });
  if ((n.kind === 'mcq' && n.options.some(Boolean)) || (n.kind === 'match' && n.pairs.some(p => p.a || p.b)))
    out.push({key: `${key}x`, indent, node: <Extras n={n} style={style} />});
  // The answer copy shows the model answer where the student would write.
  if (answers && n.solution?.trim()) {
    out.push({
      key: `${key}k`,
      indent,
      node: (
        <div
          style={{
            margin: '3px 1.6em 4px',
            padding: '3px 10px',
            borderInlineStart: '3px solid #15803d',
            background: '#f0fdf4',
            color: '#14532d',
            whiteSpace: 'pre-wrap',
          }}
          dangerouslySetInnerHTML={html(cellHtml(n.solution, style.language))}
        />
      ),
    });
    return out;
  }
  // Ruled lines are a block each, so a long answer room continues on the next page instead of leaving a gap.
  if (n.lines && n.answer === 'lines') {
    const h = Math.round(style.fontSize * style.lineHeight * 1.5);
    // A short answer room (up to six lines) stays together with its question.
    for (let i = 0; i < n.lines; i++)
      out.push({
        key: `${key}a${i}`,
        indent,
        keepNext: n.lines <= 6 && i < n.lines - 1,
        node: <div aria-hidden="true" style={{height: h, borderBottom: '1px dotted #8a8a8a'}} />,
      });
  } else if (n.lines) out.push({key: `${key}a`, indent, node: <Answer n={n} style={style} />});
  return out;
}
// A picture under a question; on the paper being edited a click on it shows its size and alignment tools.
function Picture({n}: {n: ExamNode}) {
  const edit = usePaperEdit();
  const chosen = edit?.selected === `${n.id}:image`;
  return (
    <div style={{textAlign: n.imageAlign ?? 'center', margin: '6px 0'}}>
      {edit && chosen && (
        <div>
          <PictureTools node={n} edit={edit} />
        </div>
      )}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={n.image}
        alt=""
        onClick={edit ? () => edit.select(chosen ? null : `${n.id}:image`) : undefined}
        style={{
          width: `${n.imageWidth}%`,
          maxHeight: 520,
          objectFit: 'contain',
          display: 'inline-block',
          ...(edit
            ? {cursor: 'pointer', outline: chosen ? '2px solid #0d9488' : '1px dashed #94a3b8', outlineOffset: 2}
            : {}),
        }}
      />
    </div>
  );
}
function blocksOf(doc: ExamDocument, s: ExamStyle, answers = false): Block[] {
  const h = doc.header;
  const total = totalMarks(doc);
  const zones = [h.right, h.center, h.left];
  const sides = ['right', 'center', 'left'] as const;
  const instruction = paperInstruction(doc, s);
  const out: Block[] = [];
  if (answers)
    out.push({
      key: 'key',
      node: (
        <div style={{textAlign: 'center', marginBottom: 6}}>
          <span style={{border: '2px solid #15803d', color: '#15803d', padding: '1px 14px', fontWeight: 700}}>
            {s.language === 'en' ? 'Answer key' : 'نموذج الإجابة'}
          </span>
        </div>
      ),
    });
  if (h.basmala)
    out.push({
      key: 'basmala',
      node: (
        <div
          style={{textAlign: 'center', fontFamily: fontFamilies.amiri, fontSize: s.fontSize * 1.15, marginBottom: 4}}
        >
          بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ
        </div>
      ),
    });
  out.push({
    key: 'head',
    node: (
      // Zones keep their physical place (right, center, left) on Arabic and English papers alike.
      <header
        dir="rtl"
        style={{display: 'grid', gridTemplateColumns: '1fr 1.2fr 1fr', gap: 12, alignItems: 'start', fontWeight: 600}}
      >
        {sides.map((side, i) => (
          <div
            key={side}
            dir="auto"
            style={{
              whiteSpace: 'pre-line',
              textAlign: side,
              fontSize: side === 'center' ? s.fontSize * 1.08 : s.fontSize * 0.92,
            }}
          >
            {h.logo && h.logoPosition === side && (
              <div>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={h.logo} alt="" style={{maxHeight: 72, maxWidth: 110, display: 'inline-block'}} />
              </div>
            )}
            <Editable fallback={<span dangerouslySetInnerHTML={html(richHtml(zones[i]))} />}>
              {edit => (
                <PaperText
                  rich={false}
                  block
                  value={zones[i]}
                  label={`${ar.paperEdit.header}: ${ar.paperEdit.zones[side]}`}
                  onChange={v => edit.header(side, v)}
                />
              )}
            </Editable>
          </div>
        ))}
      </header>
    ),
  });
  if (h.note || (s.showTotal && total > 0))
    out.push({
      key: 'note',
      node: (
        <div
          style={{
            display: 'flex',
            flexWrap: (h.noteAlign ?? 'right') === 'right' ? 'nowrap' : 'wrap',
            justifyContent: 'space-between',
            gap: 12,
            marginTop: 10,
            fontSize: s.fontSize * 0.92,
          }}
        >
          <span
            style={{
              whiteSpace: 'pre-line',
              ...((h.noteAlign ?? 'right') !== 'right' && {flexBasis: '100%', textAlign: h.noteAlign}),
            }}
          >
            <Editable
              fallback={<span dangerouslySetInnerHTML={html(withMath(isolate(richHtml(h.note), s.language)))} />}
            >
              {edit => <PaperText value={h.note} label={ar.paperEdit.note} onChange={v => edit.header('note', v)} />}
            </Editable>
          </span>
          {s.showTotal && total > 0 && (
            <b style={{marginInlineStart: 'auto'}}>
              {s.language === 'en' ? `Total: ${total} marks` : `الدرجة الكلية: ${examNumber(total, s)}`}
            </b>
          )}
        </div>
      ),
    });
  out.push({
    key: 'rule',
    node: <hr style={{border: 0, borderTop: `2px solid ${s.frameColor}`, margin: '10px 0 12px'}} />,
  });
  if (h.studentLine)
    out.push({
      key: 'student',
      node: (
        <div style={{display: 'flex', gap: 24, margin: '0 0 12px', fontWeight: 600}}>
          {(s.language === 'en' ? ['Name', 'Class'] : ['اسم الطالب', 'الشعبة']).map((label, i) => (
            <span key={label} style={{display: 'flex', flex: i === 0 ? 3 : 1, gap: 6, alignItems: 'baseline'}}>
              {label}:
              <span style={{flex: 1, borderBottom: '1px dotted #555', minHeight: '1em'}} />
            </span>
          ))}
        </div>
      ),
    });
  if (instruction)
    out.push({
      key: 'choose',
      node: (
        <div
          style={{
            border: '1px solid #222',
            padding: '4px 10px',
            textAlign: 'center',
            fontWeight: 700,
            margin: '0 0 12px',
            fontSize: s.fontSize * 0.95,
          }}
        >
          {instruction}
        </div>
      ),
    });
  doc.questions.forEach((q, qi) => {
    const framed = s.questionFrames;
    // «صفحة جديدة»: the question's first block (its section title, or the question itself) opens a page.
    const first = out.length;
    if (q.section.trim()) {
      const covers = doc.questions.slice(qi + 1).findIndex(x => x.section.trim());
      const many = (covers === -1 ? doc.questions.length - qi : covers + 1) > 1;
      const text = q.section.trim();
      out.push({
        key: `${q.id}s`,
        keepNext: true,
        node: (
          <div style={{display: 'flex', justifyContent: 'space-between', margin: '6px 0 4px', fontWeight: 700}}>
            <span style={{textDecoration: 'underline', textUnderlineOffset: 4}}>
              <Editable fallback={/[:：]$/.test(text) ? text : `${text}:`}>
                {edit => (
                  <PaperText
                    rich={false}
                    value={q.section}
                    label={`${ar.paperEdit.section}: ${questionLabel(qi, s)}`}
                    onChange={section => edit.node(q.id, {section: section.slice(0, 80)})}
                  />
                )}
              </Editable>
            </span>
            {/* English papers give a section its marks («Grammar (40 Marks)»); Arabic papers do not. */}
            {many && s.language === 'en' && <Marks value={sectionMarks(doc, qi) || null} style={s} />}
          </div>
        ),
      });
    }
    const after = parts(q, s, q.id, 0, answers);
    const hasMore = after.length > 0 || q.children.length > 0;
    out.push({
      key: q.id,
      keepNext: hasMore,
      node: (
        <div
          style={{
            marginTop: qi === 0 && !q.section ? 0 : 8,
            ...(framed ? {borderTop: `1px solid ${s.frameColor}`, paddingTop: 6} : {}),
          }}
        >
          <Line label={`${questionLabel(qi, s)}${s.questionSuffix}`} n={q} marks={q.marks ?? nodeMarks(q)} style={s} />
        </div>
      ),
    });
    if (q.newPage && qi > 0) out[first] = {...out[first], breakBefore: true};
    out.push(...after);
    q.children.forEach((b, bi) => {
      const sub = parts(b, s, b.id, 1, answers);
      out.push({
        key: b.id,
        indent: 1,
        keepNext: sub.length > 0 || b.children.length > 0,
        node: (
          <div style={{marginTop: 4}}>
            <Line
              label={`${branchLabel(bi, s)}${s.branchSuffix}`}
              n={b}
              marks={b.marks ?? (b.choose ? nodeMarks(b) : null)}
              style={s}
            />
          </div>
        ),
      });
      out.push(...sub);
      b.children.forEach((p, pi) => {
        const pp = parts(p, s, p.id, 2, answers);
        out.push({
          key: p.id,
          indent: 2,
          keepNext: pp.length > 0,
          node: (
            <div style={{marginTop: 2}}>
              <Line label={`${pointLabel(pi, s)}${s.pointSuffix}`} n={p} marks={p.marks} style={s} bold={false} />
            </div>
          ),
        });
        out.push(...pp);
      });
    });
    out.push({key: `${q.id}e`, node: <div style={{height: 6}} />});
  });
  return out;
}
// Places measured blocks on pages: a block that does not fit starts a new page, and a heading travels with what
// follows it (a section title with its question, a question's first line with its first part).
export function paginate(blocks: {height: number; keepNext?: boolean; breakBefore?: boolean}[], room: number) {
  const pages: number[][] = [[]];
  let used = 0;
  for (let i = 0; i < blocks.length; i++) {
    let chain = blocks[i].height;
    for (let j = i; blocks[j]?.keepNext && j + 1 < blocks.length; j++) chain += blocks[j + 1].height;
    const need = blocks[i].keepNext ? Math.min(chain, room) : blocks[i].height;
    if (used > 0 && (blocks[i].breakBefore || used + need > room)) {
      pages.push([]);
      used = 0;
    }
    pages[pages.length - 1].push(i);
    used += blocks[i].height;
  }
  return {pages, last: used};
}

export function ExamPaper({
  doc,
  id,
  digits = 'arab',
  gap = 0,
  answers = false,
  edit,
}: {
  // The visible paper while «تحرير على الورقة» is on; never the copy used for printing and files.
  edit?: PaperEditing;
  doc: ExamDocument;
  // The teacher's answer copy: model answers in place of the answer room.
  answers?: boolean;
  id?: string;
  digits?: 'arab' | 'latn';
  // Space between pages on screen; none for printing and files.
  gap?: number;
}) {
  const base = {...doc.style, digits: paperDigits(doc.style, digits)};
  // «اجعلها صفحة واحدة»: the type size is reduced (not below 9 px) until the paper fits one page.
  const [shrink, setShrink] = useState<{key: string; size: number} | null>(null);
  const key = `${JSON.stringify(doc).length}:${base.fontSize}:${base.fitOnePage}:${answers}`;
  const size = base.fitOnePage && shrink?.key === key ? shrink.size : base.fontSize;
  const s = {
    ...base,
    fontSize: size,
    lineHeight:
      base.fitOnePage && size < base.fontSize
        ? Math.max(1.25, base.lineHeight - (base.fontSize - size) * 0.04)
        : base.lineHeight,
  };
  const blocks = blocksOf(doc, s, answers);
  const end = doc.header.closing || doc.header.teacher || edit;
  const measure = useRef<HTMLDivElement>(null);
  const [layout, setLayout] = useState<{pages: number[][]; endPage: number} | null>(null);
  const pad = pagePadding[s.margins];
  const frame = s.frame === 'none' ? 0 : 18 + frameWidth[s.frame];
  const inner = {w: PAGE.w - pad * 2 - frame * 2, h: PAGE.h - pad * 2 - frame * 2 - (s.pageNumbers ? FOOTER : 0)};
  useLayoutEffect(() => {
    const box = measure.current;
    if (!box) return;
    const run = () => {
      const items = [...box.querySelectorAll<HTMLElement>(':scope > [data-block]')].map(
        el => el.getBoundingClientRect().height
      );
      const endHeight = box.querySelector<HTMLElement>(':scope > [data-end]')?.getBoundingClientRect().height ?? 0;
      const placed = paginate(
        items.map((height, i) => ({height, keepNext: blocks[i]?.keepNext, breakBefore: blocks[i]?.breakBefore})),
        inner.h
      );
      // The closing line goes to a new page when it no longer fits under the last question.
      const endPage = end && placed.last + endHeight > inner.h ? placed.pages.length : placed.pages.length - 1;
      const pages = endPage === placed.pages.length ? [...placed.pages, []] : placed.pages;
      if (base.fitOnePage && pages.length > 1 && size > 9) {
        const used = items.reduce((a, b) => a + b, 0) + endHeight;
        const next = Math.max(9, Math.min(size - 0.5, Math.floor(size * Math.sqrt(inner.h / used) * 2) / 2));
        setShrink({key, size: next});
        return;
      }
      setLayout(prev =>
        prev && JSON.stringify(prev.pages) === JSON.stringify(pages) && prev.endPage === endPage
          ? prev
          : {pages, endPage}
      );
    };
    run();
    // Fonts arriving later (Amiri, KaTeX) change heights: measure again.
    const ro = new ResizeObserver(run);
    ro.observe(box);
    void document.fonts?.ready.then(run);
    return () => ro.disconnect();
  });
  const pageCount = layout?.pages.length ?? 1;
  const font: CSSProperties = {
    fontFamily: fontFamilies[s.font],
    fontSize: s.fontSize,
    lineHeight: s.lineHeight,
    color: '#111',
  };
  const endBlock = end ? (
    <div
      data-end=""
      className="exam-end"
      style={{
        display: 'grid',
        gridTemplateColumns: '1fr 1.4fr 1fr',
        alignItems: 'end',
        gap: 8,
        paddingTop: 20,
        fontWeight: 700,
      }}
    >
      <span />
      {(['closing', 'teacher'] as const).map(key => (
        <span key={key} style={{textAlign: 'center', whiteSpace: 'pre-line'}}>
          <Editable fallback={doc.header[key]}>
            {edit => (
              <PaperText
                rich={false}
                value={doc.header[key]}
                label={ar.paperEdit[key]}
                onChange={v => edit.header(key, v.slice(0, key === 'closing' ? 300 : 200))}
              />
            )}
          </Editable>
        </span>
      ))}
    </div>
  ) : null;
  const blockView = (b: Block, attrs: Record<string, string> = {}) => (
    <div
      key={b.key}
      {...attrs}
      style={{display: 'flow-root', marginInlineStart: b.indent ? `${b.indent * 1.4}em` : undefined}}
    >
      {b.node}
    </div>
  );
  return (
    <>
      <PaperEdit.Provider value={edit ?? null}>
        <div
          data-digits="keep"
          id={id}
          className="exam-paper"
          dir={s.language === 'en' ? 'ltr' : 'rtl'}
          lang={s.language}
          style={{display: 'flex', flexDirection: 'column', gap, width: PAGE.w}}
        >
          {(layout?.pages ?? [blocks.map((_, i) => i)]).map((page, pi) => (
            <article
              key={pi}
              className="exam-page"
              aria-label={pageCount > 1 ? `الصفحة ${pi + 1}` : undefined}
              style={{
                ...font,
                width: PAGE.w,
                height: layout ? PAGE.h : undefined,
                minHeight: PAGE.h,
                padding: pad,
                background: '#fff',
                boxSizing: 'border-box',
                overflow: 'hidden',
                breakAfter: pi < pageCount - 1 ? 'page' : 'auto',
              }}
            >
              <div
                style={{
                  border: s.frame === 'none' ? 'none' : `${frames[s.frame]} ${s.frameColor}`,
                  padding: s.frame === 'none' ? 0 : 18,
                  height: '100%',
                  boxSizing: 'border-box',
                  display: 'flex',
                  flexDirection: 'column',
                }}
              >
                <div style={{flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0}}>
                  {page.map(i => blocks[i] && blockView(blocks[i]))}
                  {(layout ? layout.endPage === pi : true) && endBlock && (
                    <div style={{marginTop: 'auto'}}>{endBlock}</div>
                  )}
                </div>
                {s.pageNumbers && pageCount > 1 && (
                  <footer
                    style={{
                      height: FOOTER,
                      display: 'grid',
                      gridTemplateColumns: '1fr auto 1fr',
                      alignItems: 'end',
                      fontSize: s.fontSize * 0.82,
                      fontWeight: 600,
                    }}
                  >
                    <span />
                    <span>
                      {s.language === 'en'
                        ? `Page ${pi + 1} of ${pageCount}`
                        : `الصفحة ${examNumber(pi + 1, s)} من ${examNumber(pageCount, s)}`}
                    </span>
                    <span style={{textAlign: 'end'}}>
                      {pi < pageCount - 1 ? (s.language === 'en' ? 'P.T.O →' : 'يتبع ←') : ''}
                    </span>
                  </footer>
                )}
              </div>
            </article>
          ))}
        </div>
      </PaperEdit.Provider>
      {/* Off-screen copy at the page's text width, used only to measure each block. It lives at the end of the page
          (a portal), outside the preview and anything printed or saved. */}
      {typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={measure}
            aria-hidden="true"
            dir={s.language === 'en' ? 'ltr' : 'rtl'}
            style={{
              ...font,
              position: 'fixed',
              left: -20000,
              top: 0,
              width: inner.w,
              visibility: 'hidden',
              pointerEvents: 'none',
            }}
          >
            {blocks.map(b => (
              <Fragment key={b.key}>{blockView(b, {'data-block': ''})}</Fragment>
            ))}
            {endBlock}
          </div>,
          document.body
        )}
    </>
  );
}
