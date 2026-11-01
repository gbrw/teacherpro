import 'server-only';
import {transaction} from './db';
import {getReports} from './reports';
import {getSettings} from './settings';
import {listExams} from './exams';
import {listFiles} from './files';
import {aiConfigured, generateText, AiUnavailable} from './ai';
import {listWorkspaceDated} from './grades';
import {AcademicError} from '@/domain/academic';
import {
  AskPlanError,
  askPlanSchema,
  latinDigits,
  maskStudentNames,
  resolveNames,
  runPlan,
  type AskExtras,
  type AskPlan,
  type AskResult,
  askPages,
  buildParentMessages,
  type ParentMessage,
} from '@/domain/ask';
import {askSystemPrompt, extractJson} from '@/domain/ask-prompt';
import {localPlan} from '@/domain/ask-local';
import type {ReportSnapshot} from '@/domain/reports';

export type AskAnswer =
  | {kind: 'table'; result: AskResult; messages?: ParentMessage[]; left: number | null}
  | {kind: 'text'; answer: string; left: number | null}
  | {kind: 'navigate'; page: (typeof askPages)[number]; answer?: string; left: number | null};
const unavailable = (e: unknown): never => {
  if (e instanceof AcademicError || e instanceof AiUnavailable) throw e;
  const code = e instanceof Error ? e.message : '';
  throw new AcademicError(['FORBIDDEN', 'AI_LIMIT'].includes(code) ? code : 'SERVICE_UNAVAILABLE');
};
const askLeft = (actor: string, workspaceId: string) =>
  transaction(
    actor,
    async c => (await c.query<{n: number | null}>('SELECT private.ask_left($1) n', [workspaceId])).rows[0].n
  );
const askTake = (actor: string, workspaceId: string) =>
  transaction(actor, async c => (await c.query<{n: number}>('SELECT private.ask_take($1) n', [workspaceId])).rows[0].n);
export async function questionsLeft(actor: string, workspaceId: string) {
  const n = await askLeft(actor, workspaceId).catch(unavailable);
  if (n === null) throw new AcademicError('FORBIDDEN');
  return {left: n, aiConfigured: aiConfigured()};
}
const baghdadToday = () => new Date().toLocaleDateString('en-CA', {timeZone: 'Asia/Baghdad'});
const weekdays = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
// Only what a plan's dataset needs is loaded.
async function extrasFor(actor: string, workspaceId: string, plan: AskPlan): Promise<AskExtras> {
  if (plan.dataset === 'dated') return {dated: await listWorkspaceDated(actor, workspaceId)};
  if (plan.dataset === 'exams') return {exams: await listExams(actor, workspaceId)};
  if (plan.dataset === 'files') return {files: (await listFiles(actor, workspaceId)).files};
  return {};
}
async function answerTable(
  actor: string,
  workspaceId: string,
  snapshot: ReportSnapshot,
  plan: AskPlan,
  left: number | null
): Promise<AskAnswer> {
  const result = runPlan(plan, snapshot, await extrasFor(actor, workspaceId, plan));
  let messages: ParentMessage[] | undefined;
  if (result.enrollmentIds)
    messages = buildParentMessages(
      snapshot,
      result.enrollmentIds,
      (await getSettings(actor, workspaceId)).profile.fullName
    );
  return {kind: 'table', result, ...(messages ? {messages} : {}), left};
}
// A ready-made question carries its own plan: no AI, no daily count.
export async function runReadyPlan(actor: string, workspaceId: string, raw: unknown): Promise<AskAnswer> {
  const plan = askPlanSchema.safeParse(raw);
  if (!plan.success || plan.data.kind !== 'query') throw new AcademicError('UNDERSTAND');
  const snapshot = await getReports(actor, workspaceId).catch(unavailable);
  try {
    return await answerTable(actor, workspaceId, snapshot, plan.data, null);
  } catch (e) {
    if (e instanceof AskPlanError) throw new AcademicError('UNDERSTAND');
    return unavailable(e);
  }
}
export async function askMasar(actor: string, workspaceId: string, rawQuestion: string): Promise<AskAnswer> {
  const snapshot = await getReports(actor, workspaceId).catch(unavailable);
  const academic = snapshot.grades.roster.academic;
  const current = academic.years.find(y => y.isCurrent) ?? academic.years[0];
  const students = snapshot.grades.roster.students;
  // Student names never leave the server: they are replaced by STU1, STU2… before the model sees the question.
  const {masked, refs} = maskStudentNames(
    latinDigits(rawQuestion),
    students.map(s => ({id: s.id, name: s.name}))
  );
  const today = baghdadToday();
  const names = new Map(students.map(s => [s.id, s.name] as const));
  const classes = academic.classes
    .filter(c => c.yearId === current?.id && !c.archived)
    .map(c => ({
      name: c.name,
      sections: academic.sections.filter(s => s.classId === c.id && !s.archived).map(s => s.name),
    }));
  const subjects = academic.subjects.filter(s => !s.archived).map(s => s.name);
  // Common questions are understood here at once: no AI, no waiting, not counted.
  const quick = localPlan(masked, {today, classes, subjects});
  if (quick) {
    const left = await askLeft(actor, workspaceId).catch(() => null);
    try {
      return await answerTable(actor, workspaceId, snapshot, resolveNames(quick, refs, names), left);
    } catch (e) {
      if (!(e instanceof AskPlanError)) return unavailable(e);
    }
  }
  if (!aiConfigured()) throw new AcademicError('AI_NOT_CONFIGURED');
  // Questions the local planner cannot answer need the AI, which is part of PRO.
  const aiPlan = await transaction(
    actor,
    async c => (await c.query<{p: string | null}>('SELECT private.ai_plan($1) p', [workspaceId])).rows[0].p
  ).catch(unavailable);
  if (aiPlan === null) throw new AcademicError('AI_NOT_IN_PLAN');
  const before = await askLeft(actor, workspaceId).catch(unavailable);
  if (before === null) throw new AcademicError('FORBIDDEN');
  if (before <= 0) throw new AcademicError('AI_LIMIT');
  const system = askSystemPrompt({
    today,
    weekday: weekdays[new Date(`${today}T12:00:00Z`).getUTCDay()],
    year: current?.name ?? '',
    years: academic.years.map(y => y.name),
    classes,
    subjects,
  });
  const text = await generateText(system, `س: ${masked}\nج:`, true);
  const parsed = askPlanSchema.safeParse(extractJson(text));
  if (!parsed.success) throw new AcademicError('UNDERSTAND');
  const left = await askTake(actor, workspaceId).catch(unavailable);
  const plan = parsed.data;
  if (plan.kind === 'help' || plan.kind === 'unsupported')
    return {kind: 'text', answer: plan.answer || 'لم أفهم السؤال. أعد صياغته.', left};
  if (plan.kind === 'navigate') {
    if (!plan.page) throw new AcademicError('UNDERSTAND');
    return {kind: 'navigate', page: plan.page, ...(plan.answer ? {answer: plan.answer} : {}), left};
  }
  try {
    return await answerTable(actor, workspaceId, snapshot, resolveNames(plan, refs, names), left);
  } catch (e) {
    if (e instanceof AskPlanError) throw new AcademicError('UNDERSTAND');
    return unavailable(e);
  }
}
