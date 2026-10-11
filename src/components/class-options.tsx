import type {ReactNode} from 'react';
import {groupByStage} from '@/domain/school-stages';

// Renders a list under stage headings (الابتدائية، المتوسطة، الإعدادية، صفوف أخرى); a list without stages is unchanged.
export function StageGroups<T>({
  items,
  nameOf,
  children,
}: {
  items: T[];
  nameOf: (item: T) => string;
  children: (items: T[]) => ReactNode;
}) {
  const groups = groupByStage(items, nameOf);
  if (groups.length < 2 && groups[0]?.stage == null) return <>{children(items)}</>;
  return (
    <>
      {groups.map(g => (
        <section key={g.label} aria-label={g.label} className="stage-group">
          <h3 className="mb-2 mt-4 text-sm font-bold text-muted-foreground first:mt-0">{g.label}</h3>
          {children(g.items)}
        </section>
      ))}
    </>
  );
}

// <option>s for a class <select>, grouped by school stage (الابتدائية، المتوسطة، الإعدادية). Without recognizable
// stages the options stay a plain list.
export function ClassOptions<T extends {id: string; name: string}>({
  classes,
  label = c => c.name,
}: {
  classes: T[];
  label?: (c: T) => ReactNode;
}) {
  const groups = groupByStage(classes, c => c.name);
  const option = (c: T) => (
    <option key={c.id} value={c.id}>
      {label(c)}
    </option>
  );
  if (groups.length < 2 && groups[0]?.stage == null) return <>{classes.map(option)}</>;
  return (
    <>
      {groups.map(g => (
        <optgroup key={g.label} label={g.label}>
          {g.items.map(option)}
        </optgroup>
      ))}
    </>
  );
}
