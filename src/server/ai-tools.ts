import 'server-only';
import {transaction} from './db';
import {aiConfigured, answerDocument, generateText, AiUnavailable} from './ai';
import {AcademicError} from '@/domain/academic';
import {extractJson} from '@/domain/ask-prompt';
import {newId, questionSchema, type Question} from '@/domain/quiz';
import {getGrades} from './grades';

// The PRO AI tools (migration 0050). Each call checks the allowance first and counts only after a useful answer, so a
// failed or unusable reply is never charged. Nothing sent to the AI provider is kept: not the photo, not the text.
const known = ['FORBIDDEN', 'NOT_FOUND', 'INVALID_INPUT', 'AI_LIMIT', 'AI_NOT_IN_PLAN', 'UNAUTHENTICATED'];
const fail = (e: unknown): never => {
  if (e instanceof AcademicError || e instanceof AiUnavailable) throw e;
  const code = e instanceof Error ? e.message : '';
  throw new AcademicError(known.includes(code) ? code : 'SERVICE_UNAVAILABLE');
};
const scalar = <T>(actor: string, sql: string, params: unknown[]) =>
  transaction(actor, async c => (await c.query<{n: T}>(sql, params)).rows[0].n).catch(fail);
async function ready(actor: string, workspaceId: string, vision: boolean) {
  if (!aiConfigured()) throw new AcademicError('AI_NOT_CONFIGURED');
  const plan = await scalar<string | null>(actor, 'SELECT private.ai_plan($1) n', [workspaceId]);
  if (plan === null) throw new AcademicError('AI_NOT_IN_PLAN');
  const left = await scalar<number | null>(
    actor,
    vision ? 'SELECT private.ai_vision_left($1) n' : 'SELECT private.ai_left($1) n',
    [workspaceId]
  );
  if (left === null) throw new AcademicError('FORBIDDEN');
  if (left <= 0) throw new AcademicError('AI_LIMIT');
}
const charge = (actor: string, workspaceId: string, kind: 'roster' | 'generate' | 'lesson' | 'analysis') =>
  kind === 'roster'
    ? scalar<number>(actor, 'SELECT private.ai_vision_take($1) n', [workspaceId])
    : scalar<number>(actor, 'SELECT private.ai_take($1,$2,NULL) n', [workspaceId, kind]);

// ---------- names from a photographed class list ----------
const rosterPrompt = `هذه صورة لقائمة أسماء طلاب (مكتوبة باليد أو مطبوعة). استخرج أسماء الطلاب فقط بالترتيب كما تظهر.
القواعد:
- لا تخترع أي اسم ولا تكمل اسمًا ناقصًا. انسخ الاسم كما هو مكتوب.
- إذا كان جزء من الاسم غير واضح فاكتب ما تراه وضع "unsure": true.
- تجاهل العناوين وأرقام التسلسل والتواقيع وأي شيء ليس اسم طالب.
أخرج JSON فقط بهذا الشكل: {"names":[{"name":"...","unsure":false}]}`;
export type RosterName = {name: string; unsure: boolean};
export function parseRoster(text: string): RosterName[] {
  const data = extractJson(text) as {names?: unknown} | null;
  if (!data || !Array.isArray(data.names)) return [];
  const seen = new Set<string>();
  const out: RosterName[] = [];
  for (const n of data.names) {
    const name =
      typeof n === 'string'
        ? n
        : typeof n === 'object' && n && typeof (n as {name?: unknown}).name === 'string'
          ? (n as {name: string}).name
          : '';
    const clean = name
      .replace(/^\s*\d+\s*[-.)–]?\s*/, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (clean.length < 2 || clean.length > 100) continue;
    const unsure = typeof n === 'object' && n !== null && (n as {unsure?: unknown}).unsure === true;
    out.push({name: clean, unsure: unsure || seen.has(clean)});
    seen.add(clean);
    if (out.length >= 200) break;
  }
  return out;
}
export async function readRoster(actor: string, workspaceId: string, bytes: Uint8Array, mime: string) {
  await ready(actor, workspaceId, true);
  const answer = await answerDocument({
    text: '',
    mime,
    data64: Buffer.from(bytes).toString('base64'),
    prompt: rosterPrompt,
  });
  const names = parseRoster(answer);
  if (!names.length) throw new AcademicError('NO_NAMES');
  const left = await charge(actor, workspaceId, 'roster');
  return {names, left};
}

