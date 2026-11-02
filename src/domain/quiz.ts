import {z} from 'zod';
import {examQuestionSchema} from './exams';
// Online quizzes (migration 0048). The database is the authority for every rule; these schemas refuse malformed
// requests early and type the answers.
export const questionTypes = {mcq: 'اختيار من متعدد', tf: 'صح أو خطأ', short: 'إجابة قصيرة', essay: 'مقالي'} as const;
export type QuestionType = keyof typeof questionTypes;
export type Choice = {id: string; text: string};
export type Question =
  | {id: string; type: 'mcq'; text: string; points: number; choices: Choice[]; answer: string}
  | {id: string; type: 'tf'; text: string; points: number; answer: boolean}
  | {id: string; type: 'short'; text: string; points: number; answer: string[]}
  | {id: string; type: 'essay'; text: string; points: number};
// What a student receives: no answers.
export type PublicQuestion =
  | {id: string; type: 'mcq'; text: string; points: number; choices: Choice[]}
  | {id: string; type: 'tf' | 'short' | 'essay'; text: string; points: number};
export type QuizStatus = 'draft' | 'open' | 'closed';
export type Quiz = {
  id: string;
  sectionId: string;
  subjectId: string | null;
  title: string;
  instructions: string;
  questions: Question[];
  status: QuizStatus;
  opensAt: string | null;
  closesAt: string | null;
  timeLimit: number | null;
  attemptsAllowed: number;
  shuffle: boolean;
  showScore: boolean;
  token: string;
  version: number;
  createdAt: string;
  open: boolean;
  attempts: number;
  toGrade: number;
};
export type QuizSnapshot = {enabled: boolean; quizzes: Quiz[]};
export type Answer = string | boolean;
export type Attempt = {
  id: string;
  name: string;
  enrollmentId: string | null;
  student: string | null;
  answers: Record<string, Answer>;
  marks: Record<string, number | null>;
  score: number | null;
  maxScore: number | null;
  status: 'submitted' | 'graded';
  startedAt: string;
  submittedAt: string | null;
  version: number;
};
export type QuizResults = {quiz: Quiz; attempts: Attempt[]; roster: {enrollmentId: string; name: string}[]};
export type PublicQuiz = {
  title: string;
  instructions: string;
  open: boolean;
  closesAt: string | null;
  timeLimit: number | null;
  shuffle: boolean;
  count: number;
  total: number;
  school: string | null;
  subject: string | null;
  section: string | null;
};
export type StartedAttempt = {
  attemptId: string;
  secret: string;
  questions: PublicQuestion[];
  deadline: string | null;
  attempt: number;
  attemptsAllowed: number;
};
export type ResumedAttempt = {
  attemptId: string;
  status: 'in_progress' | 'submitted' | 'graded';
  answers: Record<string, Answer>;
  deadline: string | null;
  questions: PublicQuestion[];
  score: number | null;
  maxScore: number | null;
};
export type SubmitResult = {
  status: 'submitted' | 'graded';
  score: number | null;
  maxScore: number | null;
  showScore: boolean;
};

const id = z.string().regex(/^[A-Za-z0-9_-]{1,40}$/);
const text = (max: number) => z.string().trim().min(1).max(max);
const points = z.number().positive().max(100);
export const questionSchema = z.discriminatedUnion('type', [
  z
    .object({
      type: z.literal('mcq'),
      id,
      text: text(4000),
      points,
      choices: z
        .array(z.object({id, text: text(1000)}).strict())
        .min(2)
        .max(8),
      answer: id,
    })
    .strict()
    .refine(
      q => q.choices.some(c => c.id === q.answer) && new Set(q.choices.map(c => c.id)).size === q.choices.length,
      {path: ['answer']}
    ),
  z.object({type: z.literal('tf'), id, text: text(4000), points, answer: z.boolean()}).strict(),
  z
    .object({type: z.literal('short'), id, text: text(4000), points, answer: z.array(text(200)).min(1).max(10)})
    .strict(),
  z.object({type: z.literal('essay'), id, text: text(4000), points}).strict(),
]);
const base = {workspaceId: z.uuid(), operationId: z.uuid()};
const when = z.union([z.iso.datetime({offset: true}), z.literal('')]).optional();
export const quizCommandSchema = z.discriminatedUnion('action', [
  z
    .object({
      ...base,
      action: z.literal('quiz.save'),
      id: z.uuid().optional(),
      baseVersion: z.int().min(1).optional(),
      sectionId: z.uuid(),
      subjectId: z.uuid().nullable().optional(),
      title: text(150),
      instructions: z.string().trim().max(1000),
      questions: z.array(questionSchema).max(100),
      opensAt: when,
      closesAt: when,
      timeLimit: z.int().min(1).max(300).nullable().optional(),
      attemptsAllowed: z.int().min(1).max(5),
      shuffle: z.boolean(),
      showScore: z.boolean(),
    })
    .strict()
    .refine(q => new Set(q.questions.map(x => x.id)).size === q.questions.length, {path: ['questions']}),
  z
    .object({
      ...base,
      action: z.literal('quiz.status'),
      id: z.uuid(),
      baseVersion: z.int().min(1),
      status: z.enum(['draft', 'open', 'closed']),
    })
    .strict(),
  z.object({...base, action: z.literal('quiz.relink'), id: z.uuid(), baseVersion: z.int().min(1)}).strict(),
  z.object({...base, action: z.literal('quiz.delete'), id: z.uuid()}).strict(),
  z
    .object({
      ...base,
      action: z.literal('attempt.mark'),
      attemptId: z.uuid(),
      baseVersion: z.int().min(1),
      marks: z.record(id, z.number().min(0).max(100)),
    })
    .strict(),
]);
export type QuizCommand = z.infer<typeof quizCommandSchema>;
export const quizToken = z.string().regex(/^[0-9a-f]{24}$/);
const answers = z.record(id, z.union([z.string().max(4000), z.boolean()])).refine(a => Object.keys(a).length <= 100);
const secret = z.string().regex(/^[0-9a-f]{48}$/);
export const studentCallSchema = z.discriminatedUnion('action', [
  z.object({action: z.literal('start'), name: z.string().trim().min(2).max(100)}).strict(),
  z.object({action: z.literal('resume'), attemptId: z.uuid(), secret}).strict(),
  z.object({action: z.literal('save'), attemptId: z.uuid(), secret, answers}).strict(),
  z.object({action: z.literal('submit'), attemptId: z.uuid(), secret, answers}).strict(),
]);
export type StudentCall = z.infer<typeof studentCallSchema>;
export const quizErrorStatus: Record<string, number> = {
  UNAUTHENTICATED: 401,
  FORBIDDEN: 403,
  FEATURE_NOT_IN_PLAN: 403,
  NOT_FOUND: 404,
  INVALID_INPUT: 400,
  INVALID_QUESTIONS: 400,
  INVALID_PLACEMENT: 400,
  INVALID_SUBJECT: 400,
  INVALID_TRANSITION: 409,
  VERSION_CONFLICT: 409,
  QUIZ_ANSWERED: 409,
  QUIZ_CLOSED: 409,
  QUIZ_FULL: 409,
  NO_ATTEMPTS_LEFT: 409,
  ALREADY_SUBMITTED: 409,
  TIME_UP: 409,
  RATE_LIMITED: 429,
  ENTITLEMENT_LIMIT: 403,
};
// A stable shuffle (same order on every reload of the same attempt).
export function seededOrder<T>(items: T[], seed: string): T[] {
  let h = 2166136261;
  for (const ch of seed) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    h = Math.imul(h ^ (h >>> 15), 2246822507) >>> 0;
    const j = h % (i + 1);
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}
export const newId = () => Math.random().toString(36).slice(2, 10);

