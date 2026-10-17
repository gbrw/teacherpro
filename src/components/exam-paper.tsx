import {richHtml} from '@/lib/rich-text';
import type {CSSProperties} from 'react';
import {
  blankMarks,
  branchLabel,
  examNumber,
  paperDigits,
  fontFamilies,
  marksText,
  nodeMarks,
  optionLabel,
  pointLabel,
  questionLabel,
  totalMarks,
  type ExamDocument,
  type ExamNode,
  type ExamStyle,
} from '@/domain/exams';

// The printable A4 sheet (794 × 1123 px at 96 dpi). Inline styles keep the preview, PNG and PDF identical and
// independent of the app theme. Elements marked `exam-cut` are where a PDF page may break.
const pagePadding = {narrow: 28, normal: 44, wide: 64};
const frames = {none: 'none', simple: '2px solid', double: '5px double'};

function Lines({count, style}: {count: number; style: ExamStyle}) {
  if (!count) return null;
  const h = Math.round(style.fontSize * style.lineHeight * 1.5);
  return (
    <div className="exam-cut" aria-hidden="true">
      {Array.from({length: count}, (_, i) => (
        <div key={i} style={{height: h, borderBottom: '1px dotted #8a8a8a'}} />
      ))}
    </div>
  );
}

// The blank of a fill-in question, drawn where the teacher typed «...» or «___».
const blankLine = '<span style="display:inline-block;min-width:7em;border-bottom:1px solid #333">&nbsp;</span>';
function Body({n}: {n: ExamNode}) {
  const textStyle: CSSProperties = {whiteSpace: 'pre-wrap', flex: 1};
  // Formatted text is cleaned in richHtml (only bold, italic, underline, colour and size survive).
  let html = richHtml(n.text);
  if (n.kind === 'blank') html = html.replace(blankMarks, blankLine);
  return (
    <>
      <span style={textStyle}>
        <span dangerouslySetInnerHTML={{__html: html}} />
        {n.kind === 'truefalse' && (
          <span style={{whiteSpace: 'nowrap'}}>&nbsp;&nbsp;(&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;)</span>
        )}
      </span>
    </>
  );
}

