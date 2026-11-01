'use client';
import {useEffect, useState} from 'react';
import {Library, Loader2, Plus, Search, Trash2} from 'lucide-react';
import {ar} from '@/i18n/ar';
import {
  difficulties,
  newId,
  questionTypes,
  type BankItem,
  type BankList,
  type Difficulty,
  type Question,
} from '@/domain/quiz';

const t = ar.questionBank;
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
  onPick?: (questions: Question[]) => void;
}) {
  const [data, setData] = useState<BankList | null>(
      demo ? {enabled: true, stages: ['الأول المتوسط'], units: ['الكسور'], items: demoItems} : null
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
            onPick(items.filter(i => picked.includes(i.id)).map(i => ({...i.question, id: newId()}) as Question));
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
