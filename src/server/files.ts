import 'server-only';
import Anthropic from '@anthropic-ai/sdk';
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
export const aiConfigured = () => !!process.env.ANTHROPIC_API_KEY;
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
export async function openFile(actor: string, workspaceId: string, fileId: string) {
  const path = await transaction(actor, async c => {
    const row = (
      await c.query<{path: string}>('SELECT path FROM teacher_files WHERE workspace_id=$1 AND id=$2', [workspaceId, fileId])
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
  return transaction(actor, async c =>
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
  let content: Anthropic.Beta.BetaContentBlockParam;
  if (file.mime === 'application/pdf')
    content = {type: 'document', source: {type: 'base64', media_type: 'application/pdf', data: bytes.toString('base64')}};
  else if (file.mime.startsWith('image/'))
    content = {
      type: 'image',
      source: {
        type: 'base64',
        media_type: file.mime as 'image/jpeg' | 'image/png' | 'image/webp',
        data: bytes.toString('base64'),
      },
    };
  else {
    const mammoth = await import('mammoth');
    const text = (await mammoth.extractRawText({buffer: bytes})).value.trim();
    if (!text) throw new AcademicError('EMPTY_FILE');
    content = {type: 'text', text: `نص الملف «${file.name}»:\n\n${text}`};
  }
  const client = new Anthropic();
  const response = await client.beta.messages.create({
    model: 'claude-opus-5-5',
    // Low effort keeps answers within the hosting time limit; these are short teaching tasks.
    max_tokens: 8000,
    output_config: {effort: 'low'},
    // If the model declines, the request is re-run on a fallback model inside the same call.
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    system:
      'أنت مساعد تعليمي لمدرّسي المدارس العراقية داخل منصة «مسار». أجب دائمًا بالعربية، بتنسيق بسيط (عناوين قصيرة وقوائم)، ودون مقدمات طويلة.',
    messages: [
      {
        role: 'user',
        content: [content, {type: 'text', text: kind === 'ask' ? `${instructions.ask}\n\n${question}` : instructions[kind]}],
      },
    ],
  });
  if (response.stop_reason === 'refusal') throw new AcademicError('AI_REFUSED');
  const answer = response.content
    .flatMap(b => (b.type === 'text' ? [b.text] : []))
    .join('\n')
    .trim();
  return {answer, aiLeft: left};
}
