import 'server-only';
import {transaction} from './db';
import {supabase} from './auth';
import {AcademicError} from '@/domain/academic';
import {fileBucket, type AiKind, type TeacherFile} from '@/domain/files';

// «ملفاتي»: the list and allowances live in the database (private.file_* procedures); the bytes in Supabase Storage,
// read and written with the teacher's own session so the storage policies apply.
const fail = (e: unknown): never => {
  const code = e instanceof Error ? e.message : '';
  throw new AcademicError(
    ['FORBIDDEN', 'NOT_FOUND', 'INVALID_INPUT', 'FILES_QUOTA', 'AI_LIMIT', 'SUBSCRIPTION_READ_ONLY'].includes(code)
      ? code
      : 'SERVICE_UNAVAILABLE'
  );
};
// Gemini when its key is set (the owner's choice), otherwise OpenRouter's free models.
export const aiConfigured = () => !!(process.env.GEMINI_API_KEY || process.env.OPENROUTER_API_KEY);
export async function listFiles(actor: string, workspaceId: string) {
  return transaction(actor, async c => {
    const files = (
      await c.query<TeacherFile>(
        `SELECT id,name,mime,size::integer AS size,created_at AS "createdAt" FROM teacher_files WHERE workspace_id=$1 ORDER BY created_at DESC`,
        [workspaceId]
      )
    ).rows;
    const left = (await c.query<{n: number | null}>('SELECT private.ai_left($1) n', [workspaceId])).rows[0].n;
    if (left === null) throw new AcademicError('FORBIDDEN');
    return {files, aiLeft: left, aiConfigured: aiConfigured()};
  }).catch(fail);
}
// A ten-minute private link to one file, signed with the teacher's own session.
// A one-time upload link for a new file in the school's folder; the storage policy checks membership here.
export async function uploadUrl(workspaceId: string) {
  const path = `${workspaceId}/${crypto.randomUUID()}`;
  const {data, error} = await (await supabase()).storage.from(fileBucket).createSignedUploadUrl(path);
  if (error || !data) throw new AcademicError('FORBIDDEN');
  return {path, url: data.signedUrl};
}
export async function openFile(actor: string, workspaceId: string, fileId: string) {
  const path = await transaction(actor, async c => {
    const row = (
      await c.query<{path: string}>('SELECT path FROM teacher_files WHERE workspace_id=$1 AND id=$2', [
        workspaceId,
        fileId,
      ])
    ).rows[0];
    if (!row) throw new Error('NOT_FOUND');
    return row.path;
  }).catch(fail);
  const {data, error} = await (await supabase()).storage.from(fileBucket).createSignedUrl(path, 600);
  if (error || !data) throw new AcademicError('NOT_FOUND');
  return data.signedUrl;
}
export async function registerFile(
  actor: string,
  file: {workspaceId: string; path: string; name: string; mime: string; size: number}
) {
  return transaction(
    actor,
    async c =>
      (await c.query<{r: {id: string}}>('SELECT private.file_register($1::jsonb) r', [JSON.stringify(file)])).rows[0].r
  ).catch(fail);
}
export async function deleteFile(actor: string, workspaceId: string, fileId: string) {
  const path = await transaction(
    actor,
    async c => (await c.query<{p: string}>('SELECT private.file_delete($1,$2) p', [workspaceId, fileId])).rows[0].p
  ).catch(fail);
  // The row is gone either way; a leftover object is only unreachable bytes.
  await (await supabase()).storage.from(fileBucket).remove([path]);
}

