'use client';
import {useRef, useState} from 'react';
import {Camera, Loader2, Sparkles} from 'lucide-react';
import {ar} from '@/i18n/ar';
import {MarkdownText} from './markdown-text';
import type {Question} from '@/domain/quiz';

const t = ar.aiTools;
const message = (code: string) => (t.errors as Record<string, string>)[code] ?? t.errors.default;
async function postJson<T>(body: Record<string, unknown>): Promise<T> {
  const r = await fetch('/api/ai/tools', {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify(body),
  });
  const json = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(json?.error?.code ?? '');
  return json as T;
}
const ProBadge = () => (
  <span className="rounded-full bg-violet-500/12 px-2 py-0.5 text-[11px] font-bold text-violet-700 dark:text-violet-300">
    PRO
  </span>
);

// «تصوير قائمة الطلاب»: a photo of a class list becomes names to check before they are imported. The photo is not kept.
export function RosterPhoto({
  workspaceId,
  demo,
  onNames,
}: {
  workspaceId: string;
  demo: boolean;
  onNames: (names: string[]) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [names, setNames] = useState<{name: string; unsure: boolean}[] | null>(null),
    [left, setLeft] = useState<number | null>(null);
  async function read(file?: File) {
    if (!file) return;
    setError('');
    setNames(null);
    if (!/^image\/(png|jpeg|webp)$/.test(file.type) || file.size > 8 * 1024 * 1024) return setError(t.errors.FILE);
    setBusy(true);
    try {
      if (demo) {
        await new Promise(r => setTimeout(r, 400));
        setNames([
          {name: 'حسين علي كاظم', unsure: false},
          {name: 'مريم عباس', unsure: false},
          {name: 'زهراء محمد ج؟', unsure: true},
        ]);
        return;
      }
      const form = new FormData();
      form.set('workspaceId', workspaceId);
      form.set('file', file);
      const r = await fetch('/api/ai/roster', {method: 'POST', body: form});
      const body = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(body?.error?.code ?? '');
      setNames(body.names);
      setLeft(body.left);
    } catch (e) {
      setError(message(e instanceof Error ? e.message : ''));
    } finally {
      setBusy(false);
      if (input.current) input.current.value = '';
    }
  }
  return (
    <div className="space-y-3 rounded-2xl border border-violet-500/30 bg-violet-500/5 p-4">
      <p className="flex items-center gap-2 text-sm font-bold">
        <Camera className="size-4 text-violet-600" />
        {t.roster.title} <ProBadge />
      </p>
      <p className="text-xs leading-6 text-muted-foreground">{t.roster.hint}</p>
      <button type="button" className="btn-secondary gap-2" disabled={busy} onClick={() => input.current?.click()}>
        {busy ? <Loader2 className="size-4 animate-spin" /> : <Camera className="size-4" />}
        {busy ? t.roster.reading : t.roster.take}
      </button>
      <input
        ref={input}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        capture="environment"
        hidden
        onChange={e => void read(e.target.files?.[0])}
      />
      {error && (
        <p role="alert" className="text-sm text-red-600">
          {error}
        </p>
      )}
      {names && (
        <div className="space-y-2">
          <p className="text-xs text-muted-foreground">{t.roster.review}</p>
          <ol className="space-y-2">
            {names.map((n, i) => (
              <li key={i} className="flex items-center gap-2">
                <span className="w-6 text-xs text-muted-foreground">{i + 1}</span>
                <input
                  className={`control ${n.unsure ? 'border-amber-500' : ''}`}
                  aria-label={t.roster.nameN(i + 1)}
                  value={n.name}
                  maxLength={100}
                  onChange={e =>
                    setNames(all => all!.map((x, k) => (k === i ? {name: e.target.value, unsure: false} : x)))
                  }
                />
                {n.unsure && <span className="text-xs text-amber-700 dark:text-amber-300">{t.roster.unsure}</span>}
                <button
                  type="button"
                  className="btn-secondary px-3"
                  aria-label={t.roster.removeN(i + 1)}
                  onClick={() => setNames(all => all!.filter((_, k) => k !== i))}
                >
                  ×
                </button>
              </li>
            ))}
          </ol>
          <button
            type="button"
            className="btn-primary"
            disabled={!names.some(n => n.name.trim().length >= 2)}
            onClick={() => {
              onNames(names.map(n => n.name.trim()).filter(n => n.length >= 2));
              setNames(null);
            }}
          >
            {t.roster.use(names.length)}
          </button>
          {left !== null && <p className="text-xs text-muted-foreground">{t.left(left)}</p>}
        </div>
      )}
    </div>
  );
}

// «توليد أسئلة بالذكاء الاصطناعي» in the quiz editor: questions to review before saving.
export function AiQuestions({
  workspaceId,
  stage,
  subject,
  demo,
  onAdd,
}: {
  workspaceId: string;
  stage: string;
  subject: string;
  demo: boolean;
  onAdd: (q: Question[]) => void;
}) {
  const [topic, setTopic] = useState(''),
    [count, setCount] = useState(5),
    [types, setTypes] = useState<Question['type'][]>(['mcq', 'tf']),
    [difficulty, setDifficulty] = useState<'سهل' | 'متوسط' | 'صعب'>('متوسط'),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [note, setNote] = useState('');
  return (
    <details className="rounded-2xl border border-violet-500/30 bg-violet-500/5 p-4 text-sm">
      <summary className="flex cursor-pointer items-center gap-2 font-bold">
        <Sparkles className="size-4 text-violet-600" />
        {t.generate.title} <ProBadge />
      </summary>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <label className="field sm:col-span-2">
          <span>{t.generate.topic}</span>
          <input className="control" maxLength={300} value={topic} onChange={e => setTopic(e.target.value)} />
        </label>
        <label className="field">
          <span>{t.generate.count}</span>
          <input
            className="control"
            type="number"
            min={1}
            max={20}
            value={count}
            onChange={e => setCount(Math.min(20, Math.max(1, Number(e.target.value) || 1)))}
          />
        </label>
        <label className="field">
          <span>{t.generate.difficulty}</span>
          <select className="control" value={difficulty} onChange={e => setDifficulty(e.target.value as 'سهل')}>
            {(['سهل', 'متوسط', 'صعب'] as const).map(d => (
              <option key={d}>{d}</option>
            ))}
          </select>
        </label>
        <fieldset className="flex flex-wrap gap-3 sm:col-span-2">
          <legend className="mb-1 text-[13px] font-semibold">{t.generate.types}</legend>
          {(Object.keys(ar.aiTools.types) as Question['type'][]).map(k => (
            <label key={k} className="flex items-center gap-1">
              <input
                type="checkbox"
                checked={types.includes(k)}
                onChange={e => setTypes(e.target.checked ? [...types, k] : types.filter(x => x !== k))}
              />
              {ar.aiTools.types[k]}
            </label>
          ))}
        </fieldset>
      </div>
      <button
        type="button"
        className="btn-primary mt-3 gap-2"
        disabled={busy || topic.trim().length < 3 || !types.length}
        onClick={async () => {
          setBusy(true);
          setError('');
          setNote('');
          try {
            if (demo) {
              await new Promise(r => setTimeout(r, 400));
              onAdd([
                {
                  id: Math.random().toString(36).slice(2, 10),
                  type: 'tf',
                  text: `${topic}: سؤال تجريبي من الذكاء الاصطناعي`,
                  points: 1,
                  answer: true,
                },
              ]);
              setNote(t.generate.added(1));
              return;
            }
            const r = await postJson<{questions: Question[]; left: number}>({
              action: 'generate',
              workspaceId,
              topic,
              stage,
              subject,
              count,
              types,
              difficulty,
            });
            onAdd(r.questions);
            setNote(`${t.generate.added(r.questions.length)} ${t.left(r.left)}`);
          } catch (e) {
            setError(message(e instanceof Error ? e.message : ''));
          } finally {
            setBusy(false);
          }
        }}
      >
        {busy ? <Loader2 className="size-4 animate-spin" /> : <Sparkles className="size-4" />}
        {busy ? t.working : t.generate.run}
      </button>
      <p className="mt-2 text-xs text-muted-foreground">{t.review}</p>
      {note && (
        <p role="status" className="mt-2 text-xs text-emerald-700 dark:text-emerald-300">
          {note}
        </p>
      )}
      {error && (
        <p role="alert" className="mt-2 text-red-600">
          {error}
        </p>
      )}
    </details>
  );
}

// A text answer from the AI (lesson preparation or grade analysis), with how many requests are left.
function AiText({text}: {text: string}) {
  return (
    <div className="mt-3 rounded-xl bg-card p-4 leading-8">
      <MarkdownText text={text} />
    </div>
  );
}

// «مساعد التحضير»: a lesson plan or a summary for students.
export function LessonHelper({workspaceId, subjects, demo}: {workspaceId: string; subjects: string[]; demo: boolean}) {
  const [topic, setTopic] = useState(''),
    [subject, setSubject] = useState(subjects[0] ?? ''),
    [stage, setStage] = useState(''),
    [minutes, setMinutes] = useState(45),
    [kind, setKind] = useState<'plan' | 'summary'>('plan'),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [answer, setAnswer] = useState<{text: string; left: number} | null>(null);
  return (
    <section
      aria-labelledby="lesson-title"
      className="space-y-3 rounded-2xl border border-violet-500/30 bg-violet-500/5 p-5 text-sm"
    >
      <h2 id="lesson-title" className="flex items-center gap-2 text-lg font-bold">
        <Sparkles className="size-5 text-violet-600" />
        {t.lesson.title} <ProBadge />
      </h2>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="field sm:col-span-2">
          <span>{t.lesson.topic}</span>
          <input className="control" maxLength={300} value={topic} onChange={e => setTopic(e.target.value)} />
        </label>
        <label className="field">
          <span>{t.lesson.subject}</span>
          <input
            className="control"
            list="lesson-subjects"
            maxLength={60}
            value={subject}
            onChange={e => setSubject(e.target.value)}
          />
          <datalist id="lesson-subjects">
            {subjects.map(s => (
              <option key={s} value={s} />
            ))}
          </datalist>
        </label>
        <label className="field">
          <span>{t.lesson.stage}</span>
          <input className="control" maxLength={60} value={stage} onChange={e => setStage(e.target.value)} />
        </label>
        <label className="field">
          <span>{t.lesson.kind}</span>
          <select className="control" value={kind} onChange={e => setKind(e.target.value as 'plan')}>
            <option value="plan">{t.lesson.plan}</option>
            <option value="summary">{t.lesson.summary}</option>
          </select>
        </label>
        {kind === 'plan' && (
          <label className="field">
            <span>{t.lesson.minutes}</span>
            <input
              className="control"
              type="number"
              min={10}
              max={120}
              value={minutes}
              onChange={e => setMinutes(Number(e.target.value) || 45)}
            />
          </label>
        )}
      </div>
      <button
        type="button"
        className="btn-primary gap-2"
        disabled={busy || topic.trim().length < 3}
        onClick={async () => {
          setBusy(true);
          setError('');
          try {
            if (demo) {
              await new Promise(r => setTimeout(r, 400));
              setAnswer({text: `## ${topic}\n- ${t.lesson.demo}`, left: 99});
              return;
            }
            setAnswer(
              await postJson({
                action: 'lesson',
                workspaceId,
                topic,
                subject,
                stage,
                minutes: Math.min(120, Math.max(10, minutes)),
                kind,
              })
            );
          } catch (e) {
            setError(message(e instanceof Error ? e.message : ''));
          } finally {
            setBusy(false);
          }
        }}
      >
        {busy ? <Loader2 className="size-4 animate-spin" /> : <Sparkles className="size-4" />}
        {busy ? t.working : t.lesson.run}
      </button>
      {error && (
        <p role="alert" className="text-red-600">
          {error}
        </p>
      )}
      {answer && (
        <>
          <AiText text={answer.text} />
          <p className="text-xs text-muted-foreground">
            {t.review} {t.left(answer.left)}
          </p>
        </>
      )}
    </section>
  );
}

// «تحليل الدرجات»: suggestions from a grade book's figures (averages and score bands only, no names).
export function GradeAnalysis({workspaceId, bookId, demo}: {workspaceId: string; bookId: string; demo: boolean}) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [answer, setAnswer] = useState<{text: string; left: number} | null>(null);
  return (
    <details className="rounded-2xl border border-violet-500/30 bg-violet-500/5 p-4 text-sm">
      <summary className="flex cursor-pointer items-center gap-2 font-semibold">
        <Sparkles className="size-4 text-violet-600" />
        {t.analysis.title} <ProBadge />
      </summary>
      <p className="mt-2 text-xs leading-6 text-muted-foreground">{t.analysis.hint}</p>
      <button
        type="button"
        className="btn-secondary mt-2 gap-2"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setError('');
          try {
            if (demo) {
              await new Promise(r => setTimeout(r, 400));
              setAnswer({text: t.analysis.demo, left: 99});
              return;
            }
            setAnswer(await postJson({action: 'analysis', workspaceId, bookId}));
          } catch (e) {
            setError(message(e instanceof Error ? e.message : ''));
          } finally {
            setBusy(false);
          }
        }}
      >
        {busy ? <Loader2 className="size-4 animate-spin" /> : <Sparkles className="size-4" />}
        {busy ? t.working : t.analysis.run}
      </button>
      {error && (
        <p role="alert" className="mt-2 text-red-600">
          {error}
        </p>
      )}
      {answer && (
        <>
          <AiText text={answer.text} />
          <p className="mt-1 text-xs text-muted-foreground">
            {t.review} {t.left(answer.left)}
          </p>
        </>
      )}
    </details>
  );
}
