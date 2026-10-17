import 'fake-indexeddb/auto';
import {afterEach, beforeEach, expect, it, vi} from 'vitest';
vi.mock('@/offline/auto-save', () => ({refreshOfflineCopies: vi.fn(async () => ({}))}));
import {bindActor, cacheSnapshot, clearLocal, localStore, partition} from '@/offline/store';
import {flushPending, pendingFor, queueOffline, NoLocalCopy} from '@/offline/live-sync';
import {createDemoReports} from '@/demo/report-fixtures';
import {eligibleAttendance} from '@/domain/attendance';

const state = createDemoReports(),
  actor = crypto.randomUUID(),
  wid = state.grades.roster.academic.workspace.id;
const online = (value: boolean) => Object.defineProperty(globalThis.navigator, 'onLine', {value, configurable: true});
beforeEach(async () => {
  await clearLocal();
  await bindActor(actor, 'live');
  await cacheSnapshot({
    id: partition(actor, 'live', wid),
    actor,
    mode: 'live',
    workspaceId: wid,
    state,
    savedAt: new Date().toISOString(),
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
});
it('a day marked without internet keeps its own id and is sent in order when the connection returns', async () => {
  const ac = state.attendance.roster.academic;
  const year = ac.years.find(y => y.isCurrent)!;
  const section = ac.sections.find(x => x.yearId === year.id && !x.archived)!;
  const place = {yearId: year.id, classId: section.classId, sectionId: section.id};
  const day = {
    operationId: crypto.randomUUID(),
    workspaceId: wid,
    workspaceVersion: 1,
    action: 'session.create' as const,
    ...place,
    subjectId: null,
    date: year.startsOn,
    defaultPresent: false,
    sessionId: crypto.randomUUID(),
  };
  online(false);
  await queueOffline(wid, day);
  const enrollment = eligibleAttendance(state.attendance, place)[0];
  await queueOffline(wid, {
    operationId: crypto.randomUUID(),
    workspaceId: wid,
    workspaceVersion: 1,
    action: 'attendance.save',
    sessionId: day.sessionId,
    records: [{enrollmentId: enrollment.id, baseVersion: 1, status: 'absent', notes: ''}],
  });
  expect(await pendingFor(wid)).toBe(2);
  // The device copy already shows the day and the mark.
  const copy = (await localStore.snapshots.get(partition(actor, 'live', wid)))!;
  expect(copy.state.attendance.sessions.some(x => x.id === day.sessionId)).toBe(true);
  expect(
    copy.state.attendance.records.find(r => r.sessionId === day.sessionId && r.enrollmentId === enrollment.id)?.status
  ).toBe('absent');
  // Still offline: nothing is sent.
  expect(await flushPending()).toBe(0);
  const calls: {url: string; action: string; actor: string | null}[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init: RequestInit) => {
      calls.push({
        url,
        action: JSON.parse(String(init.body)).action,
        actor: new Headers(init.headers).get('X-TeacherPro-Actor'),
      });
      return Response.json({state: {}});
    })
  );
  online(true);
  expect(await flushPending()).toBe(2);
  expect(calls).toEqual([
    {url: '/api/attendance', action: 'session.create', actor},
    {url: '/api/attendance', action: 'attendance.save', actor},
  ]);
  expect(await pendingFor(wid)).toBe(0);
});
it('without a saved copy on this device the teacher is told so', async () => {
  await clearLocal();
  await expect(queueOffline(wid, {})).rejects.toBeInstanceOf(NoLocalCopy);
});
it('an older device copy without daily and monthly grades still accepts them and sends them as a dated save', async () => {
  const {deviceDated} = await import('@/offline/live-sync');
  expect(await deviceDated(wid)).toEqual({scores: [], stale: true});
  expect(await deviceDated(crypto.randomUUID())).toBeNull();
  const g = state.grades,
    book = g.books[0],
    enrollment = g.roster.enrollments.find(e => e.yearId === book.yearId && e.classId === book.classId)!,
    column = g.columns.find(c => c.bookId === book.id)!;
  const cell = {enrollmentId: enrollment.id, columnId: column.id, day: '2026-10-12', score: 7};
  await queueOffline(wid, {
    action: 'dated.save',
    operationId: crypto.randomUUID(),
    workspaceId: wid,
    workspaceVersion: 0,
    bookId: book.id,
    cells: [cell],
  });
  expect(await deviceDated(wid)).toEqual({scores: [cell], stale: false});
  const sent: {url: string; body: unknown}[] = [];
  online(true);
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init: RequestInit) => {
      sent.push({url, body: JSON.parse(String(init.body))});
      return new Response(JSON.stringify({scores: [cell]}), {status: 200});
    })
  );
  expect(await flushPending()).toBe(1);
  expect(sent).toEqual([{url: '/api/grades/dated', body: {workspaceId: wid, bookId: book.id, cells: [cell]}}]);
});