const instructions: Record<AiKind, string> = {
  summary:
    'لخّص هذا الملف لمدرّس في العراق بالعربية الفصحى المبسطة: عنوان قصير، ثم النقاط الرئيسية في قائمة، ثم سطران عن أهم ما يجب أن يفهمه الطالب.',
  solve:
    'هذا واجب أو أسئلة. حلّ كل سؤال بالترتيب مع رقمه، واكتب خطوات الحل باختصار ثم الإجابة النهائية بوضوح. إذا كان سؤال غير واضح في الصورة فاذكر ذلك.',
  ask: 'أجب عن سؤال المدرّس التالي اعتمادًا على هذا الملف، بالعربية، بإيجاز ووضوح.',
};
// One answer about one file. The daily allowance is taken first, so a failed answer still counts once.
export async function askAboutFile(actor: string, workspaceId: string, fileId: string, kind: AiKind, question = '') {
  if (!aiConfigured()) throw new AcademicError('AI_NOT_CONFIGURED');
  const {file, left} = await transaction(actor, async c => {
    const row = (
      await c.query<{path: string; mime: string; name: string}>(
        'SELECT path,mime,name FROM teacher_files WHERE workspace_id=$1 AND id=$2',
        [workspaceId, fileId]
      )
    ).rows[0];
    if (!row) throw new Error('NOT_FOUND');
    const n = (await c.query<{n: number}>('SELECT private.ai_take($1,$2,$3) n', [workspaceId, kind, fileId])).rows[0].n;
    return {file: row, left: n};
  }).catch(fail);
  const {data, error} = await (await supabase()).storage.from(fileBucket).download(file.path);
  if (error || !data) throw new AcademicError('NOT_FOUND');
  const bytes = Buffer.from(await data.arrayBuffer());
  const data64 = bytes.toString('base64');
  const prompt = kind === 'ask' ? `${instructions.ask}\n\n${question}` : instructions[kind];
  // Word documents are read as text; PDF and images are sent as they are.
  let text = '';
  if (!file.mime.startsWith('image/') && file.mime !== 'application/pdf') {
    const mammoth = await import('mammoth');
    text = (await mammoth.extractRawText({buffer: bytes})).value.trim();
    if (!text) throw new AcademicError('EMPTY_FILE');
    text = `نص الملف «${file.name}»:\n\n${text.slice(0, 120_000)}`;
  }
  if (process.env.GEMINI_API_KEY)
    return {
      answer: await gemini(text ? {text} : {inline_data: {mime_type: file.mime, data: data64}}, prompt),
      aiLeft: left,
    };
  let content: OpenRouterPart;
  if (file.mime === 'application/pdf')
    content = {type: 'file', file: {filename: 'file.pdf', file_data: `data:application/pdf;base64,${data64}`}};
  else if (file.mime.startsWith('image/'))
    content = {type: 'image_url', image_url: {url: `data:${file.mime};base64,${data64}`}};
  else content = {type: 'text', text};
  const answer = await openRouter([
    {role: 'system', content: system},
    {role: 'user', content: [content, {type: 'text', text: prompt}]},
  ]);
  return {answer, aiLeft: left};
}

// OpenRouter's free models (the owner's choice). The first model reads images and text; if it is busy or down,
// OpenRouter moves on to the next one in the list within the same request. PDFs are read by OpenRouter's free text
// parser, so a scanned PDF without text may get a weak answer; a photo of the page works better.
type OpenRouterPart =
  | {type: 'text'; text: string}
  | {type: 'image_url'; image_url: {url: string}}
  | {type: 'file'; file: {filename: string; file_data: string}};
type OpenRouterMessage = {role: 'system' | 'user'; content: string | OpenRouterPart[]};
const system =
  'أنت مساعد تعليمي لمدرّسي المدارس العراقية داخل منصة «مسار». أجب دائمًا بالعربية، بتنسيق بسيط (عناوين قصيرة وقوائم)، ودون مقدمات طويلة. لا تستخدم جداول Markdown ولا رموز LaTeX؛ اكتب المعادلات بشكل نصي بسيط.';
