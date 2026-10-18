'use client';
import {useEffect, useRef, useState, useSyncExternalStore} from 'react';
import {
  ArrowLeft,
  Check,
  Copy,
  Loader2,
  MessageCircle,
  Mic,
  Send,
  Sparkles,
  Square,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {canListen, canSpeak, listen, speak, stopSpeaking} from '@/lib/voice';
import {spokenTable, spokenText} from '@/domain/ask-speech';
import {ar} from '@/i18n/ar';
import {localPlan} from '@/domain/ask-local';
import {
  askExamples,
  maskStudentNames,
  resolveNames,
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
import {LogoMark} from './logo';
import {convertDigits, useDigits} from './digits-provider';

const t = ar.ask;
const noSubscribe = () => () => {};
const voiceKey = 'masar-ask-voice';
const savedVoice = () => {
  try {
    return localStorage.getItem(voiceKey) === '1';
  } catch {
    return false;
  }
};
type Page = (typeof askPages)[number];
type Answer =
  | {kind: 'table'; result: AskResult; messages?: ParentMessage[]; left: number | null}
  | {kind: 'text'; answer: string; left: number | null}
  | {kind: 'navigate'; page: Page; answer?: string; left: number | null};
type Turn = {id: number; question: string; state: 'loading' | 'done' | 'error'; answer?: Answer; error?: string};
const paths: Record<Page, string> = {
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
};
// «اسأل مسار»: a floating button in the shape of the Masar mark, on every page of the platform. It opens a chat panel:
// ask in your own words (or pick a ready question) and get a table computed from the school's data. In the demo only
// the ready questions work, run right here over the demo data.
export function AskLauncher({workspaceId, demo = false}: {workspaceId?: string; demo?: boolean}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  function show() {
    dialog.current?.showModal();
    setOpen(true);
  }
  return (
    <div className="ai-launcher">
      <button
        type="button"
        onClick={show}
        aria-label={t.open}
        title={t.title}
        aria-haspopup="dialog"
        className="ai-orb fixed end-4 bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-30 grid size-14 place-items-center rounded-full bg-white shadow-xl transition hover:scale-105 focus-visible:outline-2 focus-visible:outline-offset-4 lg:end-6 lg:bottom-24 dark:bg-slate-900"
      >
        <LogoMark className="size-8" />
        <span className="absolute -top-1 -start-1 grid size-5 place-items-center rounded-full bg-gradient-to-br from-cyan-400 to-violet-600 text-white ring-2 ring-white dark:ring-slate-900">
          <Sparkles className="size-3" />
        </span>
      </button>
      <dialog
        ref={dialog}
        aria-labelledby="ask-title"
        onClose={() => setOpen(false)}
        onClick={e => {
          if (e.target === e.currentTarget) dialog.current?.close();
        }}
        className="ai-panel fixed inset-x-0 top-auto bottom-0 m-0 h-[88dvh] max-h-none w-full max-w-none overflow-hidden rounded-t-3xl border border-border bg-background p-0 text-foreground shadow-2xl lg:start-auto lg:end-6 lg:bottom-24 lg:h-[min(680px,calc(100vh-8rem))] lg:w-[440px] lg:rounded-3xl"
      >
        {open && <AskPanel workspaceId={workspaceId} demo={demo} onClose={() => dialog.current?.close()} />}
      </dialog>
    </div>
  );
}
function AskPanel({workspaceId, demo, onClose}: {workspaceId?: string; demo: boolean; onClose: () => void}) {
  const digits = useDigits();
  const [text, setText] = useState('');
  const [turns, setTurns] = useState<Turn[]>([]);
  const [left, setLeft] = useState<number | null>(null);
  const [aiReady, setAiReady] = useState(false);
  const [snapshot, setSnapshot] = useState<ReportSnapshot | null>(null);
  const [ready, setReady] = useState(false);
  const next = useRef(1);
  const end = useRef<HTMLDivElement>(null);
  // Voice: speak a question (it is sent when you stop talking) and hear the answers.
  const micReady = useSyncExternalStore(noSubscribe, canListen, () => false);
  const speakerReady = useSyncExternalStore(noSubscribe, canSpeak, () => false);
  const [listening, setListening] = useState(false);
  const [voiceError, setVoiceError] = useState('');
  const [voiceOn, setVoiceOn] = useState(savedVoice);
  const [speaking, setSpeaking] = useState<number | null>(null);
  const stopMic = useRef<(() => void) | null>(null);
  useEffect(
    () => () => {
      stopMic.current?.();
      stopSpeaking();
    },
    []
  );
  function sayAloud(id: number, words: string) {
    if (speak(words, () => setSpeaking(x => (x === id ? null : x)))) setSpeaking(id);
  }
  const spoken = (turn: Pick<Turn, 'answer' | 'error'>) =>
    turn.error ??
    (turn.answer?.kind === 'table'
      ? spokenTable(turn.answer.result, !!turn.answer.messages?.length)
      : turn.answer?.kind === 'text'
        ? spokenText(turn.answer.answer)
        : turn.answer?.kind === 'navigate'
          ? (turn.answer.answer ?? t.openPage(askPageNames[turn.answer.page]))
          : '');
  function toggleVoice() {
    const on = !voiceOn;
    setVoiceOn(on);
    if (!on) stopSpeaking();
    try {
      localStorage.setItem(voiceKey, on ? '1' : '0');
    } catch {
      /* The choice still applies while the panel is open. */
    }
  }
  function startListening() {
    if (listening) {
      stopMic.current?.();
      return;
    }
    stopSpeaking();
    setSpeaking(null);
    setVoiceError('');
    setText('');
    setListening(true);
    stopMic.current = listen({
      onText: words => setText(words),
      onDone: words => {
        setListening(false);
        stopMic.current = null;
        if (words.trim().length > 1) void ask(words.trim(), undefined, true);
      },
      onError: reason => {
        setListening(false);
        stopMic.current = null;
        setVoiceError(reason === 'denied' ? t.micDenied : t.micFailed);
      },
    });
  }
  const busy = turns.some(x => x.state === 'loading');
  useEffect(() => {
    let alive = true;
    (demo
      ? import('@/demo/report-fixtures').then(m => {
          if (alive) setSnapshot(m.createDemoReports());
        })
      : fetch(`/api/ask?workspace=${workspaceId}`, {cache: 'no-store'})
          .then(r => (r.ok ? r.json() : null))
          .then(body => {
            if (!alive || !body) return;
            setLeft(body.left);
            setAiReady(body.aiConfigured);
          })
    )
      .catch(() => {})
      .finally(() => alive && setReady(true));
    return () => {
      alive = false;
    };
  }, [demo, workspaceId]);
  useEffect(() => {
    end.current?.scrollIntoView({block: 'end', behavior: 'smooth'});
  }, [turns]);
  const cell = (v: string | number | null) =>
    v === null ? '—' : typeof v === 'number' ? formatNumber(v, digits) : convertDigits(v, digits);
  const href = (page: Page) => {
    const base = `${demo ? '/demo' : ''}${paths[page]}`;
    return workspaceId ? `${base}?workspace=${workspaceId}` : base;
  };
  const update = (id: number, patch: Partial<Turn>) =>
    setTurns(list => list.map(x => (x.id === id ? {...x, ...patch} : x)));
  async function ask(question: string, plan?: AskPlan, byVoice = false) {
    if (busy) return;
    const id = next.current++;
    setTurns(list => [...list, {id, question, state: 'loading'}]);
    setText('');
    const outcome = await answerFor(id, question, plan);
    // A spoken question is answered aloud; typed ones too when «قراءة الأجوبة بالصوت» is on.
    if ((byVoice || voiceOn) && outcome) sayAloud(id, spoken(outcome));
  }
  // Fills the turn and returns what it shows (for reading aloud).
  async function answerFor(id: number, question: string, plan?: AskPlan): Promise<Pick<Turn, 'answer' | 'error'>> {
    const done = (patch: Pick<Turn, 'answer' | 'error' | 'state'>) => {
      update(id, patch);
      return patch;
    };
    try {
      if (demo) {
        if (!snapshot) throw new Error('DEMO');
        // The demo has no AI: typed questions use the same instant reading as the platform's common questions.
        let chosen = plan;
        if (!chosen) {
          const a = snapshot.grades.roster.academic;
          const current = a.years.find(y => y.isCurrent) ?? a.years[0];
          const students = snapshot.grades.roster.students.map(x => ({id: x.id, name: x.name}));
          const {masked, refs} = maskStudentNames(question, students);
          const local = localPlan(masked, {
            today: new Date().toISOString().slice(0, 10),
            classes: a.classes
              .filter(x => x.yearId === current?.id && !x.archived)
              .map(x => ({name: x.name, sections: a.sections.filter(y => y.classId === x.id).map(y => y.name)})),
            subjects: a.subjects.map(x => x.name),
          });
          if (!local) return done({state: 'done', answer: {kind: 'text', answer: t.demoUnknown, left: null}});
          chosen = resolveNames(local, refs, new Map(students.map(x => [x.id, x.name])));
        }
        const result = runPlan(chosen, snapshot);
        const messages = result.enrollmentIds ? buildParentMessages(snapshot, result.enrollmentIds, '') : undefined;
        return done({state: 'done', answer: {kind: 'table', result, ...(messages ? {messages} : {}), left: null}});
      }
      const r = await fetch('/api/ask', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify(plan ? {workspaceId, plan} : {workspaceId, question}),
      });
      const body = await r.json().catch(() => null);
      if (!r.ok) {
        const code: string = body?.error?.code ?? '';
        return done({state: 'error', error: (t.errors as Record<string, string>)[code] ?? t.errors.GENERIC});
      }
      if (typeof body.left === 'number') setLeft(body.left);
      return done({state: 'done', answer: body as Answer});
    } catch {
      return done({state: 'error', error: demo ? t.demoNote : t.errors.GENERIC});
    }
  }
  // Common questions are answered without the AI, so typing stays open (also in the demo and when the AI is off).
  const canType = ready;
  return (
    <div className="flex h-full flex-col">
      <header className="ai-header flex items-center gap-3 px-4 py-3 text-white">
        <span className="grid size-10 shrink-0 place-items-center rounded-full bg-white/15 ring-1 ring-white/30">
          <LogoMark className="size-7" tone="white" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 id="ask-title" className="flex items-center gap-1.5 font-bold">
            {t.title}
            <Sparkles className="size-4 text-cyan-200" />
          </h2>
          <p className="truncate text-xs text-white/75">{t.subtitle}</p>
        </div>
        {speakerReady && (
          <button
            type="button"
            onClick={toggleVoice}
            aria-pressed={voiceOn}
            aria-label={t.voiceReplies}
            title={t.voiceReplies}
            className={
              'grid size-10 place-items-center rounded-full hover:bg-white/15 ' + (voiceOn ? 'bg-white/20' : '')
            }
          >
            {voiceOn ? <Volume2 className="size-5" /> : <VolumeX className="size-5 opacity-80" />}
          </button>
        )}
        {turns.length > 0 && (
          <button
            type="button"
            onClick={() => setTurns([])}
            aria-label={t.clear}
            title={t.clear}
            className="grid size-10 place-items-center rounded-full hover:bg-white/15"
          >
            <Trash2 className="size-4" />
          </button>
        )}
        <button
          type="button"
          onClick={onClose}
          aria-label={t.close}
          className="grid size-10 place-items-center rounded-full hover:bg-white/15"
        >
          <X className="size-5" />
        </button>
      </header>
      <div className="flex-1 space-y-4 overflow-y-auto p-4" aria-live="polite">
        <div className="space-y-3 rounded-2xl bg-muted/60 p-4">
          <p className="font-bold">{t.greeting}</p>
          <p className="text-sm leading-7 text-muted-foreground">{t.intro}</p>
          {demo && <p className="text-xs font-semibold text-primary">{t.demoNote}</p>}
          <div>
            <p className="mb-2 text-xs font-bold text-muted-foreground">{t.examples}</p>
            <div className="flex flex-wrap gap-2">
              {askExamples.map(x => (
                <button
                  key={x.label}
                  type="button"
                  disabled={busy || !ready}
                  onClick={() => void ask(x.label, x.plan)}
                  className="rounded-full border border-border bg-card px-3 py-1.5 text-xs font-semibold hover:border-primary hover:text-primary disabled:opacity-50"
                >
                  {x.label}
                </button>
              ))}
            </div>
          </div>
        </div>
        {turns.map(turn => (
          <article key={turn.id} className="space-y-2">
            <p className="ms-auto w-fit max-w-[85%] rounded-2xl rounded-se-sm bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground">
              {convertDigits(turn.question, digits)}
            </p>
            <div className="max-w-full rounded-2xl rounded-ss-sm border border-border bg-card p-3">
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
                <p className="text-sm leading-8 whitespace-pre-wrap">{turn.answer.answer}</p>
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
              {speakerReady && turn.state !== 'loading' && (
                <button
                  type="button"
                  onClick={() => {
                    if (speaking === turn.id) {
                      stopSpeaking();
                      setSpeaking(null);
                    } else sayAloud(turn.id, spoken(turn));
                  }}
                  className="mt-2 inline-flex items-center gap-1 text-[11px] font-semibold text-primary"
                >
                  {speaking === turn.id ? <Square className="size-3.5" /> : <Volume2 className="size-3.5" />}
                  {speaking === turn.id ? t.stopVoice : t.listen}
                </button>
              )}
            </div>
          </article>
        ))}
        <div ref={end} />
      </div>
      <form
        className="border-t border-border bg-card p-3"
        onSubmit={e => {
          e.preventDefault();
          if (canType && text.trim().length > 1) void ask(text.trim());
        }}
      >
        <div className="flex items-end gap-2">
          <textarea
            value={text}
            onChange={e => setText(e.target.value)}
            onKeyDown={e => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                e.currentTarget.form?.requestSubmit();
              }
            }}
            aria-label={t.label}
            rows={1}
            maxLength={300}
            disabled={!canType}
            readOnly={listening}
            placeholder={!ready ? t.loadingState : listening ? t.listening : t.shortPlaceholder}
            className="max-h-32 min-h-11 flex-1 resize-none rounded-2xl border border-border bg-background px-3 py-2.5 text-base leading-6 disabled:opacity-60"
          />
          {micReady && (
            <button
              type="button"
              onClick={startListening}
              disabled={!canType || busy}
              aria-pressed={listening}
              aria-label={listening ? t.stopListening : t.speakNow}
              title={listening ? t.stopListening : t.speakNow}
              className={
                'relative grid size-11 shrink-0 place-items-center rounded-full border transition disabled:opacity-40 ' +
                (listening
                  ? 'ai-listening border-transparent bg-red-500 text-white'
                  : 'border-border bg-background text-primary hover:border-primary')
              }
            >
              {listening ? <Square className="size-4 fill-current" /> : <Mic className="size-5" />}
            </button>
          )}
          <button
            type="submit"
            aria-label={t.send}
            disabled={!canType || busy || text.trim().length < 2}
            className="grid size-11 shrink-0 place-items-center rounded-full bg-gradient-to-br from-blue-600 to-violet-600 text-white disabled:opacity-40"
          >
            {busy ? <Loader2 className="size-5 animate-spin" /> : <Send className="size-5 rtl:-scale-x-100" />}
          </button>
        </div>
        {listening && (
          <p
            role="status"
            className="mt-1.5 flex items-center gap-1.5 text-xs font-semibold text-red-600 dark:text-red-400"
          >
            <span className="ai-wave" aria-hidden="true">
              <i />
              <i />
              <i />
              <i />
            </span>
            {t.listening}
          </p>
        )}
        {voiceError && (
          <p role="alert" className="mt-1.5 text-xs text-red-700 dark:text-red-300">
            {voiceError}
          </p>
        )}
        {!demo && aiReady && left !== null && (
          <p className="mt-1.5 text-[11px] text-muted-foreground">{t.left(left)}</p>
        )}
      </form>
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
    <div className="space-y-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-sm font-bold">{result.title}</h3>
        {!single && (
          <p className="shrink-0 text-[11px] text-muted-foreground">
            {result.truncated ? t.shown(result.rows.length, result.total) : t.results(result.total)}
          </p>
        )}
      </div>
      {result.filters && (
        <p className="flex flex-wrap items-center gap-1 text-[11px] text-muted-foreground">
          <span className="font-semibold">{t.understood}</span>
          {result.filters.map(f => (
            <span key={f} className="rounded-full bg-muted px-2 py-0.5">
              {cell(f)}
            </span>
          ))}
        </p>
      )}
      {single ? (
        <p className="text-3xl font-extrabold text-primary">
          {cell(result.rows[0][0])}
          <span className="ms-2 text-xs font-semibold text-muted-foreground">{result.columns[0].label}</span>
        </p>
      ) : result.rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t.empty}</p>
      ) : (
        <div
          tabIndex={0}
          role="region"
          aria-label={result.title}
          className="max-h-80 overflow-auto rounded-xl border border-border"
        >
          <table className="w-full min-w-max text-xs">
            <thead className="sticky top-0 bg-muted">
              <tr>
                {result.columns.map(c => (
                  <th key={c.label} scope="col" className="px-2.5 py-2 text-start font-bold">
                    {c.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {result.rows.map((row, i) => (
                <tr key={i} className="border-t border-border">
                  {row.map((v, j) => (
                    <td key={j} className="px-2.5 py-2">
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
          <summary className="cursor-pointer text-xs font-bold">
            {t.messagesTitle} ({cell(messages.length)})
          </summary>
          <ul className="mt-2 divide-y divide-border">
            {messages.map(m => (
              <li key={m.enrollmentId} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span className="text-xs font-semibold">{m.name}</span>
                <span className="flex items-center gap-1.5">
                  {m.link ? (
                    <a
                      href={m.link}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={ar.followUp.whatsappTo(m.name)}
                      className="inline-flex min-h-9 items-center gap-1 rounded-lg bg-emerald-600 px-2.5 text-xs font-bold text-white"
                    >
                      <MessageCircle className="size-3.5" />
                      {t.whatsapp}
                    </a>
                  ) : (
                    <span className="text-[11px] text-muted-foreground">{t.noPhone}</span>
                  )}
                  <button
                    type="button"
                    aria-label={ar.followUp.copyFor(m.name)}
                    className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-border bg-card px-2.5 text-xs font-semibold"
                    onClick={() =>
                      void navigator.clipboard
                        ?.writeText(m.message)
                        .then(() => setCopied(m.enrollmentId))
                        .catch(() => {})
                    }
                  >
                    {copied === m.enrollmentId ? (
                      <Check className="size-3.5 text-emerald-600" />
                    ) : (
                      <Copy className="size-3.5" />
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
