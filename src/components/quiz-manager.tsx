'use client';
import {useEffect, useMemo, useState} from 'react';
import {ArrowRight, Copy, Loader2, Plus, QrCode, Trash2} from 'lucide-react';
import {ar} from '@/i18n/ar';
import {suggestTestName} from '@/domain/test-name';
import {appendText, DictateButton} from './dictate-button';
import type {AcademicSnapshot} from '@/domain/academic';
import {
  newId,
  questionTypes,
  type Attempt,
  type Question,
  type QuestionType,
  type Quiz,
  type QuizCommand,
  type QuizResults,
  type QuizSnapshot,
  quizQuestion,
} from '@/domain/quiz';
import dynamic from 'next/dynamic';
// Paper copies, the question bank, moving results to grades and the AI questions open from a quiz, not the list.
const QuizTransfer = dynamic(() => import('./quiz-transfer').then(m => m.QuizTransfer));
const QuestionBank = dynamic(() => import('./question-bank').then(m => m.QuestionBank));
const SaveToBank = dynamic(() => import('./question-bank').then(m => m.SaveToBank));
const QuizPaper = dynamic(() => import('./quiz-paper').then(m => m.QuizPaper));
const AiQuestions = dynamic(() => import('./ai-tools').then(m => m.AiQuestions));

const t = ar.quizzes;
type Body = QuizCommand extends infer C ? (C extends unknown ? Omit<C, 'workspaceId' | 'operationId'> : never) : never;
type View =
  | {kind: 'list'}
  | {kind: 'edit'; quiz: Quiz | null}
  | {kind: 'share'; id: string}
  | {kind: 'results'; id: string}
  | {kind: 'bank'}
  | {kind: 'paper'; id: string};
const errorText = (code: string) => (t.errors as Record<string, string>)[code] ?? t.errors.default;
const blank = (type: QuestionType): Question =>
  type === 'mcq'
    ? {
        id: newId(),
        type,
        text: '',
        points: 1,
        choices: [
          {id: 'a', text: ''},
          {id: 'b', text: ''},
        ],
        answer: 'a',
      }
    : type === 'tf'
      ? {id: newId(), type, text: '', points: 1, answer: true}
      : type === 'short'
        ? {id: newId(), type, text: '', points: 1, answer: ['']}
        : {id: newId(), type, text: '', points: 5};
const local = (iso: string | null) =>
  iso ? new Date(new Date(iso).getTime() - new Date().getTimezoneOffset() * 6e4).toISOString().slice(0, 16) : '';