function Extras({n, style}: {n: ExamNode; style: ExamStyle}) {
  if (n.kind === 'mcq' && n.options.some(Boolean)) {
    const long = n.options.some(o => o.length > 22);
    return (
      <div
        className="exam-cut"
        style={{
          display: 'grid',
          gridTemplateColumns: long ? '1fr 1fr' : 'repeat(4, 1fr)',
          gap: '2px 16px',
          margin: '4px 1.6em',
        }}
      >
        {n.options.map((o, i) => (
          <span key={i}>
            {optionLabel(i, style)}) {o}
          </span>
        ))}
      </div>
    );
  }
  if (n.kind === 'match' && n.pairs.some(p => p.a || p.b))
    return (
      <table
        className="exam-cut"
        style={{width: 'calc(100% - 3.2em)', margin: '6px 1.6em', borderCollapse: 'collapse'}}
      >
        <tbody>
          {n.pairs.map((p, i) => (
            <tr key={i}>
              <td style={{padding: '2px 8px', width: '50%'}}>
                {examNumber(i + 1, style)}- {p.a}
              </td>
              <td style={{padding: '2px 8px'}}>
                {optionLabel(i, style)}- {p.b}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    );
  return null;
}

// An attached picture, centred under the text at the chosen width.
function Picture({n}: {n: ExamNode}) {
  if (!n.image) return null;
  return (
    <div className="exam-cut" style={{textAlign: 'center', margin: '6px 0'}}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={n.image}
        alt=""
        style={{width: `${n.imageWidth}%`, maxHeight: 520, objectFit: 'contain', display: 'inline-block'}}
      />
    </div>
  );
}
function Marks({n, style}: {n: ExamNode; style: ExamStyle}) {
  const m = n.marks;
  if (!style.showMarks || m === null) return null;
  return <b style={{whiteSpace: 'nowrap', marginInlineStart: 12}}>{marksText(m, style)}</b>;
}

export function ExamPaper({doc, id, digits = 'arab'}: {doc: ExamDocument; id?: string; digits?: 'arab' | 'latn'}) {
  const s = {...doc.style, digits: paperDigits(doc.style, digits)},
    h = doc.header;
  const total = totalMarks(doc);
  const zones = [h.right, h.center, h.left];
  const sides = ['right', 'center', 'left'] as const;
  return (
    <article
      data-digits="keep"
      id={id}
      className="exam-paper"
      dir={s.language === 'en' ? 'ltr' : 'rtl'}
      lang={s.language}
      style={{
        width: 794,
        minHeight: 1123,
        padding: pagePadding[s.margins],
        background: '#fff',
        color: '#111',
        fontFamily: fontFamilies[s.font],
        fontSize: s.fontSize,
        lineHeight: s.lineHeight,
        boxSizing: 'border-box',
      }}
    >
      <div
        style={{
          border: s.frame === 'none' ? 'none' : `${frames[s.frame]} ${s.frameColor}`,
          padding: s.frame === 'none' ? 0 : 18,
          minHeight: 1123 - pagePadding[s.margins] * 2,
          boxSizing: 'border-box',
          // The closing line sits at the bottom of the page even when the questions are short.
          display: 'flex',
          flexDirection: 'column',
        }}
      >
        {/* Zones keep their physical place (right, center, left) on Arabic and English papers alike. */}
        <header
          className="exam-cut"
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
              {zones[i]}
            </div>
          ))}
        </header>
        {(h.note || (s.showTotal && total > 0)) && (
          <div
            className="exam-cut"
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
                // Centred or left: the note takes its own line, aligned as chosen.
                ...((h.noteAlign ?? 'right') !== 'right' && {flexBasis: '100%', textAlign: h.noteAlign}),
              }}
              dangerouslySetInnerHTML={{__html: richHtml(h.note)}}
            />
            {s.showTotal && total > 0 && (
              <b style={{marginInlineStart: 'auto'}}>
                {s.language === 'en' ? `Total: ${total} marks` : `الدرجة الكلية: ${examNumber(total, s)}`}
              </b>
            )}
          </div>
        )}
        <hr style={{border: 0, borderTop: `2px solid ${s.frameColor}`, margin: '10px 0 14px'}} />
        {doc.questions.map((q, qi) => (
          <section
            key={q.id}
            className="exam-cut"
            style={{
              marginBottom: 14,
              ...(s.questionFrames ? {border: `1px solid ${s.frameColor}`, borderRadius: 6, padding: '8px 12px'} : {}),
            }}
          >
            <div style={{display: 'flex', gap: 6, alignItems: 'baseline'}}>
              <b style={{whiteSpace: 'nowrap'}}>
                {questionLabel(qi, s)}
                {s.questionSuffix}
              </b>
              <Body n={q} />
              {s.showMarks && q.marks === null && nodeMarks(q) !== null ? (
                <b style={{whiteSpace: 'nowrap', marginInlineStart: 12}}>{marksText(nodeMarks(q)!, s)}</b>
              ) : (
                <Marks n={q} style={s} />
              )}
            </div>
            <Picture n={q} />
            <Extras n={q} style={s} />
            <Lines count={q.lines} style={s} />
            {q.children.map((b, bi) => (
              <div key={b.id} className="exam-cut" style={{marginInlineStart: '1.4em', marginTop: 4}}>
                <div style={{display: 'flex', gap: 6, alignItems: 'baseline'}}>
                  <b>
                    {branchLabel(bi, s)}
                    {s.branchSuffix}
                  </b>
                  <Body n={b} />
                  <Marks n={b} style={s} />
                </div>
                <Picture n={b} />
                <Extras n={b} style={s} />
                <Lines count={b.lines} style={s} />
                {b.children.map((p, pi) => (
                  <div key={p.id} className="exam-cut" style={{marginInlineStart: '1.4em', marginTop: 2}}>
                    <div style={{display: 'flex', gap: 6, alignItems: 'baseline'}}>
                      <span>
                        {pointLabel(pi, s)}
                        {s.pointSuffix}
                      </span>
                      <Body n={p} />
                      <Marks n={p} style={s} />
                    </div>
                    <Picture n={p} />
                    <Extras n={p} style={s} />
                    <Lines count={p.lines} style={s} />
                  </div>
                ))}
              </div>
            ))}
          </section>
        ))}
        {h.closing && (
          <p
            className="exam-cut exam-end"
            style={{textAlign: 'center', fontWeight: 700, marginTop: 'auto', paddingTop: 24, whiteSpace: 'pre-line'}}
          >
            {h.closing}
          </p>
        )}
      </div>
    </article>
  );
}
