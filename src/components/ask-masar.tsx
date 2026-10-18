'use client';
import {useRef, useState} from 'react';
import {ArrowLeft, Check, Copy, Loader2, MessageCircle, Send, Sparkles, Trash2} from 'lucide-react';
import {ar} from '@/i18n/ar';
import {
  askExamples,
  askPageNames,
  buildParentMessages,
  runPlan,
  type AskPlan,
  type AskResult,
  type ParentMessage,
  askPages,
} from '@/domain/ask';
import type {ReportSnapshot} from '@/domain/reports';
import {formatNumber} from '@/lib/digits';
import {convertDigits, useDigits} from './digits-provider';

const t = ar.ask;
type Answer =
  | {kind: 'table'; result: AskResult; messages?: ParentMessage[]; left: number | null}
  | {kind: 'text'; answer: string; left: number | null}
  | {kind: 'navigate'; page: (typeof askPages)[number]; answer?: string; left: number | null};
type Turn = {id: number; question: string; state: 'loading' | 'done' | 'error'; answer?: Answer; error?: string};
const paths: Record<(typeof askPages)[number], string> = {
  home: '/dashboard',
  students: '/students',
  grades: '/grades',
  attendance: '/attendance',
  reports: '/reports',
  stats: '/stats',
  exams: '/exams',
  files: '/files',
  academic: '/academic',
  promotion: '/promotion',
  subscription: '/subscription',
  settings: '/settings',
  ask: '/ask',
};
// «اسأل مسار»: ask in your own words (or pick a ready question); the answer is a table computed from the school's data.
// In the demo only the ready questions work, and they run right here over the demo data.
export function AskMasar({
  workspaceId,
  demo = false,
  snapshot,
  left: initialLeft,
  aiReady,
}: {
  workspaceId?: string;
  demo?: boolean;
  snapshot?: ReportSnapshot;
  left: number | null;
  aiReady: boolean;
}) {
  const digits = useDigits();
  const [text, setText] = useState('');
  const [turns, setTurns] = useState<Turn[]>([]);
  const [left, setLeft] = useState(initialLeft);
  const next = useRef(1);
  const busy = turns.some(x => x.state === 'loading');
  const cell = (v: string | number | null) =>
    v === null ? '—' : typeof v === 'number' ? formatNumber(v, digits) : convertDigits(v, digits);
  const href = (page: (typeof askPages)[number]) => {
    const base = `${demo ? '/demo' : ''}${paths[page]}`;
    return workspaceId ? `${base}?workspace=${workspaceId}` : base;
  };
  function update(id: number, patch: Partial<Turn>) {
    setTurns(list => list.map(x => (x.id === id ? {...x, ...patch} : x)));
  }
  async function ask(question: string, plan?: AskPlan) {
    if (busy) return;
    const id = next.current++;
    setTurns(list => [...list, {id, question, state: 'loading'}]);
    setText('');
    try {
      if (demo) {
        if (!plan || !snapshot) throw new Error('DEMO');
        const result = runPlan(plan, snapshot);
        const messages = result.enrollmentIds ? buildParentMessages(snapshot, result.enrollmentIds, '') : undefined;
        update(id, {state: 'done', answer: {kind: 'table', result, ...(messages ? {messages} : {}), left: null}});
        return;
      }
      const r = await fetch('/api/ask', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify(plan ? {workspaceId, plan} : {workspaceId, question}),
      });
      const body = await r.json().catch(() => null);
      if (!r.ok) {
        const code: string = body?.error?.code ?? '';
        update(id, {state: 'error', error: (t.errors as Record<string, string>)[code] ?? t.errors.GENERIC});
        return;
      }
      if (typeof body.left === 'number') setLeft(body.left);
      update(id, {state: 'done', answer: body as Answer});
    } catch {
      update(id, {state: 'error', error: demo ? t.demoNote : t.errors.GENERIC});
    }
  }
  const canType = demo ? false : aiReady && (left === null || left > 0);
  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-bold">
          <Sparkles className="size-6 text-primary" />
          {t.title}
        </h1>
        <p className="mt-2 text-sm leading-7 text-muted-foreground">{t.intro}</p>
      </div>
      <form
        className="panel space-y-3 p-4"
        onSubmit={e => {
          e.preventDefault();
          if (canType && text.trim().length > 1) void ask(text.trim());
        }}
      >
        <label className="field">
          <span>{t.label}</span>
          <textarea
            value={text}
            onChange={e => setText(e.target.value)}
            onKeyDown={e => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                e.currentTarget.form?.requestSubmit();
              }
            }}
            rows={2}
            maxLength={300}
            disabled={!canType}
            placeholder={demo ? t.demoNote : aiReady ? t.placeholder : t.off}
            className="min-h-16 w-full resize-none rounded-xl border border-border bg-background p-3 text-base leading-7 disabled:opacity-60"
          />
        </label>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs text-muted-foreground">
            {!demo && left !== null && aiReady ? t.left(left) : demo ? t.demoNote : ''}
          </p>
          <button type="submit" className="btn-primary gap-2" disabled={!canType || busy || text.trim().length < 2}>
            {busy ? <Loader2 className="size-4 animate-spin" /> : <Send className="size-4" />}
            {t.send}
          </button>
        </div>
      </form>
      <section aria-label={t.examples}>
        <h2 className="mb-2 text-sm font-bold text-muted-foreground">{t.examples}</h2>
        <div className="flex flex-wrap gap-2">
          {askExamples.map(x => (
            <button
              key={x.label}
              type="button"
              disabled={busy}
              onClick={() => void ask(x.label, x.plan)}
              className="rounded-full border border-border bg-card px-4 py-2 text-sm font-semibold hover:border-primary disabled:opacity-50"
            >
              {x.label}
            </button>
          ))}
        </div>
      </section>
      <div className="space-y-4" aria-live="polite">
        {turns.map(turn => (
          <article key={turn.id} className="space-y-3">
            <p className="w-fit max-w-full rounded-2xl bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground">
              {convertDigits(turn.question, digits)}
            </p>
            <div className="panel p-4">
              {turn.state === 'loading' && (
                <p className="flex items-center gap-2 text-sm text-muted-foreground">
                  <Loader2 className="size-4 animate-spin" />
                  {t.thinking}
                </p>
              )}
              {turn.state === 'error' && (
                <p role="alert" className="text-sm text-red-700 dark:text-red-300">
                  {turn.error}
                </p>
              )}
              {turn.answer?.kind === 'text' && (
                <p className="whitespace-pre-wrap text-sm leading-8">{turn.answer.answer}</p>
              )}
              {turn.answer?.kind === 'navigate' && (
                <div className="space-y-3">
                  {turn.answer.answer && <p className="text-sm leading-8">{turn.answer.answer}</p>}
                  <a href={href(turn.answer.page)} className="btn-primary gap-2">
                    {t.openPage(askPageNames[turn.answer.page])}
                    <ArrowLeft className="size-4" />
                  </a>
                </div>
              )}
              {turn.answer?.kind === 'table' && (
                <ResultTable result={turn.answer.result} messages={turn.answer.messages} cell={cell} />
              )}
            </div>
          </article>
        ))}
        {turns.length > 0 && (
          <button type="button" className="btn-secondary gap-2" onClick={() => setTurns([])}>
            <Trash2 className="size-4" />
            {t.clear}
          </button>
        )}
      </div>
    </div>
  );
}
function ResultTable({
  result,
  messages,
  cell,
}: {
  result: AskResult;
  messages?: ParentMessage[];
  cell: (v: string | number | null) => string;
}) {
  const [copied, setCopied] = useState('');
  const single = result.rows.length === 1 && result.columns.length === 1 && typeof result.rows[0][0] === 'number';
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="font-bold">{result.title}</h3>
        {!single && (
          <p className="text-xs text-muted-foreground">
            {result.truncated ? t.shown(result.rows.length, result.total) : t.results(result.total)}
          </p>
        )}
      </div>
      {single ? (
        <p className="text-4xl font-extrabold text-primary">
          {cell(result.rows[0][0])}
          <span className="ms-3 text-sm font-semibold text-muted-foreground">{result.columns[0].label}</span>
        </p>
      ) : result.rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t.empty}</p>
      ) : (
        <div
          tabIndex={0}
          role="region"
          aria-label={result.title}
          className="max-h-[28rem] overflow-auto rounded-xl border border-border"
        >
          <table className="w-full min-w-max text-sm">
            <thead className="sticky top-0 bg-muted">
              <tr>
                {result.columns.map(c => (
                  <th key={c.label} scope="col" className="px-3 py-2 text-start font-bold">
                    {c.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {result.rows.map((row, i) => (
                <tr key={i} className="border-t border-border">
                  {row.map((v, j) => (
                    <td key={j} className="px-3 py-2">
                      {cell(v)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {messages && messages.length > 0 && (
        <details className="rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-3" open>
          <summary className="cursor-pointer text-sm font-bold">
            {t.messagesTitle} ({cell(messages.length)})
          </summary>
          <ul className="mt-3 divide-y divide-border">
            {messages.map(m => (
              <li key={m.enrollmentId} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span className="text-sm font-semibold">{m.name}</span>
                <span className="flex items-center gap-2">
                  {m.link ? (
                    <a
                      href={m.link}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={ar.followUp.whatsappTo(m.name)}
                      className="btn-primary min-h-9! gap-1 px-3! py-1.5! text-xs"
                    >
                      <MessageCircle className="size-4" />
                      {t.whatsapp}
                    </a>
                  ) : (
                    <span className="text-xs text-muted-foreground">{t.noPhone}</span>
                  )}
                  <button
                    type="button"
                    aria-label={ar.followUp.copyFor(m.name)}
                    className="btn-secondary min-h-9! gap-1 px-3! py-1.5! text-xs"
                    onClick={() =>
                      void navigator.clipboard
                        ?.writeText(m.message)
                        .then(() => setCopied(m.enrollmentId))
                        .catch(() => {})
                    }
                  >
                    {copied === m.enrollmentId ? (
                      <Check className="size-4 text-emerald-600" />
                    ) : (
                      <Copy className="size-4" />
                    )}
                    {copied === m.enrollmentId ? t.copied : t.copy}
                  </button>
                </span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
