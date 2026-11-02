'use client';
import {useEffect, useState} from 'react';
import {Library, Loader2, Plus, Search, Trash2} from 'lucide-react';
import {ar} from '@/i18n/ar';
import {
  difficulties,
  newId,
  questionTypes,
  type BankItem,
  type BankQuestion,
  type BankList,
  type Difficulty,
  type Question,
} from '@/domain/quiz';
import {examToBank, guessAnswer, headerLabels, needsAnswer} from '@/domain/exam-bank';
import type {ExamQuestion, ExamStyle} from '@/domain/exams';
import {plainText} from '@/lib/rich-text';

const t = ar.questionBank;
// Questions saved in the demo during this visit (the demo has no database).
const demoSaved: BankItem[] = [];
const demoItems: BankItem[] = [
  {
    id: 'demo-1',
    subjectId: null,
    stage: 'الأول المتوسط',
    unit: 'الكسور',
    difficulty: 'easy',
    question: {
      id: 'b1',
      type: 'mcq',
      text: 'أيّ كسر يساوي النصف؟',
      points: 1,
      choices: [
        {id: 'a', text: '2/4'},
        {id: 'b', text: '1/3'},
      ],
      answer: 'a',
    },
    createdAt: '2026-10-01T08:00:00Z',
  },
  {
    id: 'demo-2',
    subjectId: null,
    stage: 'الأول المتوسط',
    unit: 'الكسور',
    difficulty: 'medium',
    question: {id: 'b2', type: 'tf', text: '3/3 يساوي واحدًا صحيحًا', points: 1, answer: true},
    createdAt: '2026-10-02T08:00:00Z',
  },
];
// «بنك الأسئلة»: browse and delete saved questions, or pick some to add to a quiz.
export function QuestionBank({
  workspaceId,
  subjects,
  demo,
  onPick,
}: {
  workspaceId: string;
  subjects: {id: string; name: string}[];
  demo: boolean;
  // Present when choosing questions for a quiz.
  onPick?: (questions: BankQuestion[]) => void;
}) {
  const [data, setData] = useState<BankList | null>(
      demo ? {enabled: true, stages: ['الأول المتوسط'], units: ['الكسور'], items: [...demoSaved, ...demoItems]} : null
    ),
    [filters, setFilters] = useState({subjectId: '', unit: '', difficulty: '' as Difficulty | '', search: ''}),
    [applied, setApplied] = useState(filters),
    [picked, setPicked] = useState<string[]>([]),
    [error, setError] = useState(''),
    [tick, setTick] = useState(0);
  useEffect(() => {
    if (demo) return;
    let alive = true;
    fetch(`/api/quizzes/bank?${new URLSearchParams({workspace: workspaceId, ...applied})}`, {cache: 'no-store'})
      .then(r => (r.ok ? r.json() : Promise.reject()))
      .then(
        d => alive && setData(d),
        () => alive && setError(t.error)
      );
    return () => {
      alive = false;
    };
  }, [workspaceId, applied, demo, tick]);
  const items = demo
    ? (data?.items ?? []).filter(
        i =>
          (!applied.difficulty || i.difficulty === applied.difficulty) &&
          (!applied.unit || i.unit === applied.unit) &&
          (!applied.search || i.question.text.includes(applied.search))
      )
    : (data?.items ?? []);
  async function remove(item: BankItem) {
    if (!confirm(t.removeConfirm)) return;
    if (demo) return setData(d => (d ? {...d, items: d.items.filter(x => x.id !== item.id)} : d));
    const r = await fetch('/api/quizzes/bank', {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({workspaceId, action: 'bank.delete', id: item.id}),
    });
    if (r.ok) setTick(n => n + 1);
    else setError(t.error);
  }
  return (
    <section aria-labelledby="bank-title" className="panel space-y-4 p-5">
      <h2 id="bank-title" className="flex items-center gap-2 text-lg font-bold">
        <Library className="size-5 text-primary" />
        {t.title}
      </h2>
      <form
        role="search"
        className="filter-bar p-0!"
        onSubmit={e => {
          e.preventDefault();
          setApplied(filters);
        }}
      >
        <label>
          {t.subject}
          <select
            className="control"
            value={filters.subjectId}
            onChange={e => setFilters({...filters, subjectId: e.target.value})}
          >
            <option value="">{t.all}</option>
            {subjects.map(s => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          {t.unit}
          <select
            className="control"
            value={filters.unit}
            onChange={e => setFilters({...filters, unit: e.target.value})}
          >
            <option value="">{t.all}</option>
            {(data?.units ?? []).map(u => (
              <option key={u} value={u}>
                {u}
              </option>
            ))}
          </select>
        </label>
        <label>
          {t.difficulty}
          <select
            className="control"
            value={filters.difficulty}
            onChange={e => setFilters({...filters, difficulty: e.target.value as Difficulty | ''})}
          >
            <option value="">{t.all}</option>
            {(Object.keys(difficulties) as Difficulty[]).map(d => (
              <option key={d} value={d}>
                {difficulties[d]}
              </option>
            ))}
          </select>
        </label>
        <label className="filter-wide">
          {t.search}
          <span className="flex gap-2">
            <input
              className="control"
              type="search"
              maxLength={100}
              value={filters.search}
              onChange={e => setFilters({...filters, search: e.target.value})}
            />
            <button className="btn-primary px-3" aria-label={t.apply}>
              <Search className="size-4" />
            </button>
          </span>
        </label>
      </form>
      {error && (
        <p role="alert" className="text-sm text-red-600">
          {error}
        </p>
      )}
      {!data ? (
        <Loader2 className="size-5 animate-spin" />
      ) : !items.length ? (
        <p className="text-sm text-muted-foreground">{t.empty}</p>
      ) : (
        <ul className="space-y-2">
          {items.map(i => (
            <li key={i.id} className="flex items-start gap-3 rounded-xl border border-border p-3 text-sm">
              {onPick && (
                <input
                  type="checkbox"
                  className="mt-1"
                  aria-label={`${t.pick}: ${i.question.text}`}
                  checked={picked.includes(i.id)}
                  onChange={e => setPicked(p => (e.target.checked ? [...p, i.id] : p.filter(x => x !== i.id)))}
                />
              )}
              <div className="min-w-0 flex-1">
                <p className="whitespace-pre-line leading-7">{i.question.text}</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  {questionTypes[i.question.type]} · {difficulties[i.difficulty]}
                  {i.unit && ` · ${i.unit}`}
                  {i.stage && ` · ${i.stage}`}
                  {i.subjectId && ` · ${subjects.find(s => s.id === i.subjectId)?.name ?? ''}`}
                </p>
              </div>
              {!onPick && data.enabled && (
                <button
                  className="icon-button"
                  aria-label={`${t.remove}: ${i.question.text}`}
                  onClick={() => void remove(i)}
                >
                  <Trash2 className="size-4" />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {onPick && (
        <button
          type="button"
          className="btn-primary gap-2"
          disabled={!picked.length}
          onClick={() => {
            // Fresh ids so a question picked twice, or next to its original, stays unique in the quiz.
            onPick(items.filter(i => picked.includes(i.id)).map(i => ({...i.question, id: newId()}) as BankQuestion));
            setPicked([]);
          }}
        >
          <Plus className="size-4" />
          {t.addPicked(picked.length)}
        </button>
      )}
    </section>
  );
}
// Saves the questions being written into the bank, with one label set for all of them.
export function SaveToBank({
  workspaceId,
  questions,
  subjectId,
  stage,
  demo,
}: {
  workspaceId: string;
  questions: Question[];
  subjectId: string | null;
  stage: string;
  demo: boolean;
}) {
  const [unit, setUnit] = useState(''),
    [difficulty, setDifficulty] = useState<Difficulty>('medium'),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState('');
  const ready = questions.filter(q => q.text.trim());
  return (
    <div className="flex flex-wrap items-end gap-3 rounded-xl bg-muted p-3 text-sm">
      <label className="field">
        <span>{t.unit}</span>
        <input className="control" maxLength={100} value={unit} onChange={e => setUnit(e.target.value)} />
      </label>
      <label className="field">
        <span>{t.difficulty}</span>
        <select className="control" value={difficulty} onChange={e => setDifficulty(e.target.value as Difficulty)}>
          {(Object.keys(difficulties) as Difficulty[]).map(d => (
            <option key={d} value={d}>
              {difficulties[d]}
            </option>
          ))}
        </select>
      </label>
      <button
        type="button"
        className="btn-secondary gap-2"
        disabled={busy || !ready.length}
        onClick={async () => {
          setBusy(true);
          setMessage('');
          try {
            if (!demo) {
              const r = await fetch('/api/quizzes/bank', {
                method: 'POST',
                headers: {'Content-Type': 'application/json'},
                body: JSON.stringify({
                  workspaceId,
                  action: 'bank.save',
                  items: ready.map(question => ({question, subjectId, stage, unit, difficulty})),
                }),
              });
              if (!r.ok) throw new Error();
            }
            setMessage(t.saved(ready.length));
          } catch {
            setMessage(t.error);
          } finally {
            setBusy(false);
          }
        }}
      >
        {busy ? <Loader2 className="size-4 animate-spin" /> : <Library className="size-4" />}
        {t.saveAll}
      </button>
      {message && (
        <span role="status" className="text-xs">
          {message}
        </span>
      )}
    </div>
  );
}

// One question of a paper saved to the bank. The bank needs the right choice of a choice question and the answer of
// a true/false one; they are read from the model answer when written there, otherwise the teacher picks them here.
export function SaveExamQuestion({
  workspaceId,
  demo,
  question,
  style,
  subjects,
  header,
  label,
  onClose,
}: {
  workspaceId: string;
  demo: boolean;
  question: ExamQuestion;
  style: ExamStyle;
  subjects: {id: string; name: string}[];
  header: {right: string; center: string; left: string};
  label: string;
  onClose: () => void;
}) {
  const labels = headerLabels(header);
  const guess = guessAnswer(question);
  const need = needsAnswer(question);
  const [subjectId, setSubjectId] = useState(
    () => subjects.find(s => labels.subject && (s.name === labels.subject || labels.subject.includes(s.name)))?.id ?? ''
  );
  const [stage, setStage] = useState(labels.stage),
    [unit, setUnit] = useState(''),
    [difficulty, setDifficulty] = useState<Difficulty>('medium'),
    [choice, setChoice] = useState<number | undefined>(guess.choice),
    [truth, setTruth] = useState<boolean | undefined>(guess.truth),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState(''),
    [done, setDone] = useState(false);
  const item = examToBank(question, style, {choice, truth});
  // The whole paper question goes with it (branches, model answers, verses); pictures are left out only when the
  // question would be too large to send.
  const paper = paperCopy(question);
  const options = question.options.map((o, i) => ({i, text: plainText(o).trim()})).filter(o => o.text);
  return (
    <div
      className="mt-2 space-y-2 rounded-xl border border-primary/25 bg-primary/5 p-3 text-sm"
      role="group"
      aria-label={`${t.saveOne}: ${label}`}
    >
      <div className="flex flex-wrap items-end gap-2">
        {subjects.length > 0 && (
          <label className="field">
            <span className="text-xs">{t.subject}</span>
            <select className="control !min-h-9" value={subjectId} onChange={e => setSubjectId(e.target.value)}>
              <option value="">{t.all}</option>
              {subjects.map(s => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className="field">
          <span className="text-xs">{t.stage}</span>
          <input className="control !min-h-9" maxLength={60} value={stage} onChange={e => setStage(e.target.value)} />
        </label>
        <label className="field">
          <span className="text-xs">{t.unit}</span>
          <input className="control !min-h-9" maxLength={100} value={unit} onChange={e => setUnit(e.target.value)} />
        </label>
        <label className="field">
          <span className="text-xs">{t.difficulty}</span>
          <select
            className="control !min-h-9"
            value={difficulty}
            onChange={e => setDifficulty(e.target.value as Difficulty)}
          >
            {(Object.keys(difficulties) as Difficulty[]).map(d => (
              <option key={d} value={d}>
                {difficulties[d]}
              </option>
            ))}
          </select>
        </label>
        {need === 'choice' && (
          <label className="field">
            <span className="text-xs">{t.rightChoice}</span>
            <select
              className="control !min-h-9"
              value={choice ?? ''}
              onChange={e => setChoice(e.target.value === '' ? undefined : Number(e.target.value))}
            >
              <option value="">{t.pickRight}</option>
              {options.map(o => (
                <option key={o.i} value={o.i}>
                  {o.text.slice(0, 60)}
                </option>
              ))}
            </select>
          </label>
        )}
        {need === 'truth' && (
          <label className="field">
            <span className="text-xs">{t.rightChoice}</span>
            <select
              className="control !min-h-9"
              value={truth === undefined ? '' : String(truth)}
              onChange={e => setTruth(e.target.value === '' ? undefined : e.target.value === 'true')}
            >
              <option value="">{t.pickRight}</option>
              <option value="true">{t.true}</option>
              <option value="false">{t.false}</option>
            </select>
          </label>
        )}
      </div>
      {item && (
        <p className="text-xs text-muted-foreground">
          {t.savedAs(questionTypes[item.type])}
          {paper.trimmed && ` ${t.noPictures}`}
        </p>
      )}
      {!item && <p className="text-xs text-amber-800 dark:text-amber-200">{need ? t.needRight : t.needText}</p>}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          className="btn-secondary gap-2"
          disabled={busy || !item || done}
          onClick={async () => {
            if (!item) return;
            setBusy(true);
            setMessage('');
            try {
              if (demo)
                demoSaved.unshift({
                  id: `demo-${Date.now()}`,
                  subjectId: subjectId || null,
                  stage,
                  unit,
                  difficulty,
                  question: {...item, paper: paper.question},
                  createdAt: new Date().toISOString(),
                });
              if (!demo) {
                const r = await fetch('/api/quizzes/bank', {
                  method: 'POST',
                  headers: {'Content-Type': 'application/json'},
                  body: JSON.stringify({
                    workspaceId,
                    action: 'bank.save',
                    items: [
                      {question: item, subjectId: subjectId || null, stage, unit, difficulty, paper: paper.question},
                    ],
                  }),
                });
                if (!r.ok) throw new Error();
              }
              setDone(true);
              setMessage(t.saved(1));
            } catch {
              setMessage(t.error);
            } finally {
              setBusy(false);
            }
          }}
        >
          {busy ? <Loader2 className="size-4 animate-spin" /> : <Library className="size-4" />}
          {t.saveOne}
        </button>
        <button type="button" className="btn-secondary" onClick={onClose}>
          {done ? t.close : t.cancel}
        </button>
        {message && (
          <span role="status" className="text-xs">
            {message}
          </span>
        )}
      </div>
    </div>
  );
}

const PAPER_LIMIT = 400_000;
function paperCopy(q: ExamQuestion): {question: ExamQuestion; trimmed: boolean} {
  if (JSON.stringify(q).length <= PAPER_LIMIT) return {question: q, trimmed: false};
  return {
    question: {
      ...q,
      image: '',
      children: q.children.map(b => ({...b, image: '', children: b.children.map(p => ({...p, image: ''}))})),
    },
    trimmed: true,
  };
}