// ---------- questions written by AI ----------
export type GenerateInput = {
  topic: string;
  stage: string;
  subject: string;
  count: number;
  types: Question['type'][];
  difficulty: string;
};
export function parseQuestions(text: string, limit: number): Question[] {
  const data = extractJson(text) as {questions?: unknown} | null;
  if (!data || !Array.isArray(data.questions)) return [];
  const out: Question[] = [];
  for (const raw of data.questions) {
    if (typeof raw !== 'object' || raw === null) continue;
    const q = {...(raw as Record<string, unknown>), id: newId()} as Record<string, unknown>;
    if (q.type === 'mcq' && Array.isArray(q.choices)) {
      // Choices may come as plain strings with the answer as an index or text.
      const choices = (q.choices as unknown[]).map((c, i) => ({
        id: `c${i + 1}`,
        text: typeof c === 'string' ? c : String((c as {text?: unknown})?.text ?? ''),
      }));
      const a = q.answer;
      const index = typeof a === 'number' ? a : choices.findIndex(c => c.text === a || c.id === a);
      q.choices = choices;
      q.answer = choices[index]?.id ?? '';
    }
    if (q.type === 'short' && typeof q.answer === 'string') q.answer = [q.answer];
    if (typeof q.points !== 'number') q.points = q.type === 'essay' ? 5 : 1;
    const parsed = questionSchema.safeParse(q);
    if (parsed.success) out.push(parsed.data as Question);
    if (out.length >= limit) break;
  }
  return out;
}
export async function generateQuestions(actor: string, workspaceId: string, input: GenerateInput) {
  await ready(actor, workspaceId, false);
  const types = input.types
    .map(
      t =>
        ({
          mcq: 'mcq (اختيار من متعدد، 4 اختيارات)',
          tf: 'tf (صح أو خطأ)',
          short: 'short (إجابة قصيرة)',
          essay: 'essay (مقالي)',
        })[t]
    )
    .join('، ');
  const system =
    'أنت معلم عراقي خبير تكتب أسئلة امتحانات واضحة ودقيقة علميًا بالعربية الفصحى، مناسبة للمنهج العراقي والمرحلة المذكورة. لا تكرر الأسئلة. أخرج JSON فقط.';
  const prompt = `اكتب ${input.count} سؤالًا عن: ${input.topic}
المادة: ${input.subject || 'غير محددة'}. المرحلة: ${input.stage || 'غير محددة'}. الصعوبة: ${input.difficulty}.
الأنواع المسموحة: ${types}.
الشكل: {"questions":[{"type":"mcq","text":"...","points":1,"choices":["...","...","...","..."],"answer":0},{"type":"tf","text":"...","points":1,"answer":true},{"type":"short","text":"...","points":1,"answer":["..."]},{"type":"essay","text":"...","points":5}]}
في mcq تكون answer رقم الاختيار الصحيح بدءًا من 0.`;
  const questions = parseQuestions(await generateText(system, prompt, true), input.count);
  if (!questions.length) throw new AcademicError('UNDERSTAND');
  const left = await charge(actor, workspaceId, 'generate');
  return {questions, left};
}

