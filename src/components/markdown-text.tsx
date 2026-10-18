import {Fragment} from 'react';
import {parseMarkdown, type Inline} from '@/lib/markdown';

const parts = (list: Inline[]) =>
  list.map((p, i) =>
    p.code ? (
      <code key={i} className="rounded bg-muted px-1 font-mono text-[0.9em]">
        {p.text}
      </code>
    ) : p.bold ? (
      <strong key={i} className="font-bold">
        {p.text}
      </strong>
    ) : p.italic ? (
      <em key={i}>{p.text}</em>
    ) : (
      <Fragment key={i}>{p.text}</Fragment>
    )
  );
// An AI answer drawn as headings, bold words and lists (see lib/markdown.ts); plain text otherwise.
export function MarkdownText({text, className = ''}: {text: string; className?: string}) {
  return (
    <div className={`space-y-1.5 text-sm leading-8 ${className}`} dir="auto">
      {parseMarkdown(text).map((b, i) => {
        if (b.kind === 'gap') return <div key={i} className="h-2" aria-hidden="true" />;
        if (b.kind === 'rule') return <hr key={i} className="my-3 border-border" />;
        if (b.kind === 'heading')
          return (
            <p
              key={i}
              role="heading"
              aria-level={Math.min(6, b.level + 2)}
              className={`font-bold ${b.level <= 2 ? 'text-lg' : 'text-base'}`}
            >
              {parts(b.parts)}
            </p>
          );
        if (b.kind === 'item')
          return (
            <div key={i} className="flex gap-2" style={{paddingInlineStart: `${b.depth * 1.25}rem`}}>
              <span className="shrink-0 font-bold text-primary" aria-hidden="true">
                {b.ordered ? `${b.number}.` : b.depth ? '◦' : '•'}
              </span>
              <span>{parts(b.parts)}</span>
            </div>
          );
        return <p key={i}>{parts(b.parts)}</p>;
      })}
    </div>
  );
}
