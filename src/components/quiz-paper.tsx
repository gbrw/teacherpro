'use client';
import {useEffect, useState} from 'react';
import {createPortal} from 'react-dom';
import {Printer} from 'lucide-react';
import {ar} from '@/i18n/ar';
import {seededOrder, type Question, type Quiz} from '@/domain/quiz';

const t = ar.quizPaper;
const letters = ['أ', 'ب', 'ج', 'د', 'هـ', 'و', 'ز', 'ح'];
const modelNames = ['أ', 'ب', 'ج', 'د'];
// One printed model: questions (and choices) in an order of its own; model أ keeps the written order.
export function paperModel(quiz: Pick<Quiz, 'id' | 'questions'>, model: number): Question[] {
  if (model === 0) return quiz.questions;
  const seed = `${quiz.id}:${model}`;
  return seededOrder(quiz.questions, seed).map(q =>
    q.type === 'mcq' ? {...q, choices: seededOrder(q.choices, seed + q.id)} : q
  );
}
// The answer of one question as printed in the key.
export function keyOf(q: Question) {
  if (q.type === 'mcq') return letters[q.choices.findIndex(c => c.id === q.answer)] ?? '—';
  if (q.type === 'tf') return q.answer ? ar.quizTaker.true : ar.quizTaker.false;
  if (q.type === 'short') return q.answer.join(' / ');
  return t.byTeacher;
}
function Paper({quiz, model, models, place}: {quiz: Quiz; model: number; models: number; place: string}) {
  const questions = paperModel(quiz, model);
  return (
    <article className="quiz-paper mx-auto max-w-[190mm] space-y-4 break-after-page bg-white p-2 text-black">
      <header className="flex flex-wrap items-start justify-between gap-2 border-b border-black pb-2 text-sm">
        <div>
          <p className="font-bold">{quiz.title}</p>
          <p>{place}</p>
        </div>
        {models > 1 && <p className="rounded border border-black px-3 py-1 font-bold">{t.model(modelNames[model])}</p>}
        <p>{t.name} ........................................</p>
      </header>
      {quiz.instructions && <p className="text-sm">{quiz.instructions}</p>}
      <ol className="space-y-4">
        {questions.map((q, i) => (
          <li key={q.id} className="break-inside-avoid space-y-2">
            <p className="flex justify-between gap-3 font-semibold leading-7">
              <span className="whitespace-pre-line">
                {i + 1}. {q.text}
              </span>
              <span className="shrink-0 text-xs">({ar.quizTaker.points(q.points)})</span>
            </p>
            {q.type === 'mcq' && (
              <ol className="grid grid-cols-2 gap-x-6 gap-y-1 ps-4 text-sm">
                {q.choices.map((c, k) => (
                  <li key={c.id}>
                    {letters[k]}) {c.text}
                  </li>
                ))}
              </ol>
            )}
            {q.type === 'tf' && (
              <p className="ps-4 text-sm">
                ( {ar.quizTaker.true} ) &nbsp; ( {ar.quizTaker.false} )
              </p>
            )}
            {q.type === 'short' && <p className="ps-4 text-sm">................................................</p>}
            {q.type === 'essay' && (
              <div className="space-y-4 ps-4 pt-2" aria-hidden>
                {[0, 1, 2, 3].map(n => (
                  <div key={n} className="border-b border-dotted border-black" />
                ))}
              </div>
            )}
          </li>
        ))}
      </ol>
    </article>
  );
}
function AnswerKey({quiz, models}: {quiz: Quiz; models: number}) {
  return (
    <article className="quiz-paper mx-auto max-w-[190mm] break-after-page bg-white p-2 text-black">
      <h2 className="mb-3 border-b border-black pb-2 font-bold">
        {t.key} · {quiz.title}
      </h2>
      <div className={`grid gap-4 ${models > 1 ? 'grid-cols-2' : ''}`}>
        {Array.from({length: models}, (_, m) => (
          <table key={m} className="w-full border-collapse text-sm">
            <caption className="mb-1 text-start font-bold">{models > 1 ? t.model(modelNames[m]) : t.answers}</caption>
            <tbody>
              {paperModel(quiz, m).map((q, i) => (
                <tr key={q.id}>
                  <td className="w-10 border border-black p-1 text-center">{i + 1}</td>
                  <td className="border border-black p-1">{keyOf(q)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ))}
      </div>
    </article>
  );
}
// «طباعة نماذج ورقية»: the quiz as paper, in 1–4 models with their answer key.
export function QuizPaper({quiz, place}: {quiz: Quiz; place: string}) {
  const [models, setModels] = useState(2),
    [withKey, setWithKey] = useState(true),
    [printing, setPrinting] = useState(false);
  useEffect(() => {
    if (!printing) return;
    document.body.classList.add('print-only');
    const done = () => {
      document.body.classList.remove('print-only');
      setPrinting(false);
    };
    window.addEventListener('afterprint', done, {once: true});
    const timer = setTimeout(() => window.print(), 50);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('afterprint', done);
      document.body.classList.remove('print-only');
    };
  }, [printing]);
  const pages = (
    <>
      {Array.from({length: models}, (_, m) => (
        <Paper key={m} quiz={quiz} model={m} models={models} place={place} />
      ))}
      {withKey && <AnswerKey quiz={quiz} models={models} />}
    </>
  );
  return (
    <section aria-labelledby="paper-title" className="space-y-4">
      <div className="panel flex flex-wrap items-end gap-4 p-4">
        <h2 id="paper-title" className="w-full text-lg font-bold">
          {t.title} · {quiz.title}
        </h2>
        <label className="field">
          <span>{t.models}</span>
          <select className="control" value={models} onChange={e => setModels(Number(e.target.value))}>
            {[1, 2, 3, 4].map(n => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </label>
        <label className="flex min-h-11 items-center gap-2 text-sm">
          <input type="checkbox" checked={withKey} onChange={e => setWithKey(e.target.checked)} />
          {t.withKey}
        </label>
        <button className="btn-primary gap-2" onClick={() => setPrinting(true)}>
          <Printer className="size-4" />
          {t.print}
        </button>
        <p className="w-full text-xs text-muted-foreground">{t.hint}</p>
      </div>
      <div className="panel space-y-6 overflow-x-auto bg-white p-4">{pages}</div>
      {printing && createPortal(<div className="print-root print-padded">{pages}</div>, document.body)}
    </section>
  );
}
