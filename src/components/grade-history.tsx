'use client';
import {useState} from 'react';
import {History, Loader2} from 'lucide-react';
import {ar} from '@/i18n/ar';
import {useDigits} from './digits-provider';
import {formatNumber} from '@/lib/digits';
import type {GradeChange} from '@/server/grades';

const t = ar.gradeHistory;
// «سجل التعديلات»: who changed which mark of this grade book, when, and from what to what. Loaded when opened.
export function GradeHistory({
  workspaceId,
  bookId,
  demo = false,
}: {
  workspaceId: string;
  bookId: string;
  demo?: boolean;
}) {
  const digits = useDigits();
  const [rows, setRows] = useState<GradeChange[] | null>(null),
    [loading, setLoading] = useState(false),
    [error, setError] = useState('');
  const value = (v: number | null) => (v === null ? '—' : formatNumber(Number(v), digits));
  async function load() {
    if (demo) return setRows([]);
    setLoading(true);
    setError('');
    try {
      const r = await fetch(`/api/grades/history?${new URLSearchParams({workspace: workspaceId, book: bookId})}`, {
        cache: 'no-store',
      });
      if (!r.ok) throw new Error();
      setRows(await r.json());
    } catch {
      setError(t.error);
    } finally {
      setLoading(false);
    }
  }
  return (
    <details
      className="panel p-4 text-sm"
      onToggle={e => {
        if ((e.currentTarget as HTMLDetailsElement).open && rows === null && !loading) void load();
      }}
    >
      <summary className="flex cursor-pointer items-center gap-2 font-semibold">
        <History className="size-4 text-primary" />
        {t.title}
      </summary>
      <div className="mt-3">
        {loading && (
          <p role="status" className="flex items-center gap-2 text-muted-foreground">
            <Loader2 className="size-4 animate-spin" />
            {t.loading}
          </p>
        )}
        {error && (
          <p role="alert" className="text-red-600">
            {error}
          </p>
        )}
        {rows && !rows.length && <p className="text-muted-foreground">{demo ? t.demo : t.empty}</p>}
        {rows && rows.length > 0 && (
          <div className="overflow-x-auto" tabIndex={0} role="region" aria-label={t.title}>
            <table className="w-full min-w-[520px] border-collapse">
              <thead>
                <tr className="text-xs text-muted-foreground">
                  <th scope="col" className="p-2 text-start">
                    {t.when}
                  </th>
                  <th scope="col" className="p-2 text-start">
                    {t.student}
                  </th>
                  <th scope="col" className="p-2 text-start">
                    {t.column}
                  </th>
                  <th scope="col" className="p-2 text-start">
                    {t.change}
                  </th>
                  <th scope="col" className="p-2 text-start">
                    {t.by}
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map(r => (
                  <tr key={r.id} className="border-t border-border">
                    <td className="p-2 text-xs">
                      {new Date(r.at).toLocaleString('ar-IQ', {
                        timeZone: 'Asia/Baghdad',
                        dateStyle: 'medium',
                        timeStyle: 'short',
                      })}
                    </td>
                    <td className="p-2">{r.student ?? '—'}</td>
                    <td className="p-2">
                      {r.column ?? '—'}
                      {r.day && <span className="block text-xs text-muted-foreground">{r.day}</span>}
                    </td>
                    <td className="p-2 font-semibold">
                      <bdi>
                        {value(r.before)} ← {value(r.after)}
                      </bdi>
                    </td>
                    <td className="p-2 text-xs">{r.by ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </details>
  );
}
