import 'fake-indexeddb/auto';
import {beforeEach, afterEach, it, expect} from 'vitest';
import {
  OfflineStore,
  bindActor,
  restrictSpaces,
  partition,
  cacheSnapshot,
  enqueue,
  drain,
  clearLocal,
  discardQueue,
  parseOfflineCommand,
  retryDelay,
  markTransportFailure,
  conflicts,
  type Cached,
  type SaveCommand,
} from '@/offline/store';
import {createDemoReports} from '@/demo/report-fixtures';
let db: OfflineStore, cached: Cached;
beforeEach(async () => {
  db = new OfflineStore('test-' + crypto.randomUUID());
  const state = createDemoReports(),
    actor = crypto.randomUUID();
  cached = {
    id: partition(actor, 'live', state.grades.roster.academic.workspace.id),
    actor,
    mode: 'live',
    workspaceId: state.grades.roster.academic.workspace.id,
    state,
    savedAt: new Date().toISOString(),
  };
  await bindActor(actor, 'live', db);
  await cacheSnapshot(cached, db);
});
afterEach(async () => {
  await db.delete();
});
function cmd(score = 41): Extract<SaveCommand, {action: 'grades.save'}> {
  const g = cached.state.grades,
    e = g.roster.enrollments[0],
    c = g.columns[0];
  return {
    operationId: crypto.randomUUID(),
    workspaceId: cached.workspaceId,
    workspaceVersion: g.roster.academic.workspace.version,
    action: 'grades.save',
    bookId: g.books[0].id,
    cells: [
      {
        enrollmentId: e.id,
        columnId: c.id,
        score,
        baseVersion: g.cells.find(r => r.enrollmentId === e.id && r.columnId === c.id)!.version,
      },
    ],
  };
}
it('atomically persists a projected snapshot and an immutable UUID operation', async () => {
  const c = cmd();
  await enqueue(cached.id, c, db);
  const saved = (await db.snapshots.get(cached.id))!;
  expect(
    saved.state.grades.cells.find(r => r.enrollmentId === c.cells[0].enrollmentId && r.columnId === c.cells[0].columnId)
      ?.score
  ).toBe(41);
  expect(saved.state.attendance.roster).toEqual(saved.state.grades.roster);
  expect((await db.queue.toArray())[0]).toMatchObject({
    operationId: c.operationId,
    retryCount: 0,
    syncStatus: 'pending',
    baseVersion: c.workspaceVersion,
  });
  db.close();
  await db.open();
  expect(await db.queue.count()).toBe(1);
});
it('invalid and stale edits roll back both the snapshot and queue', async () => {
  await expect(enqueue(cached.id, {...cmd(), cells: [{...cmd().cells[0], baseVersion: 999}]}, db)).rejects.toThrow(
    'VERSION_CONFLICT'
  );
  expect(await db.queue.count()).toBe(0);
  expect(await db.snapshots.get(cached.id)).toEqual(cached);
  await expect(enqueue(cached.id, {...cmd(), cells: [{...cmd().cells[0], score: 101}]}, db)).rejects.toThrow();
  expect(await db.queue.count()).toBe(0);
});
it('allows only grade and attendance saves; sensitive or configuration actions never queue', () => {
  expect(() => parseOfflineCommand({action: 'promotion.execute'})).toThrow('OFFLINE_ACTION_DENIED');
  expect(() => parseOfflineCommand({...cmd(), action: 'book.create'})).toThrow('OFFLINE_ACTION_DENIED');
});
it('retries a lost response with exactly the same UUID and payload after exponential backoff', async () => {
  const c = cmd();
  await enqueue(cached.id, c, db);
  const payloads: unknown[] = [];
  await drain(
    cached.id,
    async q => {
      payloads.push(q.payload);
      throw new Error('lost reply');
    },
    db,
    10000
  );
  const job = (await db.queue.toArray())[0];
  expect(job.retryCount).toBe(1);
  expect(job.retryAt).toBe(12000);
  await drain(
    cached.id,
    async () => {
      throw new Error('must not send early');
    },
    db,
    11000
  );
  expect((await db.queue.toArray())[0].retryCount).toBe(1);
  await drain(
    cached.id,
    async q => {
      payloads.push(q.payload);
      return {ok: true, status: 200};
    },
    db,
    12000
  );
  expect(payloads).toEqual([c, c]);
  expect(await db.queue.count()).toBe(0);
  expect(retryDelay(20)).toBe(60000);
});
it('conflict blocks subsequent saves and retries until a deliberate resolution', async () => {
  await enqueue(cached.id, cmd(), db);
  await drain(cached.id, async () => ({ok: false, status: 409, code: 'VERSION_CONFLICT'}), db);
  const jobs = await db.queue.toArray();
  expect(jobs[0].syncStatus).toBe('conflict');
  let sent = false;
  await drain(
    cached.id,
    async () => {
      sent = true;
      return {ok: true, status: 200};
    },
    db
  );
  expect(sent).toBe(false);
  await expect(enqueue(cached.id, cmd(), db)).rejects.toThrow('RESOLVE_CONFLICT');
  expect(conflicts(jobs, cached.state)[0]).toMatchObject({mine: 41, server: 80});
  await discardQueue(cached.id, cached.state, db);
  expect(await db.queue.count()).toBe(0);
  expect((await db.snapshots.get(cached.id))?.state).toEqual(cached.state);
});
it('account switch and logout remove every local snapshot and pending operation', async () => {
  await enqueue(cached.id, cmd(), db);
  await bindActor(crypto.randomUUID(), 'live', db);
  expect(await db.queue.count()).toBe(0);
  expect(await db.snapshots.count()).toBe(0);
  await expect(cacheSnapshot(cached, db)).rejects.toThrow('ACCOUNT_CHANGED');
  await clearLocal(db);
  expect(await db.binding.count()).toBe(0);
});
it('refuses replacing cached data while pending changes exist', async () => {
  await enqueue(cached.id, cmd(), db);
  await expect(cacheSnapshot(cached, db)).rejects.toThrow('PENDING_CHANGES');
  expect(await db.queue.count()).toBe(1);
});
it('queues sequential versions and only drains the oldest job', async () => {
  await enqueue(cached.id, cmd(), db);
  cached = (await db.snapshots.get(cached.id))!;
  await enqueue(cached.id, cmd(42), db);
  const jobs = await db.queue.orderBy('sequence').toArray();
  expect(jobs[1].payload.workspaceVersion).toBe(jobs[0].payload.workspaceVersion + 1);
  let sent = '';
  await drain(
    cached.id,
    async q => {
      sent = q.operationId;
      return {ok: true, status: 200};
    },
    db
  );
  expect(sent).toBe(jobs[0].operationId);
  expect(await db.queue.count()).toBe(1);
});
it('attendance saves preserve notes and unmarked as separate from absence', async () => {
  const s = cached.state.attendance,
    session = s.sessions[0],
    r = s.records.find(r => r.sessionId === session.id)!;
  await enqueue(
    cached.id,
    {
      operationId: crypto.randomUUID(),
      workspaceId: cached.workspaceId,
      workspaceVersion: cached.state.grades.roster.academic.workspace.version,
      action: 'attendance.save',
      sessionId: session.id,
      records: [{enrollmentId: r.enrollmentId, baseVersion: r.version, status: null, notes: 'ملاحظة دون إنترنت'}],
    },
    db
  );
  expect(
    (await db.snapshots.get(cached.id))?.state.attendance.records.find(
      c => c.sessionId === session.id && c.enrollmentId === r.enrollmentId
    )
  ).toMatchObject({status: null, notes: 'ملاحظة دون إنترنت', version: r.version + 1});
});
it('permanent permission errors block, whereas 429 and temporary server errors back off', async () => {
  await enqueue(cached.id, cmd(), db);
  await drain(cached.id, async () => ({ok: false, status: 429, code: 'RATE_LIMITED'}), db, 10000);
  expect((await db.queue.toArray())[0].syncStatus).toBe('pending');
  await drain(cached.id, async () => ({ok: false, status: 403, code: 'YEAR_CLOSED'}), db, 12000);
  expect((await db.queue.toArray())[0].syncStatus).toBe('blocked');
});
it('identity-probe network failures also back off without changing the queued payload', async () => {
  const c = cmd();
  await enqueue(cached.id, c, db);
  await markTransportFailure(cached.id, db);
  const job = (await db.queue.toArray())[0];
  expect(job.payload).toEqual(c);
  expect(job.retryCount).toBe(1);
  expect(job.retryAt).toBeGreaterThan(Date.now());
  await markTransportFailure(cached.id, db);
  expect((await db.queue.toArray())[0].retryCount).toBe(1);
});
it('removes a revoked workspace without deleting another allowed partition', async () => {
  await enqueue(cached.id, cmd(), db);
  const otherId = crypto.randomUUID(),
    other = {...cached, id: partition(cached.actor, 'live', otherId), workspaceId: otherId};
  await cacheSnapshot(other, db);
  await restrictSpaces(cached.actor, 'live', [otherId], db);
  expect(await db.snapshots.get(cached.id)).toBeUndefined();
  expect(await db.queue.count()).toBe(0);
  expect(await db.snapshots.get(other.id)).toEqual(other);
});
it('daily and monthly grades wait on the device and are sent as a plain dated save', async () => {
  await cacheSnapshot(cached, db);
  const g = cached.state.grades,
    book = g.books[0],
    enrollment = g.roster.enrollments.find(e => e.yearId === book.yearId && e.classId === book.classId)!,
    column = g.columns.find(c => c.bookId === book.id)!;
  const cmd = {
    action: 'dated.save',
    operationId: crypto.randomUUID(),
    workspaceId: cached.workspaceId,
    workspaceVersion: 0,
    bookId: book.id,
    cells: [{enrollmentId: enrollment.id, columnId: column.id, day: '2026-10-12', score: 9}],
  };
  expect(parseOfflineCommand(cmd).action).toBe('dated.save');
  expect(() => parseOfflineCommand({...cmd, cells: []})).toThrow('OFFLINE_ACTION_DENIED');
  await enqueue(cached.id, cmd, db);
  const copy = await db.snapshots.get(cached.id);
  expect(copy!.state.dated).toEqual([{enrollmentId: enrollment.id, columnId: column.id, day: '2026-10-12', score: 9}]);
  const [q] = await db.queue.toArray();
  expect(q.entity).toBe('dated');
  const {sendTarget} = await import('@/offline/store');
  expect(sendTarget(q)).toEqual({
    url: '/api/grades/dated',
    body: {workspaceId: cached.workspaceId, bookId: book.id, cells: cmd.cells},
  });
});
