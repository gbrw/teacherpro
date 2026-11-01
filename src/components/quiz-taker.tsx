'use client';
import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {CheckCircle2, Clock, Loader2, Send} from 'lucide-react';
import {ar} from '@/i18n/ar';
import {
  seededOrder,
  type Answer,
  type PublicQuestion,
  type PublicQuiz,
  type ResumedAttempt,
  type StartedAttempt,
  type SubmitResult,
} from '@/domain/quiz';

const t = ar.quizTaker;
type Saved = {attemptId: string; secret: string};
const storeKey = (token: string) => `masar-quiz:${token}`;
const read = (token: string): Saved | null => {
  try {
    return JSON.parse(localStorage.getItem(storeKey(token)) ?? 'null');
  } catch {
    return null;
  }
};
const write = (token: string, v: Saved | null) => {
  try {
    if (v) localStorage.setItem(storeKey(token), JSON.stringify(v));
    else localStorage.removeItem(storeKey(token));
  } catch {
    /* Private windows may refuse storage; the attempt then cannot be resumed after a reload. */
  }
};
const message = (code: string) => (t.errors as Record<string, string>)[code] ?? t.errors.default;
async function call<T>(token: string, body: Record<string, unknown>): Promise<T> {
  const r = await fetch(`/api/q/${token}`, {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify(body),
  });
  const json = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(json?.error?.code ?? 'SERVICE_UNAVAILABLE');
  return json as T;
}
// A student's quiz: no account, a typed name, answers saved as they go, one submission.
export function QuizTaker({token, quiz}: {token: string; quiz: PublicQuiz}) {
  const [name, setName] = useState(''),
    [stage, setStage] = useState<'intro' | 'taking' | 'done'>('intro'),
    [attempt, setAttempt] = useState<Saved | null>(null),
    [questions, setQuestions] = useState<PublicQuestion[]>([]),
    [answers, setAnswers] = useState<Record<string, Answer>>({}),
    [deadline, setDeadline] = useState<string | null>(null),
    [result, setResult] = useState<SubmitResult | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [now, setNow] = useState(() => Date.now()),
    [savedAt, setSavedAt] = useState<number | null>(null);
  const dirty = useRef(false);
  const latest = useRef(answers);
  useEffect(() => {
    latest.current = answers;
  }, [answers]);
  // An attempt started on this device continues after a reload.
  useEffect(() => {
    const saved = read(token);
    if (!saved) return;
    void call<ResumedAttempt>(token, {action: 'resume', ...saved}).then(
      r => {
        setAttempt(saved);
        setQuestions(r.questions);
        setAnswers(r.answers);
        setDeadline(r.deadline);
        if (r.status === 'in_progress') setStage('taking');
        else {
          setResult({status: r.status, score: r.score, maxScore: r.maxScore, showScore: r.score !== null});
          setStage('done');
        }
      },
      () => write(token, null)
    );
  }, [token]);
  const save = useCallback(async () => {
    if (!attempt || !dirty.current) return;
    dirty.current = false;
    try {
      await call(token, {action: 'save', ...attempt, answers: latest.current});
      setSavedAt(Date.now());
    } catch (e) {
      dirty.current = true;
      if (e instanceof Error && e.message === 'TIME_UP') setError(message('TIME_UP'));
    }
  }, [attempt, token]);
  useEffect(() => {
    if (stage !== 'taking') return;
    const timer = setInterval(() => {
      setNow(Date.now());
    }, 1000);
    const saver = setInterval(() => void save(), 20000);
    return () => {
      clearInterval(timer);
      clearInterval(saver);
    };
  }, [stage, save]);
  const left = deadline ? Math.max(0, Math.floor((Date.parse(deadline) - now) / 1000)) : null;
  const submit = useCallback(async () => {
    if (!attempt) return;
    setBusy(true);
    setError('');
    try {
      const r = await call<SubmitResult>(token, {action: 'submit', ...attempt, answers: latest.current});
      setResult(r);
      setStage('done');
    } catch (e) {
      setError(message(e instanceof Error ? e.message : ''));
    } finally {
      setBusy(false);
    }
  }, [attempt, token]);
  // Time up: the answers on screen are sent once.
  const autoSent = useRef(false);
  useEffect(() => {
    if (stage === 'taking' && left === 0 && !autoSent.current) {
      autoSent.current = true;
      void submit();
    }
  }, [left, stage, submit]);
  const order = useMemo(() => {
    if (!attempt || !quiz.shuffle) return questions;
    return seededOrder(questions, attempt.attemptId).map(q =>
      q.type === 'mcq' ? {...q, choices: seededOrder(q.choices, attempt.attemptId + q.id)} : q
    );
  }, [questions, attempt, quiz.shuffle]);
  const set = (id: string, v: Answer) => {
    dirty.current = true;
    setAnswers(a => ({...a, [id]: v}));
  };
  async function start(e: React.FormEvent) {
    e.preventDefault();
    if (name.trim().length < 2) return setError(t.errors.NAME);
    setBusy(true);
    setError('');
    try {
      const r = await call<StartedAttempt>(token, {action: 'start', name: name.trim()});
      const saved = {attemptId: r.attemptId, secret: r.secret};
      write(token, saved);
      setAttempt(saved);
      setQuestions(r.questions);
      setDeadline(r.deadline);
      setStage('taking');
    } catch (err) {
      setError(message(err instanceof Error ? err.message : ''));
    } finally {
      setBusy(false);
    }
  }
  const answered = order.filter(q => {
    const v = answers[q.id];
    return v !== undefined && v !== '';
  }).length;
  return (
    <main id="main-content" className="mx-auto max-w-2xl space-y-5 px-4 py-6 sm:py-10">
      <header className="space-y-1">
        <p className="text-sm text-muted-foreground">
          {[quiz.school, quiz.section, quiz.subject].filter(Boolean).join(' · ')}
        </p>
        <h1 className="text-2xl font-bold">{quiz.title}</h1>
        {quiz.instructions && <p className="whitespace-pre-line text-sm leading-7">{quiz.instructions}</p>}
      </header>
      {error && (
        <p
          role="alert"
          className="rounded-xl border border-red-500/30 bg-red-500/8 p-3 text-sm text-red-700 dark:text-red-300"
        >
          {error}
        </p>
      )}
      {stage === 'intro' &&
        (quiz.open ? (
          <form onSubmit={start} className="panel space-y-4 p-5">
            <p className="text-sm leading-7">
              {t.facts(quiz.count, quiz.total)}
              {quiz.timeLimit ? ` ${t.minutes(quiz.timeLimit)}` : ''}
            </p>
            <label className="field">
              <span>{t.name}</span>
              <input
                className="control"
                autoComplete="name"
                maxLength={100}
                value={name}
                onChange={e => setName(e.target.value)}
                aria-describedby="name-hint"
              />
              <small id="name-hint" className="text-xs text-muted-foreground">
                {t.nameHint}
              </small>
            </label>
            <button className="btn-primary w-full gap-2" disabled={busy}>
              {busy && <Loader2 className="size-4 animate-spin" />}
              {t.start}
            </button>
          </form>
        ) : (
          <p className="panel p-5 text-sm">{t.closed}</p>
        ))}
      {stage === 'taking' && (
        <>
          <div className="sticky top-0 z-10 flex items-center justify-between gap-3 rounded-xl border border-border bg-card/95 p-3 text-sm backdrop-blur">
            <span>{t.progress(answered, order.length)}</span>
            {left !== null && (
              <span
                role="timer"
                aria-live={left < 60 ? 'assertive' : 'off'}
                className={`flex items-center gap-1 font-bold tabular-nums ${left < 60 ? 'text-red-600' : ''}`}
              >
                <Clock className="size-4" />
                {String(Math.floor(left / 60)).padStart(2, '0')}:{String(left % 60).padStart(2, '0')}
              </span>
            )}
            {savedAt && <span className="text-xs text-muted-foreground">{t.saved}</span>}
          </div>
          <ol className="space-y-4">
            {order.map((q, i) => (
              <li key={q.id} className="panel space-y-3 p-5">
                <p className="flex justify-between gap-3 text-xs text-muted-foreground">
                  <span>{t.question(i + 1)}</span>
                  <span>{t.points(q.points)}</span>
                </p>
                <p className="whitespace-pre-line font-semibold leading-8" id={`q-${q.id}`}>
                  {q.text}
                </p>
                {q.type === 'mcq' && (
                  <div role="radiogroup" aria-labelledby={`q-${q.id}`} className="space-y-2">
                    {q.choices.map(c => (
                      <label
                        key={c.id}
                        className={`flex min-h-11 cursor-pointer items-center gap-3 rounded-xl border px-3 ${answers[q.id] === c.id ? 'border-primary bg-primary/8' : 'border-border'}`}
                      >
                        <input
                          type="radio"
                          name={q.id}
                          checked={answers[q.id] === c.id}
                          onChange={() => set(q.id, c.id)}
                        />
                        <span className="leading-7">{c.text}</span>
                      </label>
                    ))}
                  </div>
                )}
                {q.type === 'tf' && (
                  <div role="radiogroup" aria-labelledby={`q-${q.id}`} className="grid grid-cols-2 gap-2">
                    {[true, false].map(v => (
                      <label
                        key={String(v)}
                        className={`flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-xl border ${answers[q.id] === v ? 'border-primary bg-primary/8' : 'border-border'}`}
                      >
                        <input type="radio" name={q.id} checked={answers[q.id] === v} onChange={() => set(q.id, v)} />
                        {v ? t.true : t.false}
                      </label>
                    ))}
                  </div>
                )}
                {q.type === 'short' && (
                  <input
                    className="control"
                    aria-labelledby={`q-${q.id}`}
                    maxLength={200}
                    value={(answers[q.id] as string) ?? ''}
                    onChange={e => set(q.id, e.target.value)}
                  />
                )}
                {q.type === 'essay' && (
                  <textarea
                    className="control min-h-32 leading-7"
                    aria-labelledby={`q-${q.id}`}
                    maxLength={4000}
                    value={(answers[q.id] as string) ?? ''}
                    onChange={e => set(q.id, e.target.value)}
                  />
                )}
              </li>
            ))}
          </ol>
          <button
            className="btn-primary w-full gap-2"
            disabled={busy}
            onClick={() => {
              if (answered < order.length && !confirm(t.confirmMissing(order.length - answered))) return;
              void submit();
            }}
          >
            {busy ? <Loader2 className="size-4 animate-spin" /> : <Send className="size-4" />}
            {t.submit}
          </button>
        </>
      )}
      {stage === 'done' && result && (
        <section className="panel space-y-3 p-6 text-center" aria-live="polite">
          <CheckCircle2 className="mx-auto size-10 text-emerald-600" />
          <h2 className="text-lg font-bold">{t.sent}</h2>
          {result.score !== null && result.maxScore !== null ? (
            <p className="text-2xl font-extrabold">{t.score(Number(result.score), Number(result.maxScore))}</p>
          ) : (
            <p className="text-sm text-muted-foreground">
              {result.status === 'submitted' && result.showScore ? t.waitEssay : t.noScore}
            </p>
          )}
        </section>
      )}
    </main>
  );
}
