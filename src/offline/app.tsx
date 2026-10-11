import {useEffect, useState, useRef} from 'react';
import {createRoot} from 'react-dom/client';
import {
  localStore,
  bindActor,
  restrictSpaces,
  cacheSnapshot,
  partition,
  enqueue,
  drain,
  isDue,
  markTransportFailure,
  clearLocal,
  discardQueue,
  conflicts,
  type Cached,
  type Pending,
  type SaveCommand,
} from './store';
import {parseScore} from '@/domain/grades';
import type {ReportSnapshot} from '@/domain/reports';
import type {AttendanceStatus} from '@/domain/attendance';
import {ar} from '@/i18n/ar';
type Info = {actor: string; spaces: {id: string; name: string}[]; state?: ReportSnapshot};
const bidiName = (value: string) => (/^\d/.test(value) ? '\u2066' + value + '\u2069' : value);
const labels = {present: 'حاضر', absent: 'غائب', late: 'متأخر', excused: 'مجاز', unmarked: 'غير مسجل'};
function App() {
  const [caches, setCaches] = useState<Cached[]>([]),
    [id, setId] = useState(''),
    [info, setInfo] = useState<Info | null>(null),
    [demo, setDemo] = useState(false),
    [loaded, setLoaded] = useState(false),
    [online, setOnline] = useState(navigator.onLine),
    [clock] = useState(() => Date.now()),
    [busy, setBusy] = useState(false),
    [isSyncing, setIsSyncing] = useState(false),
    [error, setError] = useState(''),
    [queue, setQueue] = useState<Pending[]>([]),
    [tab, setTab] = useState<'grades' | 'attendance'>('grades'),
    [entity, setEntity] = useState(''),
    [draft, setDraft] = useState<Record<string, string>>({}),
    [notes, setNotes] = useState<Record<string, string>>({}),
    [remote, setRemote] = useState<ReportSnapshot | null>(null),
    [registration, setRegistration] = useState<ServiceWorkerRegistration | null>(null),
    [update, setUpdate] = useState(false),
    [install, setInstall] = useState<Event | null>(null);
  const syncing = useRef(false),
    draftRef = useRef(draft);
  useEffect(() => {
    draftRef.current = draft;
  }, [draft]);
  const current = caches.find(c => c.id === id),
    s = current?.state,
    ws = s?.grades.roster.academic.workspace;
  const editable =
    ws && ['active', 'trialing'].includes(ws.subscriptionStatus) && Date.parse(ws.subscriptionEndsAt) > clock;
  async function reload(selected = id) {
    const list = await localStore.snapshots.toArray();
    setCaches(list);
    if (selected) setQueue(await localStore.queue.where('partition').equals(selected).sortBy('sequence'));
  }
  async function api(mode = demo, workspace?: string): Promise<Info> {
    const r = await fetch(mode ? '/api/offline/demo' : `/api/offline${workspace ? '?workspace=' + workspace : ''}`, {
      cache: 'no-store',
      credentials: 'same-origin',
    });
    if ([401, 403].includes(r.status)) {
      await clearLocal();
      setCaches([]);
      setId('');
      setInfo(null);
      throw new Error(ar.offlineLogin);
    }
    if (!r.ok) throw new Error(ar.offlineConnection);
    return r.json();
  }
  async function connect(mode = false) {
    setBusy(true);
    setError('');
    try {
      const value = await api(mode);
      await bindActor(value.actor, mode ? 'demo' : 'live');
      await restrictSpaces(
        value.actor,
        mode ? 'demo' : 'live',
        value.spaces.map(w => w.id)
      );
      setInfo(value);
      setDemo(mode);
      await reload();
    } catch (e) {
      setError(e instanceof Error ? e.message : ar.offlineStorage);
    } finally {
      setLoaded(true);
      setBusy(false);
    }
  }
  // Initialize once; account mode is read from IndexedDB, not component state.
  useEffect(() => {
    let active = true;
    async function init() {
      try {
        if (navigator.onLine) {
          const bound = await localStore.binding.get('active');
          await connect(bound?.mode === 'demo');
        }
        const list = await localStore.snapshots.toArray();
        if (active) {
          setCaches(list);
          setId(list[0]?.id ?? '');
          setDemo(list[0]?.mode === 'demo');
          setLoaded(true);
        }
      } catch {
        if (active) {
          setLoaded(true);
          setError(ar.offlineStorage);
        }
      }
    }
    void init();
    const on = () => setOnline(navigator.onLine);
    window.addEventListener('online', on);
    window.addEventListener('offline', on);
    const channel = new BroadcastChannel('teacherpro-offline');
    channel.onmessage = async event => {
      if (event.data === 'refresh') {
        const list = await localStore.snapshots.toArray();
        setCaches(list);
        setId(current => (list.some(c => c.id === current) ? current : ''));
      } else {
        setCaches([]);
        setId('');
        setInfo(null);
        setDraft({});
        setQueue([]);
      }
    };
    const prompt = (e: Event) => {
      e.preventDefault();
      setInstall(e);
    };
    window.addEventListener('beforeinstallprompt', prompt);
    if ('serviceWorker' in navigator)
      navigator.serviceWorker
        .register('/sw.js', {updateViaCache: 'none'})
        .then(r => {
          setRegistration(r);
          setUpdate(!!r.waiting && !!r.active);
          r.addEventListener('updatefound', () =>
            r.installing?.addEventListener('statechange', () => {
              setUpdate(!!r.waiting && !!r.active);
            })
          );
        })
        .catch(() => setError(ar.offlineWorker));
    return () => {
      active = false;
      channel.close();
      window.removeEventListener('online', on);
      window.removeEventListener('offline', on);
      window.removeEventListener('beforeinstallprompt', prompt);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    let active = true;
    Promise.all([localStore.snapshots.toArray(), localStore.queue.where('partition').equals(id).sortBy('sequence')])
      .then(([list, pending]) => {
        if (active) {
          setCaches(list);
          setQueue(pending);
        }
      })
      .catch(() => setError(ar.offlineStorage));
    return () => {
      active = false;
    };
  }, [id, tab]);
  useEffect(() => {
    const leave = (e: BeforeUnloadEvent) => {
      if (Object.keys(draftRef.current).length) e.preventDefault();
    };
    window.addEventListener('beforeunload', leave);
    return () => window.removeEventListener('beforeunload', leave);
  }, []);
  async function download(workspace: string) {
    if (!info) return;
    setBusy(true);
    setError('');
    try {
      const value = await api(demo, workspace);
      if (value.actor !== info.actor) {
        await bindActor(value.actor, demo ? 'demo' : 'live');
        setCaches([]);
        setInfo(value);
        setId('');
        throw new Error(ar.offlineAccountChanged);
      }
      if (!value.state) throw new Error(ar.offlineConnection);
      const key = partition(value.actor, demo ? 'demo' : 'live', workspace);
      if (navigator.storage?.persist) await navigator.storage.persist().catch(() => false);
      await cacheSnapshot({
        id: key,
        actor: value.actor,
        workspaceId: workspace,
        mode: demo ? 'demo' : 'live',
        state: value.state,
        savedAt: new Date().toISOString(),
      });
      setId(key);
      await reload(key);
    } catch (e) {
      setError(e instanceof Error ? e.message : ar.offlineStorage);
    } finally {
      setBusy(false);
    }
  }
  async function save() {
    if (!current || !s || !ws || !entity) return;
    setBusy(true);
    setError('');
    try {
      const base = {operationId: crypto.randomUUID(), workspaceId: ws.id, workspaceVersion: ws.version};
      let cmd: SaveCommand;
      if (tab === 'grades') {
        cmd = {
          ...base,
          action: 'grades.save',
          bookId: entity,
          cells: Object.entries(draft).map(([key, v]) => {
            const [enrollmentId, columnId] = key.split(':');
            const col = s.grades.columns.find(c => c.id === columnId)!;
            return {
              enrollmentId,
              columnId,
              score: parseScore(v, col.maxScore),
              baseVersion:
                s.grades.cells.find(c => c.enrollmentId === enrollmentId && c.columnId === columnId)?.version ?? 0,
            };
          }),
        };
      } else {
        cmd = {
          ...base,
          action: 'attendance.save',
          sessionId: entity,
          records: Object.entries(draft).map(([enrollmentId, v]) => ({
            enrollmentId,
            status: v === 'unmarked' ? null : (v as AttendanceStatus),
            notes:
              notes[enrollmentId] ??
              s.attendance.records.find(r => r.sessionId === entity && r.enrollmentId === enrollmentId)?.notes ??
              '',
            baseVersion:
              s.attendance.records.find(r => r.sessionId === entity && r.enrollmentId === enrollmentId)?.version ?? 0,
          })),
        };
      }
      await enqueue(current.id, cmd);
      setDraft({});
      setNotes({});
      await reload(current.id);
    } catch {
      setError(`${ar.offlineSaveError} `);
    } finally {
      setBusy(false);
    }
  }
  async function sync(automatic = false) {
    if (syncing.current || !current || !online || Object.keys(draftRef.current).length) return;
    syncing.current = true;
    setIsSyncing(true);
    setError('');
    try {
      const first = (await localStore.queue.where('partition').equals(current.id).sortBy('sequence'))[0];
      if (automatic && (!first || first.syncStatus !== 'pending' || !isDue(first))) return;
      const value = await api(current.mode === 'demo');
      await bindActor(value.actor, current.mode);
      if (value.actor !== current.actor) {
        setCaches([]);
        setId('');
        setInfo(value);
        throw new Error(ar.offlineAccountChanged);
      }
      if (!value.spaces.some(w => w.id === current.workspaceId)) {
        await clearLocal();
        setCaches([]);
        setId('');
        throw new Error(ar.offlineLogin);
      }
      const run = async () => {
        await drain(current.id, async q => {
          const r = await fetch(
            current.mode === 'demo' ? '/api/offline/demo' : q.entity === 'grades' ? '/api/grades' : '/api/attendance',
            {
              method: 'POST',
              credentials: 'same-origin',
              headers: {'Content-Type': 'application/json', 'X-TeacherPro-Actor': current.actor},
              body: JSON.stringify(q.payload),
            }
          );
          if (r.status === 401) {
            await clearLocal();
            setCaches([]);
            setId('');
          }
          const body = await r.json();
          return {ok: r.ok, status: r.status, code: body.error?.code};
        });
      };
      if (navigator.locks) await navigator.locks.request('teacherpro-sync', run);
      else await run();
      const pending = await localStore.queue.where('partition').equals(current.id).count();
      if (!pending) {
        const fresh = await api(current.mode === 'demo', current.workspaceId);
        if (fresh.actor !== current.actor) throw new Error(ar.offlineAccountChanged);
        await cacheSnapshot({...current, state: fresh.state!, savedAt: new Date().toISOString()});
      }
      await reload(current.id);
    } catch (e) {
      await markTransportFailure(current.id).catch(() => {});
      await reload(current.id);
      setError(e instanceof Error ? e.message : ar.offlineConnection);
    } finally {
      syncing.current = false;
      setIsSyncing(false);
    }
  }
  useEffect(() => {
    const timer = setInterval(() => void sync(true), 2000);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current, online]);
  async function review() {
    if (!current) return;
    setBusy(true);
    try {
      const value = await api(current.mode === 'demo', current.workspaceId);
      if (value.actor !== current.actor) {
        await bindActor(value.actor, current.mode);
        throw new Error(ar.offlineAccountChanged);
      }
      setRemote(value.state!);
    } catch (e) {
      setError(e instanceof Error ? e.message : ar.offlineConnection);
    } finally {
      setBusy(false);
    }
  }
  async function discard() {
    if (!current || !remote || !confirm(ar.offlineDiscardConfirm)) return;
    await discardQueue(current.id, remote);
    setRemote(null);
    await reload(current.id);
  }
  const a = s?.grades.roster.academic,
    books = s?.grades.books ?? [],
    sessions = s?.attendance.sessions ?? [];
  const book = books.find(b => b.id === entity),
    session = sessions.find(r => r.id === entity),
    year = a?.years.find(y => y.id === (book?.yearId ?? session?.yearId));
  const allowed = !!editable && year?.status === 'open' && !queue.some(q => q.syncStatus !== 'pending');
  const roster =
    s?.grades.roster.enrollments.filter(e =>
      tab === 'grades'
        ? e.yearId === book?.yearId && e.classId === book.classId
        : s.attendance.records.some(r => r.sessionId === session?.id && r.enrollmentId === e.id)
    ) ?? [];
  const columns =
    s?.grades.columns
      .filter(c => c.bookId === book?.id && !c.archived && c.enabled)
      .sort((a, b) => a.sortOrder - b.sortOrder) ?? [];
  function choose(value: string) {
    if (Object.keys(draft).length && !confirm(ar.offlineDraftConfirm)) return;
    setEntity(value);
    setDraft({});
    setNotes({});
  }
  return (
    <main>
      <header>
        <div>
          <h1>TeacherPro · {ar.offlineTitle}</h1>
          <p className={online ? 'status online' : 'status offline'}>
            {online ? ar.offlineOnline : ar.offlineDisconnected}
            {queue.length > 0 && ` · ${queue.length} ${ar.offlinePending}`}
          </p>
        </div>
        <a href={current?.mode === 'demo' ? '/demo' : '/dashboard'}>{ar.home}</a>
      </header>
      <section className="how">
        <h2>{ar.offlineHowTitle}</h2>
        <p>{ar.offlineHowIntro}</p>
        <ol>
          <li>{ar.offlineStep1}</li>
          <li>{ar.offlineStep2}</li>
          <li>{ar.offlineStep3}</li>
        </ol>
        <p className="notice">{ar.offlinePrivacy}</p>
      </section>
      {!loaded ? (
        <p>{ar.pending}</p>
      ) : (
        <>
          <section>
            <div className="actions">
              <button className="primary" disabled={!online || busy} onClick={() => connect(false)}>
                {ar.offlineConnect}
              </button>
              {info?.spaces.map(w => (
                <button
                  className="primary"
                  disabled={busy || !online || Object.keys(draft).length > 0}
                  key={w.id}
                  onClick={() => download(w.id)}
                >
                  {ar.offlineDownload} · {w.name}
                </button>
              ))}
            </div>
            <p className="muted">{ar.offlineIos}</p>
            <div className="actions secondary">
              <span className="muted">{ar.offlineMoreOptions}:</span>
              <button disabled={!online || busy} onClick={() => connect(true)}>
                {ar.offlineDemo}
              </button>
              <button
                onClick={async () => {
                  if (confirm(ar.offlineClearConfirm)) {
                    await clearLocal();
                    setCaches([]);
                    setInfo(null);
                    setId('');
                  }
                }}
              >
                {ar.offlineClear}
              </button>
              {install && (
                <button
                  onClick={() => {
                    void (install as Event & {prompt: () => Promise<void>}).prompt();
                    setInstall(null);
                  }}
                >
                  {ar.offlineInstall}
                </button>
              )}
            </div>
          </section>
          {update && (
            <section>
              <p>{ar.offlineUpdateHint}</p>
              <button
                disabled={busy || isSyncing || Object.keys(draft).length > 0}
                onClick={() => {
                  navigator.serviceWorker.addEventListener('controllerchange', () => location.reload(), {once: true});
                  registration?.waiting?.postMessage('ACTIVATE');
                }}
              >
                {ar.offlineUpdate}
              </button>
            </section>
          )}
          {error && (
            <p role="alert" className="error">
              {error}
            </p>
          )}
          <section>
            <label>
              {ar.offlineWorkspace}
              <select
                aria-label={ar.offlineWorkspace}
                value={id}
                onChange={e => {
                  if (!Object.keys(draft).length || confirm(ar.offlineDraftConfirm)) {
                    setEntity('');
                    setDraft({});
                    setNotes({});
                    setRemote(null);
                    setId(e.target.value);
                  }
                }}
              >
                <option value="">{ar.offlineChoose}</option>
                {caches.map(c => (
                  <option key={c.id} value={c.id}>
                    {c.state.grades.roster.academic.workspace.name} ·{' '}
                    {c.mode === 'demo' ? ar.offlineDemo : ar.offlineLive}
                  </option>
                ))}
              </select>
            </label>
            {current && (
              <p>
                {ar.offlineSnapshotDate}:{' '}
                {new Date(current.savedAt).toLocaleString('ar-IQ', {timeZone: 'Asia/Baghdad'})}
              </p>
            )}
            {current && (
              <>
                <div className="actions">
                  <button
                    onClick={() => {
                      if (!Object.keys(draft).length || confirm(ar.offlineDraftConfirm)) {
                        setEntity('');
                        setDraft({});
                        setNotes({});
                        setRemote(null);
                        setTab('grades');
                      }
                    }}
                  >
                    {ar.grades}
                  </button>
                  <button
                    onClick={() => {
                      if (!Object.keys(draft).length || confirm(ar.offlineDraftConfirm)) {
                        setEntity('');
                        setDraft({});
                        setNotes({});
                        setRemote(null);
                        setTab('attendance');
                      }
                    }}
                  >
                    {ar.attendance}
                  </button>
                  <button disabled={!online || busy} onClick={() => sync()}>
                    {ar.offlineSync}
                  </button>
                </div>
                <label>
                  {tab === 'grades' ? ar.offlineBook : ar.offlineSession}
                  <select
                    aria-label={tab === 'grades' ? ar.offlineBook : ar.offlineSession}
                    value={entity}
                    onChange={e => choose(e.target.value)}
                  >
                    <option value="">{ar.offlineChoose}</option>
                    {tab === 'grades'
                      ? books.map(b => (
                          <option key={b.id} value={b.id}>
                            {bidiName(a?.years.find(y => y.id === b.yearId)?.name ?? '')} ·{' '}
                            {a?.classes.find(c => c.id === b.classId)?.name} ·{' '}
                            {a?.subjects.find(s => s.id === b.subjectId)?.name}
                          </option>
                        ))
                      : sessions
                          .filter(r => !r.archived)
                          .map(r => (
                            <option key={r.id} value={r.id}>
                              {r.date} · {a?.classes.find(c => c.id === r.classId)?.name} ·{' '}
                              {a?.sections.find(s => s.id === r.sectionId)?.name} ·{' '}
                              {r.subjectId ? a?.subjects.find(s => s.id === r.subjectId)?.name : 'حضور عام'}
                            </option>
                          ))}
                  </select>
                </label>
                {entity && !allowed && <p>{ar.offlineReadOnly}</p>}
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>{ar.offlineStudent}</th>
                        {tab === 'grades' ? (
                          columns.map(c => (
                            <th key={c.id}>
                              {c.name === c.kind ? ar.gradeKinds[c.kind] : c.name} / {c.maxScore}
                            </th>
                          ))
                        ) : (
                          <>
                            <th>{ar.offlineStatus}</th>
                            <th>{ar.offlineNote}</th>
                          </>
                        )}
                      </tr>
                    </thead>
                    <tbody>
                      {roster.map(e => {
                        const st = s!.grades.roster.students.find(st => st.id === e.studentId)!;
                        return (
                          <tr key={e.id}>
                            <th>
                              {st.name} · {st.code}
                            </th>
                            {tab === 'grades' ? (
                              columns.map(c => {
                                const key = `${e.id}:${c.id}`,
                                  cell = s!.grades.cells.find(r => r.enrollmentId === e.id && r.columnId === c.id);
                                return (
                                  <td key={c.id}>
                                    <input
                                      aria-label={`${st.name} ${c.name === c.kind ? ar.gradeKinds[c.kind] : c.name}`}
                                      disabled={!allowed || busy || e.status !== 'active' || st.archived}
                                      inputMode="decimal"
                                      value={
                                        draft[key] ??
                                        (cell?.score === null || cell?.score === undefined ? '' : String(cell.score))
                                      }
                                      onChange={event => setDraft(d => ({...d, [key]: event.target.value}))}
                                    />
                                  </td>
                                );
                              })
                            ) : (
                              <>
                                <td>
                                  <select
                                    aria-label={`${ar.offlineStatus} ${st.name}`}
                                    disabled={!allowed || busy || e.status !== 'active' || st.archived}
                                    value={
                                      draft[e.id] ??
                                      s!.attendance.records.find(r => r.sessionId === entity && r.enrollmentId === e.id)
                                        ?.status ??
                                      'unmarked'
                                    }
                                    onChange={event => setDraft(d => ({...d, [e.id]: event.target.value}))}
                                  >
                                    {Object.entries(labels).map(([k, v]) => (
                                      <option key={k} value={k}>
                                        {v}
                                      </option>
                                    ))}
                                  </select>
                                </td>
                                <td>
                                  <input
                                    aria-label={`${ar.offlineNote} ${st.name}`}
                                    maxLength={500}
                                    disabled={!allowed || busy || e.status !== 'active' || st.archived}
                                    value={
                                      notes[e.id] ??
                                      s!.attendance.records.find(r => r.sessionId === entity && r.enrollmentId === e.id)
                                        ?.notes ??
                                      ''
                                    }
                                    onChange={event => {
                                      setNotes(n => ({...n, [e.id]: event.target.value}));
                                      setDraft(d => ({
                                        ...d,
                                        [e.id]:
                                          d[e.id] ??
                                          s!.attendance.records.find(
                                            r => r.sessionId === entity && r.enrollmentId === e.id
                                          )?.status ??
                                          'unmarked',
                                      }));
                                    }}
                                  />
                                </td>
                              </>
                            )}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                <button disabled={!Object.keys(draft).length || busy || !allowed} onClick={save}>
                  {ar.offlineSaveLocal}
                </button>
                <p>
                  {Object.keys(draft).length
                    ? ar.offlineUnsaved
                    : queue.length
                      ? ar.offlineSavedLocal
                      : ar.offlineSynced}
                </p>
                <ul>
                  {queue.map(q => (
                    <li key={q.operationId}>
                      {q.entity === 'grades' ? ar.grades : ar.attendance} ·{' '}
                      {q.syncStatus === 'pending'
                        ? ar.offlinePending
                        : q.syncStatus === 'conflict'
                          ? ar.offlineConflict
                          : ar.offlineReadOnly}{' '}
                      · {ar.offlineRetries}: {q.retryCount}
                    </li>
                  ))}
                </ul>
                {queue.some(q => q.syncStatus !== 'pending') && (
                  <button disabled={!online || busy} onClick={review}>
                    {ar.offlineReview}
                  </button>
                )}
                {remote && (
                  <div>
                    <h2>{ar.offlineConflict}</h2>
                    <p>{ar.offlineConflictHint}</p>
                    <table className="conflict-table">
                      <thead>
                        <tr>
                          <th>{ar.offlineStudent}</th>
                          <th>{ar.offlineMine}</th>
                          <th>{ar.offlineServer}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {conflicts(queue, remote).map((r, i) => (
                          <tr key={i}>
                            <td>{r.label}</td>
                            <td>{String(r.mine ?? '—')}</td>
                            <td>{String(r.server ?? '—')}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    <button onClick={discard}>{ar.offlineAcceptServer}</button>
                    <p>{ar.offlineReenter}</p>
                  </div>
                )}
              </>
            )}
          </section>
          <p>{ar.offlineSensitive}</p>
        </>
      )}
    </main>
  );
}
createRoot(document.getElementById('app')!).render(<App />);
