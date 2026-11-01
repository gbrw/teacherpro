import 'server-only';
import {transaction} from './db';
import {supabase} from './auth';
import {AcademicError} from '@/domain/academic';
import {fileBucket, type AiKind, type TeacherFile} from '@/domain/files';
import {aiConfigured, answerDocument} from './ai';

// «ملفاتي»: the list and allowances live in the database (private.file_* procedures); the bytes in Supabase Storage,
// read and written with the teacher's own session so the storage policies apply.
const fail = (e: unknown): never => {
  const code = e instanceof Error ? e.message : '';
  throw new AcademicError(
    [
      'FORBIDDEN',
      'NOT_FOUND',
      'INVALID_INPUT',
      'FILES_QUOTA',
      'AI_LIMIT',
      'AI_NOT_IN_PLAN',
      'SUBSCRIPTION_READ_ONLY',
    ].includes(code)
      ? code
      : 'SERVICE_UNAVAILABLE'
  );
};
export {aiConfigured, AiUnavailable} from './ai';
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
    // AI answers are part of PRO (or a trial that started before the 2026-11 plans).
    const plan = (await c.query<{p: string | null}>('SELECT private.ai_plan($1) p', [workspaceId])).rows[0].p;
    return {files, aiLeft: left, aiConfigured: aiConfigured(), aiAllowed: plan !== null};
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
  return {answer: await answerDocument({text, mime: file.mime, data64, prompt}), aiLeft: left};
}
