import {plainText} from '@/lib/rich-text';
import {branchLabel, newId, pointLabel, type ExamQuestion, type ExamStyle} from './exams';
import {questionSchema, type Question} from './quiz';

// A paper question saved to the question bank (the online-quiz shape). The bank keeps one flat text, so the
// question's verse or passage and its branches and points are written into it; a choice question keeps its options
// and needs its right choice, true/false needs its answer, and a short model answer makes a short-answer question.
export type BankAnswer = {choice?: number; truth?: boolean};
const clean = (s: string) => plainText(s).replace(/\s+\n/g, '\n').trim();
const truthWords = {true: /^(صح|صحيحة?|true|t|✓)$/i, false: /^(خطأ|خاطئة?|false|f|✗)$/i};

export function bankText(q: ExamQuestion, style: ExamStyle) {
  const lines = [clean(q.text)];
  if (q.quote?.text.trim()) {
    const body = q.quote.text.replace(/__(.+?)__/g, '$1').trim();
    lines.push(q.quote.style === 'quran' ? `﴿${body.replace(/\n/g, ' ')}﴾` : body);
    if (q.quote.source.trim()) lines.push(q.quote.source.trim());
  }
  if (q.kind === 'choice' && q.options.some(o => clean(o)))
    lines[0] += ` ( ${q.options.map(clean).filter(Boolean).join(' ، ')} )`;
  if (q.kind === 'match')
    q.pairs.filter(p => p.a || p.b).forEach((p, i) => lines.push(`${i + 1}- ${clean(p.a)} ⟷ ${clean(p.b)}`));
  q.children.forEach((b, bi) => {
    lines.push(`${branchLabel(bi, style)}${style.branchSuffix} ${clean(b.text)}`.trim());
    b.children.forEach((p, pi) => lines.push(`  ${pointLabel(pi, style)}${style.pointSuffix} ${clean(p.text)}`.trim()));
  });
  return lines.filter(Boolean).join('\n').slice(0, 4000);
}

// The right choice or answer read from the model answer, when the teacher wrote it there.
export function guessAnswer(q: ExamQuestion): BankAnswer {
  const s = plainText(q.solution ?? '').trim();
  if (!s) return {};
  if (q.kind === 'truefalse') {
    if (truthWords.true.test(s)) return {truth: true};
    if (truthWords.false.test(s)) return {truth: false};
    return {};
  }
  if (q.kind === 'mcq') {
    const options = q.options.map(o => clean(o));
    const exact = options.findIndex(o => o && o === s);
    if (exact >= 0) return {choice: exact};
    const letter = ['أ', 'ب', 'ج', 'د', 'هـ', 'و', 'ز', 'ح'].indexOf(s.replace(/[\s)\-.]/g, ''));
    if (letter >= 0 && letter < options.length) return {choice: letter};
    const latin = 'abcdefgh'.indexOf(s.toLowerCase().replace(/[\s)\-.]/g, ''));
    if (latin >= 0 && latin < options.length) return {choice: latin};
  }
  return {};
}

export const needsAnswer = (q: ExamQuestion) =>
  q.kind === 'truefalse' ? 'truth' : q.kind === 'mcq' && q.options.filter(o => clean(o)).length >= 2 ? 'choice' : null;

// null when the question cannot be saved yet (no text, or the right choice is missing).
export function examToBank(q: ExamQuestion, style: ExamStyle, answer: BankAnswer = guessAnswer(q)): Question | null {
  const text = bankText(q, style);
  if (!text) return null;
  const points = Math.min(100, q.marks && q.marks > 0 ? q.marks : 1);
  const id = newId();
  const solution = plainText(q.solution ?? '').trim();
  let out: Question;
  if (q.kind === 'mcq' && needsAnswer(q) === 'choice') {
    const choices = q.options
      .map((o, i) => ({id: `c${i}`, text: clean(o).slice(0, 1000), i}))
      .filter(c => c.text)
      .slice(0, 8);
    const right = choices.find(c => c.i === answer.choice);
    if (!right) return null;
    out = {id, type: 'mcq', text, points, choices: choices.map(({id, text}) => ({id, text})), answer: right.id};
  } else if (q.kind === 'truefalse') {
    if (answer.truth === undefined) return null;
    out = {id, type: 'tf', text, points, answer: answer.truth};
  } else if (solution && solution.length <= 200 && !solution.includes('\n') && !q.children.length) {
    out = {id, type: 'short', text, points, answer: [solution]};
  } else out = {id, type: 'essay', text, points};
  return questionSchema.safeParse(out).success ? out : null;
}

// «المادة: …» and «الصف: …» from the paper's header, to label the saved question.
export function headerLabels(header: {right: string; center: string; left: string}) {
  const all = [header.right, header.center, header.left].join('\n');
  const read = (re: RegExp) => all.match(re)?.[1]?.trim() ?? '';
  return {subject: read(/المادة\s*[:：]\s*([^\n]+)/), stage: read(/(?:الصف|المرحلة)\s*[:：]\s*([^\n]+)/).slice(0, 60)};
}