const freeModels = ['google/gemma-4-31b-it:free', 'thinkingmachines/inkling:free', 'openrouter/free'];
export class AiUnavailable extends Error {}
async function openRouter(messages: OpenRouterMessage[], timeout = 55_000) {
  const configured = process.env.OPENROUTER_MODEL?.trim();
  const response = await fetch('https://openrouter.ai/api/v1/chat/completions', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${process.env.OPENROUTER_API_KEY}`,
      'Content-Type': 'application/json',
      'HTTP-Referer': process.env.APP_URL ?? 'https://masar-wine.vercel.app',
      'X-Title': 'Masar',
    },
    body: JSON.stringify({
      models: configured ? [configured, ...freeModels.filter(m => m !== configured)] : freeModels,
      messages,
      max_tokens: 4000,
      plugins: [{id: 'file-parser', pdf: {engine: 'pdf-text'}}],
    }),
    signal: AbortSignal.timeout(timeout),
  }).catch(() => {
    throw new AiUnavailable('AI_UNAVAILABLE');
  });
  if (response.status === 429) throw new AiUnavailable('AI_BUSY');
  if (!response.ok) throw new AiUnavailable('AI_UNAVAILABLE');
  const body = (await response.json()) as {choices?: {message?: {content?: string | null}}[]};
  const answer = body.choices?.[0]?.message?.content?.trim();
  if (!answer) throw new AcademicError('AI_REFUSED');
  return answer;
}

// Google Gemini (generateContent). GEMINI_MODEL can name a model; otherwise the latest Flash is used, with a known
// Flash model as a fallback if a name is not available to the key.
type GeminiPart = {text: string} | {inline_data: {mime_type: string; data: string}};
async function gemini(
  file: GeminiPart | null,
  prompt: string,
  options: {system?: string; json?: boolean; quick?: boolean} = {}
) {
  // Quick requests (the assistant's short plans) use the light models without "thinking", which answer in a second or
  // two; documents keep the stronger default models.
  const list = options.quick
    ? ['gemini-2.5-flash-lite', 'gemini-2.5-flash', 'gemini-flash-lite-latest']
    : [process.env.GEMINI_MODEL?.trim(), 'gemini-flash-latest', 'gemini-2.5-flash'];
  const models = list.filter((m, i, all): m is string => !!m && all.indexOf(m) === i);
  for (const model of models) {
    const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      method: 'POST',
      headers: {'x-goog-api-key': process.env.GEMINI_API_KEY!, 'Content-Type': 'application/json'},
      body: JSON.stringify({
        systemInstruction: {parts: [{text: options.system ?? system}]},
        contents: [{role: 'user', parts: file ? [file, {text: prompt}] : [{text: prompt}]}],
        generationConfig: {
          maxOutputTokens: options.quick ? 1200 : 4000,
          ...(options.json ? {responseMimeType: 'application/json'} : {}),
          ...(options.quick ? {temperature: 0, thinkingConfig: {thinkingBudget: 0}} : {}),
        },
      }),
      signal: AbortSignal.timeout(options.quick ? 20_000 : 55_000),
    }).catch(() => {
      throw new AiUnavailable('AI_UNAVAILABLE');
    });
    // An unknown model name (or, for quick requests, a model that refuses the settings): try the next one.
    if (response.status === 404 || (options.quick && response.status === 400)) continue;
    if (response.status === 429) throw new AiUnavailable('AI_BUSY');
    if (!response.ok) throw new AiUnavailable('AI_UNAVAILABLE');
    const body = (await response.json()) as {
      candidates?: {content?: {parts?: {text?: string}[]}; finishReason?: string}[];
      promptFeedback?: {blockReason?: string};
    };
    const answer = body.candidates?.[0]?.content?.parts
      ?.map(p => p.text ?? '')
      .join('')
      .trim();
    if (!answer) throw new AcademicError('AI_REFUSED');
    return answer;
  }
  throw new AiUnavailable('AI_UNAVAILABLE');
}

// A text-only request for the assistant of «اسأل مسار» (Gemini when configured, otherwise OpenRouter). The answer is
// the model's raw text; the caller validates it.
export async function generateText(systemPrompt: string, prompt: string, json = false) {
  const viaOpenRouter = () =>
    openRouter(
      [
        {role: 'system', content: systemPrompt},
        {role: 'user', content: prompt},
      ],
      25_000
    );
  if (!process.env.GEMINI_API_KEY) return viaOpenRouter();
  try {
    return await gemini(null, prompt, {system: systemPrompt, json, quick: true});
  } catch (e) {
    // Gemini busy or down: OpenRouter answers instead when it is set up.
    console.error(JSON.stringify({event: 'ask_ai_fallback', reason: e instanceof Error ? e.message : 'unknown'}));
    if (process.env.OPENROUTER_API_KEY) return viaOpenRouter();
    throw e;
  }
}
