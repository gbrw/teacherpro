import Dexie, {type Table} from 'dexie';
import {gradeCommandSchema, type GradeCommand} from '@/domain/grades';
import {attendanceCommandSchema, type AttendanceCommand} from '@/domain/attendance';
import type {ReportSnapshot} from '@/domain/reports';
import {applyDemoGrades} from '@/demo/grade-reducer';
import {applyDemoAttendance} from '@/demo/attendance-reducer';
import {applyDated, datedOfflineSchema, type DatedOfflineCommand} from '@/domain/dated';
import {ar} from '@/i18n/ar';
export type SaveCommand =
  | Extract<GradeCommand, {action: 'grades.save'}>
  | Extract<AttendanceCommand, {action: 'attendance.save'}>
  | (Extract<AttendanceCommand, {action: 'session.create'}> & {sessionId: string})
  | DatedOfflineCommand;
export type Cached = {
  id: string;
  actor: string;
  mode: 'live' | 'demo';
  workspaceId: string;
  state: ReportSnapshot;
  savedAt: string;
};
export type Pending = {
  sequence?: number;
  partition: string;
  operationId: string;
  entity: 'grades' | 'attendance' | 'dated';
  entityId: string;
  action: string;
  payload: SaveCommand;
  localTimestamp: string;
  baseVersion: number;
  retryCount: number;
  syncStatus: 'pending' | 'conflict' | 'blocked';
  retryAt: number;
  error?: string;
};
export class OfflineStore extends Dexie {
  snapshots!: Table<Cached, string>;
  queue!: Table<Pending, number>;
  binding!: Table<{id: string; actor: string; mode: string}, string>;
  constructor(name = 'teacherpro-offline-v1') {
    super(name);
    this.version(1).stores({
      snapshots: 'id,actor,workspaceId',
      queue: '++sequence,partition,&operationId',
      binding: 'id',
    });
  }
}
export const localStore = new OfflineStore();
export const partition = (actor: string, mode: string, workspace: string) => `${actor}:${mode}:${workspace}`;
export function parseOfflineCommand(value: unknown): SaveCommand {
  if ((value as {action?: unknown} | null)?.action === 'dated.save') {
    const d = datedOfflineSchema.safeParse(value);
    if (d.success) return d.data;
    throw new Error('OFFLINE_ACTION_DENIED');
  }
  const g = gradeCommandSchema.safeParse(value);
  if (g.success && g.data.action === 'grades.save') return g.data;
  const a = attendanceCommandSchema.safeParse(value);
  if (a.success && a.data.action === 'attendance.save') return a.data;
  // A new attendance day may be queued only with its own id (see migration 0032).
  if (a.success && a.data.action === 'session.create' && a.data.sessionId)
    return a.data as Extract<AttendanceCommand, {action: 'session.create'}> & {sessionId: string};
  throw new Error('OFFLINE_ACTION_DENIED');
}
export function project(state: ReportSnapshot, value: unknown): ReportSnapshot {
  const cmd = parseOfflineCommand(value),
    next = structuredClone(state);
  if (cmd.action === 'dated.save') {
    next.dated = applyDated(next.dated ?? [], cmd.cells);
  } else if (cmd.action === 'grades.save') {
    next.grades = applyDemoGrades(next.grades, cmd);
    next.attendance.roster = next.grades.roster;
  } else {
    next.attendance = applyDemoAttendance(next.attendance, cmd);
    next.grades.roster = next.attendance.roster;
  }
  return next;
}
export const isDue = (q: Pending) => q.retryAt <= Date.now();
export const retryDelay = (count: number) => Math.min(60000, 1000 * 2 ** Math.min(count, 6));
export async function markTransportFailure(id: string, db = localStore) {
  await db.transaction('rw', db.queue, db.snapshots, db.binding, async () => {
    const cached = await db.snapshots.get(id);
    if (!cached) return;
    await assertBinding(cached, db);
    const first = (await db.queue.where('partition').equals(id).sortBy('sequence'))[0];
    if (first && first.syncStatus === 'pending' && isDue(first))
      await db.queue.update(first.sequence!, {
        retryCount: first.retryCount + 1,
        retryAt: Date.now() + retryDelay(first.retryCount + 1),
        error: 'NETWORK_ERROR',
      });
  });
}
export async function clearLocal(db = localStore) {
  await db.transaction('rw', db.snapshots, db.queue, db.binding, async () => {
    await db.snapshots.clear();
    await db.queue.clear();
    await db.binding.clear();
  });
  if (typeof BroadcastChannel !== 'undefined') {
    const channel = new BroadcastChannel('teacherpro-offline');
    channel.postMessage('clear');
    channel.close();
  }
}
export async function bindActor(actor: string, mode: string, db = localStore) {
  let changed = false;
  await db.transaction('rw', db.snapshots, db.queue, db.binding, async () => {
    const previous = await db.binding.get('active');
    if (previous && (previous.actor !== actor || previous.mode !== mode)) {
      await db.snapshots.clear();
      await db.queue.clear();
      changed = true;
    }
    await db.binding.put({id: 'active', actor, mode});
  });
  if (changed && typeof BroadcastChannel !== 'undefined') {
    const channel = new BroadcastChannel('teacherpro-offline');
    channel.postMessage('clear');
    channel.close();
  }
}
export async function restrictSpaces(actor: string, mode: string, allowed: string[], db = localStore) {
  let changed = false;
  await db.transaction('rw', db.snapshots, db.queue, db.binding, async () => {
    const bound = await db.binding.get('active');
    if (bound?.actor !== actor || bound.mode !== mode) throw new Error('ACCOUNT_CHANGED');
    for (const cached of await db.snapshots.where('actor').equals(actor).toArray())
      if (cached.mode === mode && !allowed.includes(cached.workspaceId)) {
        await db.snapshots.delete(cached.id);
        await db.queue.where('partition').equals(cached.id).delete();
        changed = true;
      }
  });
  if (changed && typeof BroadcastChannel !== 'undefined') {
    const channel = new BroadcastChannel('teacherpro-offline');
    channel.postMessage('refresh');
    channel.close();
  }
}
async function assertBinding(cached: Cached, db: OfflineStore) {
  const bound = await db.binding.get('active');
  if (bound?.actor !== cached.actor || bound?.mode !== cached.mode) throw new Error('ACCOUNT_CHANGED');
}
export async function cacheSnapshot(cached: Cached, db = localStore) {
  await db.transaction('rw', db.snapshots, db.queue, db.binding, async () => {
    await assertBinding(cached, db);
    if (await db.queue.where('partition').equals(cached.id).count()) throw new Error('PENDING_CHANGES');
    await db.snapshots.put(cached);
  });
}
export async function enqueue(id: string, value: unknown, db = localStore) {
  const cmd = parseOfflineCommand(value);
  await db.transaction('rw', db.snapshots, db.queue, db.binding, async () => {
    const cached = await db.snapshots.get(id);
    if (!cached) throw new Error('NOT_CACHED');
    await assertBinding(cached, db);
    const existing = await db.queue.where('partition').equals(id).toArray();
    if (existing.some(q => q.syncStatus !== 'pending')) throw new Error('RESOLVE_CONFLICT');
    if (existing.length >= 200) throw new Error('QUEUE_LIMIT');
    if (existing.some(q => q.operationId === cmd.operationId)) throw new Error('DUPLICATE_OPERATION');
    const state = project(cached.state, cmd);
    await db.queue.add({
      partition: id,
      operationId: cmd.operationId,
      entity: cmd.action === 'grades.save' ? 'grades' : cmd.action === 'dated.save' ? 'dated' : 'attendance',
      entityId: cmd.action === 'grades.save' || cmd.action === 'dated.save' ? cmd.bookId : cmd.sessionId,
      action: cmd.action,
      payload: cmd,
      localTimestamp: new Date().toISOString(),
      baseVersion: cmd.workspaceVersion,
      retryCount: 0,
      syncStatus: 'pending',
      retryAt: 0,
    });
    await db.snapshots.put({...cached, state});
  });
}
// Where a waiting change is sent, and what is sent (a dated save goes without its queue fields).
export function sendTarget(q: Pending, demo = false): {url: string; body: unknown} {
  if (demo) return {url: '/api/offline/demo', body: q.payload};
  if (q.payload.action === 'dated.save') {
    const {workspaceId, bookId, cells} = q.payload;
    return {url: '/api/grades/dated', body: {workspaceId, bookId, cells}};
  }
  return {url: q.entity === 'grades' ? '/api/grades' : '/api/attendance', body: q.payload};
}
// The first operation is immutable until acknowledged. A lost response retries the same UUID and payload.
export async function drain(
  id: string,
  send: (q: Pending) => Promise<{ok: boolean; status: number; code?: string}>,
  db = localStore,
  now = Date.now()
) {
  const first = (await db.queue.where('partition').equals(id).sortBy('sequence'))[0];
  if (!first || first.syncStatus !== 'pending' || first.retryAt > now) return;
  const cached = await db.snapshots.get(id);
  if (!cached) throw new Error('NOT_CACHED');
  await assertBinding(cached, db);
  let result;
  try {
    result = await send(first);
  } catch {
    result = {ok: false, status: 0};
  }
  await db.transaction('rw', db.queue, db.binding, async () => {
    await assertBinding(cached, db);
    if (!(await db.queue.get(first.sequence!))) return;
    if (result.ok) {
      await db.queue.delete(first.sequence!);
      return;
    }
    const permanent = result.status >= 400 && result.status < 500 && ![408, 429].includes(result.status);
    await db.queue.update(first.sequence!, {
      retryCount: first.retryCount + 1,
      retryAt: now + retryDelay(first.retryCount + 1),
      syncStatus: result.status === 409 ? 'conflict' : permanent ? 'blocked' : 'pending',
      error: result.code ?? 'NETWORK_ERROR',
    });
  });
}
export function conflicts(pending: Pending[], remote: ReportSnapshot) {
  const a = remote.grades.roster.academic;
  return pending.flatMap<{
    operationId: string;
    label: string;
    mine: string | number | null;
    server: string | number | null;
  }>(q => {
    const cmd = q.payload;
    if (cmd.action === 'dated.save')
      return cmd.cells.map(c => ({
        operationId: q.operationId,
        label: `${c.day} · ${remote.grades.roster.students.find(st => st.id === remote.grades.roster.enrollments.find(e => e.id === c.enrollmentId)?.studentId)?.name ?? ''}`,
        mine: c.score,
        server:
          remote.dated?.find(r => r.enrollmentId === c.enrollmentId && r.columnId === c.columnId && r.day === c.day)
            ?.score ?? null,
      }));
    const source =
      cmd.action === 'grades.save'
        ? remote.grades.books.find(b => b.id === cmd.bookId)
        : remote.attendance.sessions.find(s => s.id === cmd.sessionId);
    const scope = [
      a.years.find(y => y.id === source?.yearId)?.name,
      a.classes.find(c => c.id === source?.classId)?.name,
      a.subjects.find(s => s.id === source?.subjectId)?.name,
      source && 'date' in source ? source.date : '',
    ]
      .filter(Boolean)
      .join(' · ');
    const studentName = (id: string) =>
      remote.grades.roster.students.find(
        st => st.id === remote.grades.roster.enrollments.find(e => e.id === id)?.studentId
      )?.name ?? id;
    if (cmd.action === 'grades.save')
      return cmd.cells.map(c => {
        const col = remote.grades.columns.find(col => col.id === c.columnId);
        return {
          operationId: q.operationId,
          label: `${scope} · ${studentName(c.enrollmentId)} · ${col ? (col.name === col.kind ? ar.gradeKinds[col.kind] : col.name) : c.columnId}`,
          mine: c.score,
          server:
            remote.grades.cells.find(r => r.enrollmentId === c.enrollmentId && r.columnId === c.columnId)?.score ??
            null,
        };
      });
    if (cmd.action === 'session.create')
      return [
        {
          operationId: q.operationId,
          label: `${scope || cmd.date} · ${ar.attendanceSheet.newDay}`,
          mine: cmd.date,
          server: null,
        },
      ];
    return cmd.records.map(r => {
      const row = remote.attendance.records.find(
        c => c.sessionId === cmd.sessionId && c.enrollmentId === r.enrollmentId
      );
      return {
        operationId: q.operationId,
        label: `${scope} · ${studentName(r.enrollmentId)}`,
        mine: `${r.status ? ar[r.status] : ar.unmarked} · ${r.notes}`,
        server: `${row?.status ? ar[row.status] : ar.unmarked} · ${row?.notes ?? ''}`,
      };
    });
  });
}
export async function discardQueue(id: string, remote: ReportSnapshot, db = localStore) {
  await db.transaction('rw', db.snapshots, db.queue, db.binding, async () => {
    const cached = await db.snapshots.get(id);
    if (!cached) throw new Error('NOT_CACHED');
    await assertBinding(cached, db);
    await db.queue.where('partition').equals(id).delete();
    await db.snapshots.put({...cached, state: remote, savedAt: new Date().toISOString()});
  });
}
