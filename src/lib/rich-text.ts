// Formatted text for exam papers: bold, italic, underline, colour and size, on the whole text or on part of it.
// It is stored as a tiny subset of HTML and always cleaned here, on save and on display: only <b>, <i>, <u>, <br>
// and <span> with a colour or a font size survive; every other tag, attribute or script is dropped and stray
// characters are escaped. Text written before formatting existed (plain text) is shown exactly as before.

const allowedColor = /^(#[0-9a-f]{3,8}|rgb\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}\s*\))$/i;
const allowedSize = /^(0?\.\d+|[1-3](\.\d+)?)em$/;
const escape = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
// Entities are kept as written when they are well formed; a lone "&" is escaped.
const keepEntities = (s: string) =>
  s
    .replace(/&(?!(?:[a-z]+|#\d{1,6}|#x[0-9a-f]{1,6});)/gi, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');

export const isRich = (text: string) => /<(?:b|i|u|br|span|div|p|strong|em|font)\b[^>]*>/i.test(text);

function cleanStyle(style: string) {
  const out: string[] = [];
  for (const part of style.split(';')) {
    const [rawKey, ...rest] = part.split(':');
    const key = rawKey?.trim().toLowerCase();
    const value = rest.join(':').trim().toLowerCase();
    if (key === 'color' && allowedColor.test(value)) out.push(`color:${value}`);
    if (key === 'font-size' && allowedSize.test(value)) out.push(`font-size:${value}`);
  }
  return out.join(';');
}

// Cleans editor output into the stored form. Works without a DOM (server and tests).
export function sanitizeRich(input: string): string {
  let out = '';
  const open: string[] = [];
  const re = /<\/?([a-z0-9]+)([^>]*)>|([^<]+)|(<)/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(input))) {
    if (m[3] !== undefined) {
      out += keepEntities(m[3]);
      continue;
    }
    if (m[4] !== undefined) {
      out += '&lt;';
      continue;
    }
    const closing = m[0].startsWith('</');
    let tag = m[1].toLowerCase();
    const attrs = m[2] ?? '';
    tag = tag === 'strong' ? 'b' : tag === 'em' ? 'i' : tag;
    // A new line typed in the editor arrives as a block (<div>, <p>): kept as a line break.
    if (tag === 'div' || tag === 'p') {
      if (closing) continue;
      if (out && !out.endsWith('<br>')) out += '<br>';
      continue;
    }
    if (tag === 'br') {
      out += '<br>';
      continue;
    }
    if (tag === 'b' || tag === 'i' || tag === 'u') {
      if (closing) {
        const at = open.lastIndexOf(tag);
        if (at < 0) continue;
        while (open.length > at) out += `</${open.pop()}>`;
      } else {
        out += `<${tag}>`;
        open.push(tag);
        // A colour or size the browser put on the tag itself (<b style="color:…">) moves into a span inside it.
        const style = /style\s*=\s*"([^"]*)"|style\s*=\s*'([^']*)'/i.exec(attrs);
        const css = style ? cleanStyle(style[1] ?? style[2] ?? '') : '';
        if (css) {
          out += `<span style="${css}">`;
          open.push('span');
        }
      }
      continue;
    }
    if (tag === 'span' || tag === 'font') {
      if (closing) {
        const at = open.lastIndexOf('span');
        if (at < 0) continue;
        while (open.length > at) out += `</${open.pop()}>`;
        continue;
      }
      const style = /style\s*=\s*"([^"]*)"|style\s*=\s*'([^']*)'/i.exec(attrs);
      const color = tag === 'font' ? /color\s*=\s*"?([^"\s>]+)/i.exec(attrs)?.[1] : undefined;
      const css = cleanStyle(`${style?.[1] ?? style?.[2] ?? ''};${color ? `color:${color}` : ''}`);
      out += css ? `<span style="${css}">` : '<span>';
      open.push('span');
      // Some browsers write bold, italic or underline as styles; they become the plain tags.
      const raw = (style?.[1] ?? style?.[2] ?? '').toLowerCase();
      for (const [test, wrap] of [
        [/font-weight\s*:\s*(bold|[6-9]00)/, 'b'],
        [/font-style\s*:\s*italic/, 'i'],
        [/text-decoration[a-z-]*\s*:[^;]*underline/, 'u'],
      ] as const)
        if (test.test(raw)) {
          out += `<${wrap}>`;
          open.push(wrap);
        }
    }
    // Any other tag is dropped; its text is kept.
  }
  while (open.length) out += `</${open.pop()}>`;
  return out.replace(/(<br>)+$/, '');
}

// What the paper shows: cleaned formatting, or plain text with its line breaks.
export const richHtml = (text: string) => (isRich(text) ? sanitizeRich(text) : escape(text).replace(/\n/g, '<br>'));

const decode = (s: string) =>
  s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&');
// What the editor stores: formatted HTML when there is formatting or a line break, plain text otherwise (so old and
// unformatted text stay plain).
export function fromEditor(html: string) {
  const clean = sanitizeRich(html);
  return isRich(clean) ? clean : decode(clean);
}
// Adds plain words (dictation) to stored text of either kind.
export const appendPlain = (text: string, words: string) =>
  isRich(text)
    ? `${text}${text ? ' ' : ''}${escape(words)}`
    : `${text}${text && !text.endsWith(' ') ? ' ' : ''}${words}`;

// The words alone, for short labels and length checks.
export function plainText(text: string) {
  if (!isRich(text)) return text;
  return sanitizeRich(text)
    .replace(/<br>/g, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&');
}