// «الاختبارات الإلكترونية»: write a quiz for a section, open it, share its link or QR code, read and mark the results.
export function QuizManager({
  workspaceId,
  initial,
  academic,
  demo = false,
  demoResults,
}: {
  workspaceId: string;
  initial: QuizSnapshot;
  academic: AcademicSnapshot;
  demo?: boolean;
  demoResults?: QuizResults;
}) {
  const [state, setState] = useState(initial),
    [view, setView] = useState<View>({kind: 'list'}),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [notice, setNotice] = useState('');
  const year = academic.years.find(y => y.isCurrent) ?? academic.years[0];
  const sections = useMemo(
    () =>
      academic.sections
        .filter(
          s => !s.archived && academic.classes.some(c => c.id === s.classId && c.yearId === year?.id && !c.archived)
        )
        .map(s => ({id: s.id, label: `${academic.classes.find(c => c.id === s.classId)?.name ?? ''} · ${s.name}`})),
    [academic, year?.id]
  );
  const sectionName = (id: string) => sections.find(s => s.id === id)?.label ?? '';
  async function send(cmd: Body, done: string, demoApply?: (s: QuizSnapshot) => QuizSnapshot): Promise<string | null> {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      let id: string | null = null;
      if (demo) {
        if (demoApply) setState(demoApply);
        id = 'id' in cmd && cmd.id ? cmd.id : null;
      } else {
        const r = await fetch('/api/quizzes', {
          method: 'POST',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify({...cmd, workspaceId, operationId: crypto.randomUUID()}),
        });
        const body = await r.json();
        if (!r.ok) throw new Error(body.error?.code ?? '');
        setState(body.state);
        id = body.id;
      }
      setNotice(done);
      return id ?? '';
    } catch (e) {
      setError(errorText(e instanceof Error ? e.message : ''));
      return null;
    } finally {
      setBusy(false);
    }
  }
  const quizOf = (id: string) => state.quizzes.find(q => q.id === id);
  const status = (q: Quiz, next: Quiz['status']) =>
    send({action: 'quiz.status', id: q.id, baseVersion: q.version, status: next}, t.saved, s => ({
      ...s,
      quizzes: s.quizzes.map(x =>
        x.id === q.id ? {...x, status: next, open: next === 'open', version: x.version + 1} : x
      ),
    }));
  return (
    <div className="space-y-5">
      {demo && <p className="demo-banner">{ar.demoNotice}</p>}
      <div className="page-head">
        <div>
          <h1>{t.title}</h1>
          <p className="max-w-2xl">{t.hint}</p>
        </div>
        {view.kind === 'list' && (
          <div className="flex flex-wrap gap-2">
            <button className="btn-secondary" onClick={() => setView({kind: 'bank'})}>
              {ar.questionBank.title}
            </button>
            {state.enabled && (
              <button
                className="btn-primary gap-2"
                onClick={() => setView({kind: 'edit', quiz: null})}
                disabled={!sections.length}
              >
                <Plus className="size-4" />
                {t.create}
              </button>
            )}
          </div>
        )}
      </div>
      {!state.enabled && (
        <p role="note" className="rounded-xl border border-primary/30 bg-primary/6 p-4 text-sm leading-7">
          {t.locked}{' '}
          <a
            className="font-semibold text-primary underline-offset-4 hover:underline"
            href={`/subscription?workspace=${workspaceId}`}
          >
            {t.lockedLink}
          </a>
        </p>
      )}
      {error && (
        <p role="alert" className="rounded-xl border border-danger/30 bg-danger/8 p-3 text-sm text-danger">
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="rounded-xl border border-success/30 bg-success/8 p-3 text-sm text-success">
          {notice}
        </p>
      )}
      {view.kind !== 'list' && (
        <button className="btn-secondary gap-2" onClick={() => (setView({kind: 'list'}), setNotice(''))}>
          <ArrowRight className="size-4" />
          {t.back}
        </button>
      )}
      {view.kind === 'list' &&
        (state.quizzes.length ? (
          <ul className="space-y-3">
            {state.quizzes.map(q => (
              <li key={q.id} className="panel flex flex-wrap items-center gap-3 p-4">
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-2 font-bold">
                    {q.title}
                    <QuizBadge quiz={q} />
                  </p>
                  <p className="mt-1 text-sm text-muted-foreground">
                    {[
                      academic.subjects.find(x => x.id === q.subjectId)?.name,
                      sectionName(q.sectionId),
                      t.card.questions(
                        q.questions.length,
                        q.questions.reduce((n, x) => n + (Number(x.points) || 0), 0)
                      ),
                      q.timeLimit ? t.card.minutes(q.timeLimit) : t.card.noLimit,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {[
                      q.opensAt && t.card.opens(when(q.opensAt)),
                      q.closesAt && t.card.closes(when(q.closesAt)),
                      t.attempts(q.attempts),
                      q.toGrade > 0 && t.toGrade(q.toGrade),
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  {state.enabled && (
                    <button className="btn-secondary" disabled={busy} onClick={() => setView({kind: 'edit', quiz: q})}>
                      {t.edit}
                    </button>
                  )}
                  <button className="btn-secondary" onClick={() => setView({kind: 'results', id: q.id})}>
                    {t.results}
                  </button>
                  {q.questions.length > 0 && (
                    <button className="btn-secondary" onClick={() => setView({kind: 'paper', id: q.id})}>
                      {ar.quizPaper.button}
                    </button>
                  )}
                  {q.status !== 'draft' && (
                    <button className="btn-secondary gap-1" onClick={() => setView({kind: 'share', id: q.id})}>
                      <QrCode className="size-4" />
                      {t.share}
                    </button>
                  )}
                  {state.enabled &&
                    (q.status === 'open' ? (
                      <button className="btn-secondary" disabled={busy} onClick={() => status(q, 'closed')}>
                        {t.close}
                      </button>
                    ) : (
                      <button
                        className="btn-primary"
                        disabled={busy || !q.questions.length}
                        onClick={() => status(q, 'open')}
                      >
                        {q.status === 'closed' ? t.reopen : t.open}
                      </button>
                    ))}
                  {state.enabled && (
                    <button
                      className="icon-button"
                      aria-label={`${t.remove}: ${q.title}`}
                      disabled={busy}
                      onClick={() => {
                        if (confirm(t.removeConfirm))
                          void send({action: 'quiz.delete', id: q.id}, t.saved, s => ({
                            ...s,
                            quizzes: s.quizzes.filter(x => x.id !== q.id),
                          }));
                      }}
                    >
                      <Trash2 className="size-4" />
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="panel p-6 text-sm text-muted-foreground">{t.empty}</p>
        ))}
      {view.kind === 'edit' && (
        <QuizEditor
          workspaceId={workspaceId}
          demo={demo}
          stageOf={id =>
            academic.classes.find(c => c.id === academic.sections.find(x => x.id === id)?.classId)?.name ?? ''
          }
          quiz={view.quiz}
          sections={sections}
          subjects={academic.subjects.filter(s => !s.archived)}
          busy={busy}
          onSave={async body => {
            const id = await send(body, t.saved, s => {
              const now = new Date().toISOString();
              const old = s.quizzes.find(x => x.id === body.id);
              const q: Quiz = {
                ...(old ?? {
                  status: 'draft',
                  open: false,
                  attempts: 0,
                  toGrade: 0,
                  token: '0'.repeat(24),
                  createdAt: now,
                  version: 0,
                  id: crypto.randomUUID(),
                }),
                sectionId: body.sectionId,
                subjectId: body.subjectId ?? null,
                title: body.title,
                instructions: body.instructions,
                questions: body.questions as Question[],
                opensAt: body.opensAt || null,
                closesAt: body.closesAt || null,
                timeLimit: body.timeLimit ?? null,
                attemptsAllowed: body.attemptsAllowed,
                shuffle: body.shuffle,
                showScore: body.showScore,
                version: (old?.version ?? 0) + 1,
              } as Quiz;
              return {...s, quizzes: [q, ...s.quizzes.filter(x => x.id !== q.id)]};
            });
            if (id !== null) setView({kind: 'list'});
          }}
        />
      )}
      {view.kind === 'share' && quizOf(view.id) && (
        <Share
          quiz={quizOf(view.id)!}
          busy={busy}
          relink={q => send({action: 'quiz.relink', id: q.id, baseVersion: q.version}, t.saved)}
          note={setNotice}
        />
      )}
      {view.kind === 'results' && quizOf(view.id) && (
        <Results
          workspaceId={workspaceId}
          quiz={quizOf(view.id)!}
          demo={demo}
          demoResults={demoResults}
          onMark={send}
        />
      )}
      {view.kind === 'paper' && quizOf(view.id) && (
        <QuizPaper quiz={quizOf(view.id)!} place={sectionName(quizOf(view.id)!.sectionId)} />
      )}
      {view.kind === 'bank' && (
        <QuestionBank workspaceId={workspaceId} subjects={academic.subjects.filter(s => !s.archived)} demo={demo} />
      )}
      {view.kind === 'results' && quizOf(view.id) && (
        <QuizTransfer
          workspaceId={workspaceId}
          quizId={view.id}
          classId={academic.sections.find(s => s.id === quizOf(view.id)!.sectionId)?.classId ?? null}
          subjectId={quizOf(view.id)!.subjectId}
          demo={demo}
        />
      )}
    </div>
  );
}

function QuizEditor({
  workspaceId,
  demo,
  stageOf,
  quiz,
  sections,
  subjects,
  busy,
  onSave,
}: {
  workspaceId: string;
  demo: boolean;
  // The class name of a section: the bank's «stage» label.
  stageOf: (sectionId: string) => string;
  quiz: Quiz | null;
  sections: {id: string; label: string}[];
  subjects: {id: string; name: string}[];
  busy: boolean;
  onSave: (b: Extract<Body, {action: 'quiz.save'}>) => void;
}) {
  const [title, setTitle] = useState(quiz?.title ?? ''),
    [sectionId, setSectionId] = useState(quiz?.sectionId ?? sections[0]?.id ?? ''),
    [subjectId, setSubjectId] = useState(quiz?.subjectId ?? ''),
    [instructions, setInstructions] = useState(quiz?.instructions ?? ''),
    [timeLimit, setTimeLimit] = useState(quiz?.timeLimit ? String(quiz.timeLimit) : ''),
    [attempts, setAttempts] = useState(quiz?.attemptsAllowed ?? 1),
    [opensAt, setOpensAt] = useState(local(quiz?.opensAt ?? null)),
    [closesAt, setClosesAt] = useState(local(quiz?.closesAt ?? null)),
    [shuffle, setShuffle] = useState(quiz?.shuffle ?? false),
    [showScore, setShowScore] = useState(quiz?.showScore ?? true),
    [questions, setQuestions] = useState<Question[]>(quiz?.questions ?? [blank('mcq')]),
    [picking, setPicking] = useState(false);
  const locked = (quiz?.attempts ?? 0) > 0;
  const suggested = suggestTestName({
    subject: subjects.find(x => x.id === subjectId)?.name,
    className: sections.find(x => x.id === sectionId)?.label.replace(' · ', ' '),
    kind: 'اختبار',
  });
  const total = questions.reduce((n, q) => n + (Number(q.points) || 0), 0);
  const update = (i: number, q: Question) => setQuestions(all => all.map((x, k) => (k === i ? q : x)));
  return (
    <form
      className="space-y-5"
      onSubmit={e => {
        e.preventDefault();
        onSave({
          action: 'quiz.save',
          ...(quiz ? {id: quiz.id, baseVersion: quiz.version} : {}),
          sectionId,
          subjectId: subjectId || null,
          title: title.trim() || suggested,
          instructions,
          questions: questions.map(q =>
            q.type === 'short' ? {...q, answer: q.answer.map(a => a.trim()).filter(Boolean)} : q
          ),
          opensAt: opensAt ? new Date(opensAt).toISOString() : '',
          closesAt: closesAt ? new Date(closesAt).toISOString() : '',
          timeLimit: timeLimit ? Number(timeLimit) : null,
          attemptsAllowed: attempts,
          shuffle,
          showScore,
        });
      }}
    >
      <section className="panel grid gap-4 p-5 sm:grid-cols-2">
        <label className="field sm:col-span-2">
          <span>{t.fields.title}</span>
          <input
            className="control"
            maxLength={150}
            value={title}
            placeholder={suggested}
            onChange={e => setTitle(e.target.value)}
          />
          {!title.trim() && <small className="text-xs text-muted-foreground">{t.fields.titleHint(suggested)}</small>}
        </label>
        <label className="field">
          <span>{t.fields.section}</span>
          <select className="control" value={sectionId} onChange={e => setSectionId(e.target.value)}>
            {sections.map(s => (
              <option key={s.id} value={s.id}>
                {s.label}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>{t.fields.subject}</span>
          <select className="control" value={subjectId} onChange={e => setSubjectId(e.target.value)}>
            <option value="">{t.fields.noSubject}</option>
            {subjects.map(s => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </label>
        <label className="field sm:col-span-2">
          <span>{t.fields.instructions}</span>
          <textarea
            className="control min-h-16"
            maxLength={1000}
            value={instructions}
            onChange={e => setInstructions(e.target.value)}
          />
        </label>
        <label className="field">
          <span>{t.fields.timeLimit}</span>
          <input
            className="control"
            type="number"
            min={1}
            max={300}
            value={timeLimit}
            onChange={e => setTimeLimit(e.target.value)}
          />
        </label>
        <label className="field">
          <span>{t.fields.attempts}</span>
          <input
            className="control"
            type="number"
            min={1}
            max={5}
            value={attempts}
            onChange={e => setAttempts(Number(e.target.value) || 1)}
          />
        </label>
        <label className="field">
          <span>{t.fields.opensAt}</span>
          <input className="control" type="datetime-local" value={opensAt} onChange={e => setOpensAt(e.target.value)} />
        </label>
        <label className="field">
          <span>{t.fields.closesAt}</span>
          <input
            className="control"
            type="datetime-local"
            value={closesAt}
            onChange={e => setClosesAt(e.target.value)}
          />
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={shuffle} onChange={e => setShuffle(e.target.checked)} />
          {t.fields.shuffle}
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={showScore} onChange={e => setShowScore(e.target.checked)} />
          {t.fields.showScore}
        </label>
      </section>
      <section aria-labelledby="questions-title" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="questions-title" className="text-lg font-bold">
            {t.questions} <span className="text-sm font-normal text-muted-foreground">· {t.total(total)}</span>
          </h2>
        </div>
        {locked && <p className="rounded-xl bg-warning/10 p-3 text-sm">{t.answeredLock}</p>}
        <fieldset disabled={locked} className="space-y-3">
          {questions.map((q, i) => (
            <QuestionEditor
              key={q.id}
              index={i}
              q={q}
              onChange={x => update(i, x)}
              onRemove={() => setQuestions(all => all.filter((_, k) => k !== i))}
            />
          ))}
          <div className="flex flex-wrap gap-2">
            {(Object.keys(questionTypes) as QuestionType[]).map(type => (
              <button
                key={type}
                type="button"
                className="btn-secondary gap-1"
                onClick={() => setQuestions(all => [...all, blank(type)])}
              >
                <Plus className="size-4" />
                {questionTypes[type]}
              </button>
            ))}
            <button type="button" className="btn-secondary" onClick={() => setPicking(p => !p)} aria-expanded={picking}>
              {ar.questionBank.fromBank}
            </button>
          </div>
        </fieldset>
        {picking && !locked && (
          <QuestionBank
            workspaceId={workspaceId}
            subjects={subjects}
            demo={demo}
            onPick={picked => {
              setQuestions(all => [...all.filter(q => q.text.trim()), ...picked.map(quizQuestion)]);
              setPicking(false);
            }}
          />
        )}
        {!locked && (
          <AiQuestions
            workspaceId={workspaceId}
            stage={stageOf(sectionId)}
            subject={subjects.find(x => x.id === subjectId)?.name ?? ''}
            demo={demo}
            onAdd={added => setQuestions(all => [...all.filter(q => q.text.trim()), ...added])}
          />
        )}
        <SaveToBank
          workspaceId={workspaceId}
          questions={questions}
          subjectId={subjectId || null}
          stage={stageOf(sectionId)}
          demo={demo}
        />
      </section>
      <button className="btn-primary gap-2" disabled={busy || !sectionId}>
        {busy && <Loader2 className="size-4 animate-spin" />}
        {t.save}
      </button>
    </form>
  );
}

function QuestionEditor({
  index,
  q,
  onChange,
  onRemove,
}: {
  index: number;
  q: Question;
  onChange: (q: Question) => void;
  onRemove: () => void;
}) {
  return (
    <div className="panel space-y-3 p-4">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm font-semibold">
          {index + 1}. {questionTypes[q.type]}
        </p>
        <button
          type="button"
          className="icon-button"
          aria-label={`${t.removeQuestion} ${index + 1}`}
          onClick={onRemove}
        >
          <Trash2 className="size-4" />
        </button>
      </div>
      <div className="grid gap-3 sm:grid-cols-[1fr_7rem]">
        <div className="field">
          <span className="flex items-center justify-between gap-2">
            <label htmlFor={`text-${q.id}`}>{t.questionText}</label>
            <DictateButton label={t.questionText} onText={v => onChange({...q, text: appendText(q.text, v)})} />
          </span>
          <textarea
            id={`text-${q.id}`}
            className="control min-h-16 leading-7"
            maxLength={4000}
            value={q.text}
            onChange={e => onChange({...q, text: e.target.value})}
          />
        </div>
        <label className="field">
          <span>{t.points}</span>
          <input
            className="control"
            type="number"
            min={0.5}
            max={100}
            step={0.5}
            value={q.points}
            onChange={e => onChange({...q, points: Number(e.target.value)})}
          />
        </label>
      </div>
      {q.type === 'mcq' && (
        <fieldset className="space-y-2">
          <legend className="text-[13px] font-semibold">{t.choices}</legend>
          {q.choices.map((c, k) => (
            <div key={c.id} className="flex items-center gap-2">
              <input
                type="radio"
                name={`answer-${q.id}`}
                aria-label={`${t.correct}: ${t.choice(k + 1)}`}
                checked={q.answer === c.id}
                onChange={() => onChange({...q, answer: c.id})}
              />
              <input
                className="control"
                aria-label={t.choice(k + 1)}
                maxLength={1000}
                value={c.text}
                onChange={e =>
                  onChange({...q, choices: q.choices.map(x => (x.id === c.id ? {...x, text: e.target.value} : x))})
                }
              />
              <DictateButton
                label={t.choice(k + 1)}
                onText={v =>
                  onChange({
                    ...q,
                    choices: q.choices.map(x => (x.id === c.id ? {...x, text: appendText(x.text, v)} : x)),
                  })
                }
              />
              {q.choices.length > 2 && (
                <button
                  type="button"
                  className="icon-button"
                  aria-label={`${t.remove} ${t.choice(k + 1)}`}
                  onClick={() => {
                    const choices = q.choices.filter(x => x.id !== c.id);
                    onChange({...q, choices, answer: q.answer === c.id ? choices[0].id : q.answer});
                  }}
                >
                  <Trash2 className="size-4" />
                </button>
              )}
            </div>
          ))}
          {q.choices.length < 8 && (
            <button
              type="button"
              className="btn-secondary gap-1"
              onClick={() => onChange({...q, choices: [...q.choices, {id: newId(), text: ''}]})}
            >
              <Plus className="size-4" />
              {t.addChoice}
            </button>
          )}
        </fieldset>
      )}
      {q.type === 'tf' && (
        <fieldset className="flex gap-3">
          <legend className="mb-2 text-[13px] font-semibold">{t.correct}</legend>
          {[true, false].map(v => (
            <label key={String(v)} className="flex items-center gap-2 text-sm">
              <input
                type="radio"
                name={`tf-${q.id}`}
                checked={q.answer === v}
                onChange={() => onChange({...q, answer: v})}
              />
              {v ? ar.quizTaker.true : ar.quizTaker.false}
            </label>
          ))}
        </fieldset>
      )}
      {q.type === 'short' && (
        <label className="field">
          <span>{t.accepted}</span>
          <textarea
            className="control min-h-16"
            value={q.answer.join('\n')}
            onChange={e => onChange({...q, answer: e.target.value.split('\n')})}
          />
        </label>
      )}
      {q.type === 'essay' && <p className="text-xs text-muted-foreground">{t.essayHint}</p>}
    </div>
  );
}

function Share({
  quiz,
  busy,
  relink,
  note,
}: {
  quiz: Quiz;
  busy: boolean;
  relink: (q: Quiz) => void;
  note: (s: string) => void;
}) {
  const [qr, setQr] = useState('');
  const link = typeof window === 'undefined' ? '' : `${window.location.origin}/q/${quiz.token}`;
  useEffect(() => {
    let alive = true;
    void import('qrcode').then(m =>
      m.toDataURL(link, {margin: 1, width: 320, errorCorrectionLevel: 'M'}).then(
        url => alive && setQr(url),
        () => {}
      )
    );
    return () => {
      alive = false;
    };
  }, [link]);
  return (
    <section className="panel space-y-4 p-5" aria-labelledby="share-title">
      <h2 id="share-title" className="text-lg font-bold">
        {t.share} · {quiz.title}
      </h2>
      <div className="flex flex-wrap items-center gap-2">
        <input
          className="control flex-1"
          dir="ltr"
          readOnly
          value={link}
          aria-label={t.copy}
          onFocus={e => e.currentTarget.select()}
        />
        <button
          className="btn-primary gap-1"
          onClick={() =>
            void navigator.clipboard?.writeText(link).then(
              () => note(t.copied),
              () => {}
            )
          }
        >
          <Copy className="size-4" />
          {t.copy}
        </button>
      </div>
      {/* eslint-disable-next-line @next/next/no-img-element -- generated in the browser */}
      {qr && <img src={qr} alt={t.qr} className="mx-auto size-64 rounded-xl border border-border bg-white p-2" />}
      <button className="btn-secondary" disabled={busy} onClick={() => relink(quiz)}>
        {t.relink}
      </button>
    </section>
  );
}

function Results({
  workspaceId,
  quiz,
  demo,
  demoResults,
  onMark,
}: {
  workspaceId: string;
  quiz: Quiz;
  demo: boolean;
  demoResults?: QuizResults;
  onMark: (cmd: Body, done: string) => Promise<string | null>;
}) {
  const [data, setData] = useState<QuizResults | null>(demo ? (demoResults ?? {quiz, attempts: [], roster: []}) : null),
    [error, setError] = useState(''),
    [tick, setTick] = useState(0),
    [marks, setMarks] = useState<Record<string, Record<string, string>>>({});
  useEffect(() => {
    if (demo) return;
    let alive = true;
    fetch(`/api/quizzes?${new URLSearchParams({workspace: workspaceId, results: quiz.id})}`, {cache: 'no-store'})
      .then(r => (r.ok ? r.json() : Promise.reject()))
      .then(
        d => alive && setData(d),
        () => alive && setError(t.errors.default)
      );
    return () => {
      alive = false;
    };
  }, [workspaceId, quiz.id, demo, tick]);
  if (error) return <p role="alert">{error}</p>;
  if (!data)
    return (
      <p role="status" className="flex items-center gap-2 text-sm">
        <Loader2 className="size-4 animate-spin" />
      </p>
    );
  const qs = data.quiz.questions;
  const stats = qs.map(q => {
    const marked = data.attempts.filter(a => typeof a.marks[q.id] === 'number');
    const right = marked.filter(a => (a.marks[q.id] ?? 0) >= q.points).length;
    return {q, rate: marked.length ? Math.round((right / marked.length) * 100) : null};
  });
  const essays = qs.filter(q => q.type === 'essay');
  const saveMarks = async (a: Attempt) => {
    const m = Object.fromEntries(
      Object.entries(marks[a.id] ?? {})
        .filter(([, v]) => v !== '')
        .map(([k, v]) => [k, Number(v)])
    );
    if (!Object.keys(m).length) return;
    const ok = await onMark({action: 'attempt.mark', attemptId: a.id, baseVersion: a.version, marks: m}, t.saved);
    if (ok !== null) setTick(n => n + 1);
  };
  return (
    <section className="space-y-5" aria-labelledby="results-title">
      <h2 id="results-title" className="text-lg font-bold">
        {t.resultsTitle} · {quiz.title}
      </h2>
      {!data.attempts.length ? (
        <p className="panel p-6 text-sm text-muted-foreground">{t.noResults}</p>
      ) : (
        <>
          <div className="panel overflow-x-auto">
            <table className="w-full min-w-[560px] text-sm">
              <thead>
                <tr className="text-xs text-muted-foreground">
                  <th scope="col" className="p-3 text-start">
                    {t.student}
                  </th>
                  <th scope="col" className="p-3 text-start">
                    {t.score}
                  </th>
                  <th scope="col" className="p-3 text-start">
                    {t.submittedAt}
                  </th>
                  {essays.length > 0 && (
                    <th scope="col" className="p-3 text-start">
                      {t.markEssay}
                    </th>
                  )}
                </tr>
              </thead>
              <tbody>
                {data.attempts.map(a => (
                  <tr key={a.id} className="border-t border-border align-top">
                    <td className="p-3">
                      <p className="font-semibold">{a.student ?? a.name}</p>
                      {!a.student && <p className="text-xs text-warning">{t.notMatched}</p>}
                    </td>
                    <td className="p-3 font-bold tabular-nums">
                      {a.score === null ? '—' : `${Number(a.score)} / ${Number(a.maxScore)}`}
                    </td>
                    <td className="p-3 text-xs">
                      {a.submittedAt &&
                        new Date(a.submittedAt).toLocaleString('ar-IQ', {
                          timeZone: 'Asia/Baghdad',
                          dateStyle: 'short',
                          timeStyle: 'short',
                        })}
                    </td>
                    {essays.length > 0 && (
                      <td className="space-y-2 p-3">
                        {essays.map(q => (
                          <div key={q.id} className="space-y-1">
                            <p className="whitespace-pre-line rounded-lg bg-muted p-2 text-xs leading-6">
                              {(a.answers[q.id] as string) || t.notAnswered}
                            </p>
                            <input
                              className="control w-24"
                              type="number"
                              min={0}
                              max={q.points}
                              step={0.5}
                              aria-label={`${t.markEssay}: ${a.student ?? a.name}`}
                              defaultValue={a.marks[q.id] ?? ''}
                              onChange={e => setMarks(m => ({...m, [a.id]: {...m[a.id], [q.id]: e.target.value}}))}
                            />
                          </div>
                        ))}
                        <button className="btn-secondary" onClick={() => void saveMarks(a)}>
                          {t.saveMarks}
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="panel space-y-2 p-4">
            <h3 className="text-sm font-bold">{t.perQuestion}</h3>
            <ol className="space-y-1 text-sm">
              {stats.map(({q, rate}, i) => (
                <li key={q.id} className="flex items-center gap-3">
                  <span className="w-6 text-muted-foreground">{i + 1}</span>
                  <span className="min-w-0 flex-1 truncate">{q.text}</span>
                  <span className="tabular-nums font-semibold">{rate === null ? '—' : `${rate}%`}</span>
                </li>
              ))}
            </ol>
          </div>
        </>
      )}
    </section>
  );
}

const when = (iso: string) =>
  new Date(iso).toLocaleString('ar-IQ-u-nu-latn', {day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit'});
// Draft, open, scheduled (opens later), ended (its closing time passed) or closed, each in its own colour.
function QuizBadge({quiz: q}: {quiz: Quiz}) {
  const [now] = useState(() => Date.now());
  const state =
    q.status !== 'open'
      ? q.status
      : q.opensAt && Date.parse(q.opensAt) > now
        ? 'scheduled'
        : q.closesAt && Date.parse(q.closesAt) <= now
          ? 'ended'
          : 'open';
  const tone: Record<string, string> = {
    draft: 'bg-muted text-muted-foreground',
    open: 'bg-success/12 text-success',
    scheduled: 'bg-warning/12 text-warning',
    ended: 'bg-muted text-muted-foreground',
    closed: 'bg-danger/10 text-danger',
  };
  return <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${tone[state]}`}>{t.status[state]}</span>;
}
