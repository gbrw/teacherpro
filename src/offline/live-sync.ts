'use client';
import type {ReportSnapshot} from '@/domain/reports';
import {cacheSnapshot, drain, enqueue, localStore, markTransportFailure, sendTarget} from './store';
import {refreshOfflineCopies} from './auto-save';

// The main screens keep working without internet: an edit that cannot reach the server is saved on this device
// (in the same queue the offline page uses) and sent automatically, in order, when the connection returns.

export class NoLocalCopy extends Error {
  name = 'NO_LOCAL_COPY';
}
// A failed fetch (no network, DNS, offline) as opposed to an answer from the server.
export const isNetworkFailure = (e: unknown) => !navigator.onLine || e instanceof TypeError;

async function liveCopy(workspaceId: string) {
  return (await localStore.snapshots.where('workspaceId').equals(workspaceId).toArray()).find(c => c.mode === 'live');
}
// The daily and monthly grades in the device copy (the copy includes waiting changes). `null`: there is no copy;
// `stale`: a copy saved before daily and monthly grades were kept on the device.
export async function deviceDated(workspaceId: string) {
  const copy = await liveCopy(workspaceId);
  if (!copy) return null;
  return {scores: copy.state.dated ?? [], stale: !copy.state.dated};
}
export async function pendingFor(workspaceId: string) {
  const copy = await liveCopy(workspaceId);
  return copy ? localStore.queue.where('partition').equals(copy.id).count() : 0;
}
// Queues one save. When nothing is waiting yet, the device copy is first brought up to date with what the screen
// shows, so the queued change starts from the same versions as the server.
export async function queueOffline(
  workspaceId: string,
  cmd: unknown,
  current?: (copy: ReportSnapshot) => ReportSnapshot
) {
  const copy = await liveCopy(workspaceId);
  if (!copy) throw new NoLocalCopy();
  if (current && !(await localStore.queue.where('partition').equals(copy.id).count()))
    await cacheSnapshot({...copy, state: current(copy.state), savedAt: new Date().toISOString()});
  await enqueue(copy.id, cmd);
}
let flushing = false;
// Sends every waiting change, oldest first; stops at the first one the server refuses (it stays for review).
export async function flushPending() {
  if (flushing || !navigator.onLine) return 0;
  flushing = true;
  let sent = 0;
  try {
    const copies = (await localStore.snapshots.toArray()).filter(c => c.mode === 'live');
    for (const copy of copies) {
      // The connection is back: waiting changes are due now rather than after their back-off.
      await localStore.queue
        .where('partition')
        .equals(copy.id)
        .modify(q => {
          if (q.syncStatus === 'pending') q.retryAt = 0;
        });
      for (let guard = 0; guard < 500; guard++) {
        const before = await localStore.queue.where('partition').equals(copy.id).count();
        if (!before) break;
        await drain(copy.id, async q => {
          const target = sendTarget(q);
          const r = await fetch(target.url, {
            method: 'POST',
            credentials: 'same-origin',
            headers: {'Content-Type': 'application/json', 'X-TeacherPro-Actor': copy.actor},
            body: JSON.stringify(target.body),
          });
          const body = await r.json().catch(() => ({}));
          return {ok: r.ok, status: r.status, code: body.error?.code};
        }).catch(() => markTransportFailure(copy.id));
        const after = await localStore.queue.where('partition').equals(copy.id).count();
        if (after >= before) break;
        sent += before - after;
      }
    }
    if (sent) await refreshOfflineCopies('live').catch(() => {});
    return sent;
  } finally {
    flushing = false;
  }
}
