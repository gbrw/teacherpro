import {useEffect, useState, useRef} from 'react';
import {createRoot} from 'react-dom/client';
import {BarChart3, CalendarCheck, ClipboardList, FilePenLine, TriangleAlert, Users, Wifi, WifiOff} from 'lucide-react';
import {
  localStore,
  bindActor,
  cacheSnapshot,
  enqueue,
  drain,
  isDue,
  markTransportFailure,
  clearLocal,
  discardQueue,
  conflicts,
  sendTarget,
  type Cached,
  type Pending,
} from './store';
import type {ReportSnapshot} from '@/domain/reports';
import {AcademicError} from '@/domain/academic';
import {ar} from '@/i18n/ar';
import {GradeSheet} from '@/components/grade-sheet';
import {AttendanceSheet} from '@/components/attendance-sheet';
import {DigitsProvider} from '@/components/digits-provider';
import type {Digits} from '@/lib/digits';
import {applyAppearance} from '@/lib/palette';
import {refreshOfflineCopies, OfflineAccessError} from './auto-save';
import {OfflineStudents} from './students';
import {StatsView} from '@/components/stats-view';
import {ExamDesigner} from '@/components/exam-designer';
import {examDefaults} from '@/domain/exam-defaults';

// The page that opens when there is no internet. It shows the same grade and attendance sheets as the platform,
// from the copy saved on this device; every change is kept on the device first and sent, in order, when the
// connection returns.
type Info = {actor: string; spaces: {id: string; name: string}[]; state?: ReportSnapshot};
type Tab = 'grades' | 'attendance' | 'students' | 'stats' | 'exams';
const tabs: [Tab, typeof Users][] = [
  ['grades', ClipboardList],
  ['attendance', CalendarCheck],
  ['students', Users],
  ['stats', BarChart3],
  ['exams', FilePenLine],
];
// A device copy older than this is flagged so the teacher refreshes it while there is internet.
const staleDays = 3;
// Same look as the platform: the remembered light or dark mode and colour theme.
try {
  applyAppearance(localStorage.getItem('teacherpro-theme') === 'dark');
} catch {
  /* Browser storage is optional. */
}
const digits: Digits = /(?:^|;\s*)masar-digits=latn/.test(document.cookie) ? 'latn' : 'arab';
function App() {
  const [caches, setCaches] = useState<Cached[]>([]),
    [id, setId] = useState(''),
    [loaded, setLoaded] = useState(false),
    [online, setOnline] = useState(navigator.onLine),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [queue, setQueue] = useState<Pending[]>([]),
    [tab, setTab] = useState<Tab>('grades'),
    [remote, setRemote] = useState<ReportSnapshot | null>(null),
    [registration, setRegistration] = useState<ServiceWorkerRegistration | null>(null),
    [update, setUpdate] = useState(false),
    [install, setInstall] = useState<Event | null>(null),
    // Bumped when the sheets must start again from the device copy (after sending or a conflict).
    [epoch, setEpoch] = useState(0);
  const syncing = useRef(false);
  // When the page opened; enough to tell how old the device copy is.
  const [now] = useState(() => Date.now());
  const current = caches.find(c => c.id === id) ?? caches[0];
  async function reload(selected = current?.id) {
    const list = await localStore.snapshots.toArray();
    setCaches(list);
    if (selected) setQueue(await localStore.queue.where('partition').equals(selected).sortBy('sequence'));
  }
  async function api(mode: boolean, workspace?: string): Promise<Info> {
    const r = await fetch(mode ? '/api/offline/demo' : `/api/offline${workspace ? '?workspace=' + workspace : ''}`, {
      cache: 'no-store',
      credentials: 'same-origin',
    });
    if ([401, 403].includes(r.status)) {
      await clearLocal();
      setCaches([]);
      setId('');
      throw new Error(ar.offlineLogin);
    }
    if (!r.ok) throw new Error(ar.offlineConnection);
    return r.json();
  }
  // With internet, every school is saved on this device again.
  async function connect(mode = false) {
    setBusy(true);
    setError('');
    try {
      await refreshOfflineCopies(mode ? 'demo' : 'live');
      const list = await localStore.snapshots.toArray();
      setCaches(list);
      setId(c => (list.some(x => x.id === c) ? c : (list[0]?.id ?? '')));
      setEpoch(e => e + 1);
    } catch (e) {
      if (e instanceof OfflineAccessError) {
        setCaches([]);
        setId('');
        setError(ar.offlineLogin);
      } else setError(e instanceof Error && e.message === 'CONNECTION' ? ar.offlineConnection : ar.offlineStorage);
    } finally {
      setLoaded(true);
      setBusy(false);
    }
  }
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
          setId(c => c || (list[0]?.id ?? ''));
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
      const list = event.data === 'refresh' ? await localStore.snapshots.toArray() : [];
      setCaches(list);
      setId(c => (list.some(x => x.id === c) ? c : ''));
      if (event.data !== 'refresh') setQueue([]);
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
            r.installing?.addEventListener('statechange', () => setUpdate(!!r.waiting && !!r.active))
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
  }, []);
  const currentId = current?.id;
  useEffect(() => {
    if (!currentId) return;
    let active = true;
    localStore.queue
      .where('partition')
      .equals(currentId)
      .sortBy('sequence')
      .then(list => active && setQueue(list))
      .catch(() => setError(ar.offlineStorage));
    return () => {
      active = false;
    };
  }, [currentId]);
  // The sheets save here: on this device first, then sent by the loop below.
  async function keep(cmd: unknown) {
    if (!current) throw new AcademicError('NO_LOCAL_COPY');
    try {
      await enqueue(current.id, cmd);
    } catch (e) {
      throw new AcademicError(e instanceof Error ? e.message : 'SERVICE_UNAVAILABLE');
    }
    setQueue(await localStore.queue.where('partition').equals(current.id).sortBy('sequence'));
  }
  async function sync(automatic = false) {
    if (syncing.current || !current || !navigator.onLine) return;
    syncing.current = true;
    try {
      const first = (await localStore.queue.where('partition').equals(current.id).sortBy('sequence'))[0];
      if (automatic && (!first || first.syncStatus !== 'pending' || !isDue(first))) return;
      const value = await api(current.mode === 'demo');
      await bindActor(value.actor, current.mode);
      if (value.actor !== current.actor) {
        setCaches([]);
        setId('');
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
          const target = sendTarget(q, current.mode === 'demo');
          const r = await fetch(target.url, {
            method: 'POST',
            credentials: 'same-origin',
            headers: {'Content-Type': 'application/json', 'X-TeacherPro-Actor': current.actor},
            body: JSON.stringify(target.body),
          });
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
      // Everything sent: the device copy is refreshed from the server (not while the teacher is typing).
      const typing = document.activeElement instanceof HTMLInputElement;
      if (!pending && !typing) {
        const fresh = await api(current.mode === 'demo', current.workspaceId);
        if (fresh.actor !== current.actor) throw new Error(ar.offlineAccountChanged);
        await cacheSnapshot({...current, state: fresh.state!, savedAt: new Date().toISOString()});
        setEpoch(e => e + 1);
      }
      await reload(current.id);
      setError('');
    } catch (e) {
      await markTransportFailure(current.id).catch(() => {});
      await reload(current.id);
      setError(e instanceof Error ? e.message : ar.offlineConnection);
    } finally {
      syncing.current = false;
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
    setEpoch(e => e + 1);
  }
  const stuck = queue.some(q => q.syncStatus !== 'pending');
  // Leaving or closing the page while changes still wait to be sent asks the teacher to confirm.
  const waiting = queue.length > 0;
  useEffect(() => {
    if (!waiting) return;
    const stay = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', stay);
    return () => window.removeEventListener('beforeunload', stay);
  }, [waiting]);
  const tabClass = (on: boolean) =>
    `flex min-h-10 items-center gap-2 rounded-lg px-4 text-sm font-bold ${on ? 'bg-card text-primary shadow-sm' : 'text-muted-foreground'}`;
  return (
    <div className="min-h-screen bg-background text-foreground">
      <header className="sticky top-0 z-20 border-b border-border bg-card/95 backdrop-blur">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <h1 className="text-lg font-bold">
            {ar.brand} · {ar.offlineTitle}
          </h1>
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 font-semibold ${online ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300' : 'bg-red-500/10 text-red-700 dark:text-red-300'}`}
            >
              {online ? <Wifi className="size-4" /> : <WifiOff className="size-4" />}
              {online ? ar.offlineOnline : ar.offlineDisconnected}
            </span>
            {current && (
              <span className="text-muted-foreground" role="status">
                {queue.length ? `${queue.length} ${ar.offlinePending}` : ar.offlineSynced}
              </span>
            )}
            <a className="btn-secondary min-h-10" href={current?.mode === 'demo' ? '/demo' : '/dashboard'}>
              {ar.home}
            </a>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-7xl space-y-4 px-4 py-5 sm:px-6">
        {/* The most important rule of this page, always in view. */}
        <div
          role="note"
          aria-label={ar.offlineStayTitle}
          className="flex items-start gap-3 rounded-2xl border-2 border-red-500/60 bg-red-500/10 p-4 text-red-900 dark:text-red-100"
        >
          <TriangleAlert className="mt-0.5 size-6 shrink-0 text-red-600 dark:text-red-400" />
          <div>
            <p className="text-base font-bold">{ar.offlineStayTitle}</p>
            <p className="mt-1 text-sm leading-7">{ar.offlineStayText}</p>
          </div>
        </div>
        <p className="text-sm text-muted-foreground">{ar.offlineSimpleHint}</p>
        {current && now - Date.parse(current.savedAt) > staleDays * 86400000 && (
          <p role="status" className="flex items-center gap-2 rounded-xl bg-amber-500/10 p-3 text-sm text-amber-900 dark:text-amber-100">
            <TriangleAlert className="size-4 shrink-0" />
            {ar.offlineStale(Math.floor((now - Date.parse(current.savedAt)) / 86400000))}
          </p>
        )}
        {update && (
          <p className="flex flex-wrap items-center gap-3 rounded-xl bg-sky-500/10 p-3 text-sm">
            {ar.offlineUpdateHint}
            <button
              className="btn-secondary min-h-10"
              disabled={busy}
              onClick={() => {
                navigator.serviceWorker.addEventListener('controllerchange', () => location.reload(), {once: true});
                registration?.waiting?.postMessage('ACTIVATE');
              }}
            >
              {ar.offlineUpdate}
            </button>
          </p>
        )}
        {error && (
          <p role="alert" className="rounded-xl bg-red-500/10 p-3 text-sm text-red-700 dark:text-red-300">
            {error}
          </p>
        )}
        {!loaded ? (
          <p role="status" className="panel p-6 text-sm">
            {ar.pending}
          </p>
        ) : (
          <>
            <div className="flex flex-wrap items-end justify-between gap-3">
              <label className="field min-w-56">
                <span>{ar.offlineWorkspace}</span>
                <select className="control" value={current?.id ?? ''} onChange={e => setId(e.target.value)}>
                  <option value="">{ar.offlineChoose}</option>
                  {caches.map(c => (
                    <option key={c.id} value={c.id}>
                      {c.state.grades.roster.academic.workspace.name}
                      {c.mode === 'demo' ? ` · ${ar.offlineDemo}` : ''}
                    </option>
                  ))}
                </select>
              </label>
              {current && (
                <div className="flex flex-wrap gap-1 rounded-xl bg-muted p-1" role="group" aria-label={ar.offlineWhat}>
                  {tabs.map(([key, Icon]) => (
                    <button key={key} aria-pressed={tab === key} className={tabClass(tab === key)} onClick={() => setTab(key)}>
                      <Icon className="size-4" />
                      {ar.offlineTabs[key]}
                    </button>
                  ))}
                </div>
              )}
            </div>
            {!current ? (
              <p className="panel p-6 text-sm">{ar.offlineNothingSaved}</p>
            ) : (
              <>
                {stuck && (
                  <section className="panel space-y-3 p-5">
                    <p className="text-sm">{ar.offlineReadOnly}</p>
                    <button className="btn-secondary" disabled={!online || busy} onClick={review}>
                      {ar.offlineReview}
                    </button>
                    {remote && (
                      <div className="space-y-3">
                        <h2 className="font-bold">{ar.offlineConflict}</h2>
                        <p className="text-sm text-muted-foreground">{ar.offlineConflictHint}</p>
                        <table className="w-full table-fixed border-collapse text-sm">
                          <thead className="bg-muted">
                            <tr>
                              <th className="border border-border p-2 text-right">{ar.offlineStudent}</th>
                              <th className="border border-border p-2 text-right">{ar.offlineMine}</th>
                              <th className="border border-border p-2 text-right">{ar.offlineServer}</th>
                            </tr>
                          </thead>
                          <tbody>
                            {conflicts(queue, remote).map((r, i) => (
                              <tr key={i}>
                                <td className="border border-border p-2 break-words">{r.label}</td>
                                <td className="border border-border p-2">{String(r.mine ?? '—')}</td>
                                <td className="border border-border p-2">{String(r.server ?? '—')}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                        <button className="btn-primary" onClick={discard}>
                          {ar.offlineAcceptServer}
                        </button>
                        <p className="text-xs text-muted-foreground">{ar.offlineReenter}</p>
                      </div>
                    )}
                  </section>
                )}
                {tab === 'grades' && (
                  <GradeSheet
                    key={`${current.id}:${epoch}`}
                    initial={current.state.grades}
                    demo={current.mode === 'demo'}
                    saveLocal={keep}
                    dated={current.state.dated}
                  />
                )}
                {tab === 'attendance' && (
                  <AttendanceSheet
                    key={`${current.id}:${epoch}`}
                    initial={current.state.attendance}
                    demo={current.mode === 'demo'}
                    saveLocal={keep}
                  />
                )}
                {tab === 'students' && <OfflineStudents key={`${current.id}:${epoch}`} roster={current.state.grades.roster} />}
                {tab === 'stats' && <StatsView key={`${current.id}:${epoch}`} initial={current.state} demo={current.mode === 'demo'} />}
                {tab === 'exams' && (
                  <ExamDesigner
                    key={current.id}
                    workspaceId={current.workspaceId}
                    demo={current.mode === 'demo'}
                    enabled
                    initialExams={[]}
                    defaults={examDefaults(current.state.grades.roster.academic)}
                  />
                )}
              </>
            )}
            <footer className="flex flex-wrap items-center gap-2 border-t border-border pt-4 text-xs text-muted-foreground">
              <span>{ar.offlineMoreOptions}:</span>
              <button className="btn-secondary min-h-9 text-xs" disabled={!online || busy} onClick={() => connect(true)}>
                {ar.offlineDemo}
              </button>
              <button
                className="btn-secondary min-h-9 text-xs"
                onClick={async () => {
                  if (confirm(ar.offlineClearConfirm)) {
                    await clearLocal();
                    setCaches([]);
                    setQueue([]);
                    setId('');
                  }
                }}
              >
                {ar.offlineClear}
              </button>
              {install && (
                <button
                  className="btn-secondary min-h-9 text-xs"
                  onClick={() => {
                    void (install as Event & {prompt: () => Promise<void>}).prompt();
                    setInstall(null);
                  }}
                >
                  {ar.offlineInstall}
                </button>
              )}
            </footer>
          </>
        )}
      </main>
    </div>
  );
}
createRoot(document.getElementById('app')!).render(
  <DigitsProvider value={digits}>
    <App />
  </DigitsProvider>
);
