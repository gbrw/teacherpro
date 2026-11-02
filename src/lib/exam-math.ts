import katex from 'katex/dist/katex.mjs';
import 'katex/dist/contrib/mhchem.mjs';

// Equations in an exam: the teacher's text keeps them between dollar signs, $\frac{3}{4}$ inline and $$x^2-5x+6=0$$
// on a line of its own; chemistry is written with \ce{…} (H2SO4, SO4^2-, ->, <=>). KaTeX draws them from that text
// (it escapes everything and runs no links or HTML), and each one is kept left to right inside the Arabic line.
const decode = (s: string) =>
  s
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<[^>]+>/g, '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&');
// A paper is drawn again on every keystroke, with the same equations: each one is drawn by KaTeX once and kept
// (the output depends only on the text and the mode). Bounded so a long session cannot grow it without end.
const drawn = new Map<string, string>();
export function mathHtml(latex: string, display = false) {
  const key = (display ? 'D' : 'I') + latex;
  const hit = drawn.get(key);
  if (hit !== undefined) return hit;
  const html = draw(latex, display);
  if (drawn.size >= 2000) drawn.delete(drawn.keys().next().value!);
  drawn.set(key, html);
  return html;
}
function draw(latex: string, display: boolean) {
  const html = katex.renderToString(latex, {
    displayMode: display,
    throwOnError: false,
    strict: 'ignore',
    trust: false,
    output: 'html',
  });
  return display
    ? `<span class="exam-math-block" dir="ltr">${html}</span>`
    : `<span class="exam-math" dir="ltr">${html}</span>`;
}
// Replaces $…$ and $$…$$ in already cleaned HTML (see rich-text.ts); \$ stays a dollar sign.
export function withMath(html: string) {
  if (!html.includes('$')) return html;
  return html
    .replace(/\\\$/g, '\u0000')
    .replace(/\$\$([\s\S]+?)\$\$/g, (_, tex: string) => mathHtml(decode(tex), true))
    .replace(/\$([^$]+?)\$/g, (_, tex: string) => mathHtml(decode(tex)))
    .replace(/\u0000/g, '$');
}
// Plain text (table cells, options): escaped first, then the same equations.
export const textWithMath = (text: string, language: 'ar' | 'en' = 'ar') =>
  withMath(isolate(text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'), language));

// Mixed languages: in an Arabic paper a run of Latin letters, digits and units («25 °C», «+4», «Ba = 137») keeps its
// own left-to-right order; in an English paper an Arabic phrase, with its brackets, keeps its right-to-left order.
// Only text between tags is touched, never equations ($…$) or entities; brackets stay outside Latin runs so they
// mirror with the Arabic around them.
const latinRun = /[A-Za-z0-9+−-](?:[A-Za-z0-9 .,+\-−×÷=/^°%²³⁻⁺·]*[A-Za-z0-9°%²³])?/g;
const arabicRun = /\(?[؀-ۿ](?:[؀-ۿً-ٟ\s،؛.,:]*[؀-ۿ])?\)?[.؟?]?/g;
export function isolate(html: string, language: 'ar' | 'en') {
  return html
    .split(/(<[^>]*>|\$\$[\s\S]+?\$\$|\$[^$]+?\$|&[#a-z0-9]+;)/i)
    .map((part, i) => {
      if (i % 2 === 1 || !part) return part;
      return language === 'ar'
        ? part.replace(latinRun, run =>
            /[A-Za-z0-9]/.test(run) && /[A-Za-z+−\-°%]/.test(run) ? `<bdi dir="ltr">${run}</bdi>` : run
          )
        : part.replace(arabicRun, run => `<bdi dir="rtl">${run}</bdi>`);
    })
    .join('');
}