// Quiz scores into a grade-book column: each roster-matched student's best marked attempt, scaled to the column's
// maximum (two decimals). Students already marked in that column keep their mark unless `overwrite`. Unmatched names
// and attempts still waiting for essay marking are left out and counted.
export function transferCells(
  results: Pick<QuizResults, 'attempts'>,
  cells: {enrollmentId: string; columnId: string; score: number | null; version: number}[],
  column: {id: string; maxScore: number},
  overwrite: boolean
) {
  const best = new Map<string, number>();
  let unmatched = 0,
    waiting = 0;
  for (const a of results.attempts) {
    if (!a.enrollmentId) {
      unmatched++;
      continue;
    }
    if (a.score === null || a.maxScore === null || Number(a.maxScore) <= 0) {
      waiting++;
      continue;
    }
    const scaled = Math.round((Number(a.score) / Number(a.maxScore)) * column.maxScore * 100) / 100;
    best.set(a.enrollmentId, Math.max(best.get(a.enrollmentId) ?? -1, scaled));
  }
  let kept = 0;
  const out: {enrollmentId: string; columnId: string; score: number; baseVersion: number}[] = [];
  for (const [enrollmentId, score] of best) {
    const cell = cells.find(c => c.enrollmentId === enrollmentId && c.columnId === column.id);
    if (cell && cell.score !== null && !overwrite) {
      kept++;
      continue;
    }
    out.push({enrollmentId, columnId: column.id, score, baseVersion: cell?.version ?? 0});
  }
  return {cells: out, unmatched, waiting, kept};
}

// ---------- the question bank (migration 0049) ----------
export const difficulties = {easy: 'سهل', medium: 'متوسط', hard: 'صعب'} as const;
export type Difficulty = keyof typeof difficulties;
export type BankItem = {
  id: string;
  subjectId: string | null;
  stage: string;
  unit: string;
  difficulty: Difficulty;
  question: BankQuestion;
  createdAt: string;
};
// A bank question; «paper» is the exam designer's copy (with model answers) and never goes into an online quiz.
export type BankQuestion = Question & {paper?: unknown};
export function quizQuestion(q: BankQuestion): Question {
  const copy = {...q};
  delete copy.paper;
  return copy;
}
export type BankList = {enabled: boolean; stages: string[]; units: string[]; items: BankItem[]};
const label = z.string().trim().max(100);
export const bankQuerySchema = z
  .object({
    subjectId: z.union([z.uuid(), z.literal('')]).optional(),
    stage: label.optional(),
    unit: label.optional(),
    difficulty: z.union([z.enum(['easy', 'medium', 'hard']), z.literal('')]).optional(),
    search: label.optional(),
  })
  .strict();
export const bankCommandSchema = z.discriminatedUnion('action', [
  z
    .object({
      workspaceId: z.uuid(),
      action: z.literal('bank.save'),
      items: z
        .array(
          z
            .object({
              question: questionSchema,
              subjectId: z.uuid().nullable().optional(),
              stage: z.string().trim().max(60),
              unit: z.string().trim().max(100),
              difficulty: z.enum(['easy', 'medium', 'hard']),
              // The whole paper question, when saved from the exam designer; kept with the bank question.
              paper: examQuestionSchema.optional(),
            })
            .strict()
        )
        .min(1)
        .max(100),
    })
    .strict(),
  z.object({workspaceId: z.uuid(), action: z.literal('bank.delete'), id: z.uuid()}).strict(),
]);
export type BankCommand = z.infer<typeof bankCommandSchema>;
