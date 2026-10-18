'use client';
import {examDocumentSchema, type ExamDocument} from '@/domain/exams';

// Exams written without internet: kept in this browser and uploaded to the account when the connection returns.
// `baseVersion` is the server version the draft started from (null for an exam created on the device).
export type ExamDraft = {
  id: string;
  workspaceId: string;
  title: string;
  document: ExamDocument;
  version: number;
  updatedAt: string;
  baseVersion: number | null;
};
const key = 'masar-exam-drafts';
function all(): ExamDraft[] {
  try {
    const raw = JSON.parse(localStorage.getItem(key) ?? '[]') as ExamDraft[];
    // Parsed, so a draft kept before a new paper feature gets that feature's defaults.
    return raw.flatMap(d => {
      const document = d?.id ? examDocumentSchema.safeParse(d.document) : null;
      return document?.success ? [{...d, document: document.data}] : [];
    });
  } catch {
    return [];
  }
}
function save(list: ExamDraft[]) {
  try {
    localStorage.setItem(key, JSON.stringify(list));
  } catch {
    /* Storage may be full or blocked; the exam stays on screen. */
  }
}
export const draftsFor = (workspaceId: string) => all().filter(d => d.workspaceId === workspaceId);
export const findDraft = (workspaceId: string, id: string) => draftsFor(workspaceId).find(d => d.id === id);
export function keepDraft(draft: ExamDraft) {
  save([draft, ...all().filter(d => d.id !== draft.id)]);
}
export function dropDraft(id: string) {
  save(all().filter(d => d.id !== id));
}
// A failed fetch (no network) as opposed to an answer from the server.
export const isOffline = (e: unknown) => !navigator.onLine || e instanceof TypeError;
type Api = (body: unknown) => Promise<{id: string; version: number; updatedAt: string}>;
// Uploads every draft of a school: new ones are created, edited ones updated. An edit that meets a newer version
// on the server is uploaded as a copy, so nothing written on the device is lost. Stops when the network fails.
export async function uploadDrafts(workspaceId: string, api: Api, copySuffix: string) {
  let uploaded = 0;
  for (const d of draftsFor(workspaceId)) {
    try {
      if (d.baseVersion === null) await api({action: 'create', workspaceId, title: d.title, document: d.document});
      else
        try {
          await api({
            action: 'update',
            workspaceId,
            examId: d.id,
            version: d.baseVersion,
            title: d.title,
            document: d.document,
          });
        } catch (e) {
          if (isOffline(e)) throw e;
          await api({
            action: 'create',
            workspaceId,
            title: `${d.title} (${copySuffix})`.slice(0, 150),
            document: d.document,
          });
        }
      dropDraft(d.id);
      uploaded++;
    } catch (e) {
      if (isOffline(e)) break;
      // Refused for another reason (limit, subscription): it stays on the device.
    }
  }
  return uploaded;
}
