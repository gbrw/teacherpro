// AI answers arrive as Markdown (### headings, **bold**, * lists, ---). This reads the few forms the models use into
// blocks that the page draws itself, so no HTML from a model is ever put into the page.
export type Inline = {text: string; bold?: boolean; italic?: boolean; code?: boolean};
export type Block =
  | {kind: 'heading'; level: number; parts: Inline[]}
  | {kind: 'item'; ordered: boolean; number: number; depth: number; parts: Inline[]}
  | {kind: 'paragraph'; parts: Inline[]}
  | {kind: 'rule'}
  | {kind: 'gap'};

// **bold**, __bold__, *italic*, _italic_ and `code`; an unmatched marker stays as plain text without the stars.
export function inline(text: string): Inline[] {
  const out: Inline[] = [];
  const re = /(\*\*|__)(.+?)\1|`([^`]+)`|(?<![\p{L}\p{N}])([*_])(?!\s)(.+?)(?<!\s)\4(?![\p{L}\p{N}])/gu;
  let at = 0;
  for (const m of text.matchAll(re)) {
    if (m.index > at) out.push({text: text.slice(at, m.index)});
    if (m[2] !== undefined) out.push({text: m[2], bold: true});
    else if (m[3] !== undefined) out.push({text: m[3], code: true});
    else out.push({text: m[5], italic: true});
    at = m.index + m[0].length;
  }
  if (at < text.length) out.push({text: text.slice(at)});
  return out.map(p => ({...p, text: p.text.replace(/\*\*|__/g, '')})).filter(p => p.text !== '');
}
export function parseMarkdown(source: string): Block[] {
  const blocks: Block[] = [];
  for (const raw of source.replace(/\r/g, '').split('\n')) {
    const line = raw.replace(/\s+$/, '');
    if (!line.trim()) {
      if (blocks.length && blocks.at(-1)!.kind !== 'gap') blocks.push({kind: 'gap'});
      continue;
    }
    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) {
      blocks.push({kind: 'rule'});
      continue;
    }
    const heading = line.match(/^\s*(#{1,6})\s+(.*)$/);
    if (heading) {
      blocks.push({kind: 'heading', level: heading[1].length, parts: inline(heading[2].replace(/\s#+\s*$/, ''))});
      continue;
    }
    const item = line.match(/^(\s*)(?:([-*+•])|(\d{1,3})[.)])\s+(.*)$/);
    if (item) {
      blocks.push({
        kind: 'item',
        ordered: item[3] !== undefined,
        number: Number(item[3] ?? 0),
        depth: Math.min(3, Math.floor(item[1].replace(/\t/g, '  ').length / 2)),
        parts: inline(item[4]),
      });
      continue;
    }
    blocks.push({kind: 'paragraph', parts: inline(line.trim())});
  }
  while (blocks.at(-1)?.kind === 'gap') blocks.pop();
  return blocks;
}
// The same answer as plain text (for copying into a document or a message).
export function plainMarkdown(source: string) {
  return parseMarkdown(source)
    .map(b => {
      if (b.kind === 'gap') return '';
      if (b.kind === 'rule') return '—';
      const text = b.parts.map(p => p.text).join('');
      if (b.kind === 'item') return `${'  '.repeat(b.depth)}${b.ordered ? `${b.number}.` : '•'} ${text}`;
      return text;
    })
    .join('\n');
}