// ---------- lesson preparation ----------
export async function prepareLesson(
  actor: string,
  workspaceId: string,
  input: {topic: string; stage: string; subject: string; minutes: number; kind: 'plan' | 'summary'}
) {
  await ready(actor, workspaceId, false);
  const system =
    'أنت مشرف تربوي عراقي تساعد المدرّس في تحضير الدروس وفق المنهج العراقي. اكتب بالعربية الفصحى المبسطة، بعناوين قصيرة وقوائم، دون جداول ولا رموز LaTeX.';
  const prompt =
    input.kind === 'plan'
      ? `حضّر خطة درس عن «${input.topic}». المادة: ${input.subject || 'غير محددة'}. الصف: ${input.stage || 'غير محدد'}. مدة الحصة ${input.minutes} دقيقة.
اكتب: الأهداف السلوكية، والوسائل، والتمهيد، وخطوات العرض مع توزيع الوقت، وأسئلة التقويم، والواجب البيتي.`
      : `اكتب ملخصًا واضحًا للطلاب عن «${input.topic}». المادة: ${input.subject || 'غير محددة'}. الصف: ${input.stage || 'غير محدد'}.
اكتب: الفكرة الرئيسية، والنقاط المهمة، وأمثلة قصيرة، وثلاثة أسئلة للمراجعة.`;
  const text = (await generateText(system, prompt)).trim();
  if (text.length < 40) throw new AcademicError('UNDERSTAND');
  const left = await charge(actor, workspaceId, 'lesson');
  return {text, left};
}

// ---------- suggestions from a grade book (figures only, no names) ----------
export function bookFigures(grades: Awaited<ReturnType<typeof getGrades>>, bookId: string) {
  const book = grades.books.find(b => b.id === bookId);
  if (!book) return null;
  const columns = grades.columns.filter(
    c => c.bookId === bookId && c.enabled && !c.archived && c.kind !== 'second_round'
  );
  return columns
    .map(c => {
      const scores = grades.cells
        .filter(x => x.columnId === c.id && x.score !== null)
        .map(x => (Number(x.score) / c.maxScore) * 100);
      if (!scores.length) return null;
      const avg = scores.reduce((a, b) => a + b, 0) / scores.length;
      const below = scores.filter(s => s < 50).length;
      const bands = [0, 50, 60, 70, 80, 90].map(
        (lo, i, all) => scores.filter(s => s >= lo && s < (all[i + 1] ?? 101)).length
      );
      return {column: c.name, students: scores.length, average: Math.round(avg), below50: below, bands};
    })
    .filter(Boolean);
}
export async function analyseGrades(actor: string, workspaceId: string, bookId: string) {
  await ready(actor, workspaceId, false);
  const grades = await getGrades(actor, workspaceId).catch(fail);
  const figures = bookFigures(grades, bookId);
  if (!figures) throw new AcademicError('NOT_FOUND');
  if (!figures.length) throw new AcademicError('NO_DATA');
  const system =
    'أنت مشرف تربوي عراقي. تحلل أرقامًا مجمّعة عن درجات صف (بلا أسماء طلاب) وتقترح تدخلات تعليمية عملية. اكتب بالعربية المبسطة بعناوين وقوائم قصيرة، ولا تخترع أرقامًا غير المعطاة. المدرّس يراجع اقتراحاتك قبل أي قرار.';
  const prompt = `أرقام الصف (النسب من 100، والفئات: أقل من 50، 50–59، 60–69، 70–79، 80–89، 90 فأكثر):
${figures.map(f => `- ${f!.column}: ${f!.students} طالبًا، المتوسط ${f!.average}، دون 50: ${f!.below50}، الفئات: ${f!.bands.join(' / ')}`).join('\n')}
اكتب: ملخص المستوى، ونقاط القوة والضعف، وتدخلات مقترحة للطلاب دون 50 وللمتفوقين، وما يُتابع في الأسابيع القادمة.`;
  const text = (await generateText(system, prompt)).trim();
  if (text.length < 40) throw new AcademicError('UNDERSTAND');
  const left = await charge(actor, workspaceId, 'analysis');
  return {text, left};
}
