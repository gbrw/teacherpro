'use client';
import {useEffect, useState} from 'react';
import {ArrowLeftRight, Loader2} from 'lucide-react';
import {ar} from '@/i18n/ar';
import type {GradeSnapshot} from '@/domain/grades';

const t = ar.quizTransfer;
// «نقل الدرجات إلى دفتر الدرجات»: the quiz's scores into one column of the grade book of the same class and subject.
export function QuizTransfer({
  workspaceId,
  quizId,
  classId,
  subjectId,
  demo,
}: {
  workspaceId: string;
  quizId: string;
  classId: string | null;
  subjectId: string | null;
  demo: boolean;
}) {
  const [columns, setColumns] = useState<{id: string; name: string; maxScore: number}[] | null>(null),
    [columnId, setColumnId] = useState(''),
    [overwrite, setOverwrite] = useState(false),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState(''),
    [error, setError] = useState('');
  useEffect(() => {
    if (demo || !classId || !subjectId) return;
    let alive = true;
    fetch(`/api/grades?workspace=${workspaceId}`, {cache: 'no-store'})
      .then(r => (r.ok ? r.json() : Promise.reject()))
      .then(
        ({state}: {state: GradeSnapshot}) => {
          if (!alive) return;
          const book = state.books.find(b => b.classId === classId && b.subjectId === subjectId);
          const list = book
            ? state.columns
                .filter(c => c.bookId === book.id && c.enabled && !c.archived && c.kind !== 'second_round')
                .sort((a, b) => a.sortOrder - b.sortOrder)
                .map(c => ({id: c.id, name: c.name, maxScore: c.maxScore}))
            : [];
          setColumns(list);
          setColumnId(list[0]?.id ?? '');
        },
        () => alive && setColumns([])
      );
    return () => {
      alive = false;
    };
  }, [workspaceId, classId, subjectId, demo]);
  if (demo) return <p className="panel p-4 text-sm text-muted-foreground">{t.demo}</p>;
  if (!subjectId) return <p className="panel p-4 text-sm text-muted-foreground">{t.noSubject}</p>;
  return (
    <section aria-labelledby="transfer-title" className="panel space-y-3 p-4">
      <h3 id="transfer-title" className="flex items-center gap-2 text-sm font-bold">
        <ArrowLeftRight className="size-4 text-primary" />
        {t.title}
      </h3>
      <p className="text-xs leading-6 text-muted-foreground">{t.hint}</p>
      {columns === null ? (
        <Loader2 className="size-4 animate-spin" />
      ) : !columns.length ? (
        <p className="text-sm">{t.noBook}</p>
      ) : (
        <form
          className="flex flex-wrap items-end gap-3"
          onSubmit={async e => {
            e.preventDefault();
            setBusy(true);
            setMessage('');
            setError('');
            try {
              const r = await fetch('/api/quizzes/transfer', {
                method: 'POST',
                headers: {'Content-Type': 'application/json'},
                body: JSON.stringify({workspaceId, quizId, columnId, overwrite}),
              });
              const body = await r.json();
              if (!r.ok) throw new Error(body.error?.code ?? '');
              setMessage(t.done(body.saved, body.kept, body.unmatched, body.waiting));
            } catch (err) {
              setError(
                (t.errors as Record<string, string>)[err instanceof Error ? err.message : ''] ?? t.errors.default
              );
            } finally {
              setBusy(false);
            }
          }}
        >
          <label className="field">
            <span>{t.column}</span>
            <select className="control" value={columnId} onChange={e => setColumnId(e.target.value)}>
              {columns.map(c => (
                <option key={c.id} value={c.id}>
                  {c.name} ({t.outOf(c.maxScore)})
                </option>
              ))}
            </select>
          </label>
          <label className="flex min-h-11 items-center gap-2 text-sm">
            <input type="checkbox" checked={overwrite} onChange={e => setOverwrite(e.target.checked)} />
            {t.overwrite}
          </label>
          <button className="btn-primary gap-2" disabled={busy || !columnId}>
            {busy && <Loader2 className="size-4 animate-spin" />}
            {t.send}
          </button>
        </form>
      )}
      {message && (
        <p role="status" className="text-sm text-emerald-700 dark:text-emerald-300">
          {message}
        </p>
      )}
      {error && (
        <p role="alert" className="text-sm text-red-600">
          {error}
        </p>
      )}
    </section>
  );
}
