'use client';
import Link from 'next/link';
import {useEffect, useRef, useState} from 'react';
import {usePathname, useRouter} from 'next/navigation';
import {
  LayoutDashboard,
  Users,
  School,
  ClipboardList,
  CalendarCheck,
  CalendarDays,
  BookOpen,
  FileText,
  BarChart3,
  FilePenLine,
  ListChecks,
  FolderOpen,
  CreditCard,
  Settings,
  ArrowUpFromLine,
  ShieldCheck,
  MoreHorizontal,
  X,
  LogOut,
  Loader2,
  LifeBuoy,
  Bug,
} from 'lucide-react';
import {feedbackAr} from '@/i18n/feedback-ar';
import {Brand} from './brand';
import {SupportButton, TelegramIcon, supportTelegram} from './support-button';
import {ThemeToggle} from './theme-toggle';
import {InstallGuide} from './install-guide';
import {AskLauncher} from './ask-launcher';
import {ar} from '@/i18n/ar';
import {adminAr} from '@/i18n/admin-ar';

type Tab =
  | 'home'
  | 'students'
  | 'grades'
  | 'attendance'
  | 'timetable'
  | 'planBook'
  | 'reports'
  | 'stats'
  | 'exams'
  | 'quizzes'
  | 'files'
  | 'academic'
  | 'promotion'
  | 'subscription'
  | 'settings'
  | 'help';
type Item = {tab: Tab; label: string; icon: typeof LayoutDashboard; short?: string};
// Daily tasks first; setup and account items are grouped below so the menu reads in the order a teacher works.
const groups: {title: string; items: Item[]}[] = [
  {
    title: ar.navDaily,
    items: [
      {tab: 'home', label: ar.home, icon: LayoutDashboard},
      {tab: 'attendance', label: ar.attendance, icon: CalendarCheck},
      {tab: 'grades', label: ar.grades, icon: ClipboardList},
      {tab: 'timetable', label: ar.timetable.nav, icon: CalendarDays},
      {tab: 'planBook', label: ar.planBook.nav, icon: BookOpen},
    ],
  },
  {
    title: ar.navManage,
    items: [
      {tab: 'students', label: ar.students, icon: Users},
      {tab: 'academic', label: ar.classesAndSubjects, icon: School},
      {tab: 'promotion', label: ar.promotion, icon: ArrowUpFromLine},
      {tab: 'reports', label: ar.reports, icon: FileText},
    ],
  },
  {
    title: ar.navAssess,
    items: [
      {tab: 'exams', label: ar.exams, icon: FilePenLine},
      {tab: 'quizzes', label: ar.quizzes.nav, icon: ListChecks},
      {tab: 'stats', label: ar.statsPage.title, icon: BarChart3},
    ],
  },
  {
    title: ar.navAccount,
    items: [
      {tab: 'files', label: ar.myFiles, icon: FolderOpen},
      {tab: 'subscription', label: ar.subscription, icon: CreditCard},
      {tab: 'settings', label: ar.settings, icon: Settings},
      {tab: 'help', label: feedbackAr.nav, icon: LifeBuoy},
    ],
  },
];
const allItems = groups.flatMap(g => g.items);
// Phone bottom bar: the four most frequent destinations plus "more" for the full menu.
const bottomTabs: Tab[] = ['home', 'students', 'grades', 'attendance'];
const paths: Record<Tab, string> = {
  home: '/dashboard',
  students: '/students',
  grades: '/grades',
  attendance: '/attendance',
  timetable: '/timetable',
  planBook: '/plan-book',
  reports: '/reports',
  stats: '/stats',
  exams: '/exams',
  quizzes: '/quizzes',
  files: '/files',
  academic: '/academic',
  promotion: '/promotion',
  subscription: '/subscription',
  settings: '/settings',
  help: '/help',
};
function tabFor(pathname: string): Tab {
  const last = pathname.replace(/\/$/, '').split('/').at(-1) ?? '';
  return (Object.entries(paths).find(([, path]) => path === `/${last}`)?.[0] as Tab | undefined) ?? 'home';
}
export function WorkspaceShell({
  children,
  name,
  school,
  demo = false,
  workspaceId,
}: {
  children: React.ReactNode;
  name: string;
  school: string;
  demo?: boolean;
  workspaceId?: string;
}) {
  const pathname = usePathname();
  const currentTab = tabFor(pathname);
  const selected = allItems.find(n => n.tab === currentTab);
  const href = (tab: Tab) => {
    const base = demo ? `/demo${paths[tab]}` : paths[tab];
    const query = new URLSearchParams();
    if (tab === 'academic') query.set('tab', 'classes');
    if (workspaceId) query.set('workspace', workspaceId);
    const q = query.toString();
    return q ? `${base}?${q}` : base;
  };
  // Keep an up-to-date copy on this device for working without internet; silent and throttled.
  useEffect(() => {
    void import('@/offline/auto-save').then(m => m.backgroundOfflineSave(demo ? 'demo' : 'live'));
  }, [demo]);
  // Stay signed in while the app is open: refresh the session every ten minutes and whenever the teacher comes back to
  // the tab or the connection returns, so it never lapses between visits.
  useEffect(() => {
    if (demo) return;
    const keep = () => {
      if (navigator.onLine && document.visibilityState === 'visible')
        void fetch('/api/auth/session', {cache: 'no-store'}).catch(() => {});
    };
    const timer = window.setInterval(keep, 10 * 60 * 1000);
    document.addEventListener('visibilitychange', keep);
    window.addEventListener('online', keep);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', keep);
      window.removeEventListener('online', keep);
    };
  }, [demo]);
  // Without internet the screens keep working; waiting changes are sent automatically when the connection returns.
  const router = useRouter();
  const [online, setOnline] = useState(true),
    [waiting, setWaiting] = useState(0),
    [sentNotice, setSentNotice] = useState(false);
  useEffect(() => {
    if (demo) return;
    let alive = true;
    const check = async () => {
      const live = await import('@/offline/live-sync');
      if (navigator.onLine) {
        const sent = await live.flushPending().catch(() => 0);
        if (sent && alive) {
          setSentNotice(true);
          router.refresh();
        }
      }
      if (alive) {
        setOnline(navigator.onLine);
        setWaiting(workspaceId ? await live.pendingFor(workspaceId).catch(() => 0) : 0);
      }
    };
    const update = () => void check();
    update();
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    const timer = setInterval(update, 15000);
    return () => {
      alive = false;
      window.removeEventListener('online', update);
      window.removeEventListener('offline', update);
      clearInterval(timer);
    };
  }, [demo, workspaceId, router]);
  // Unread replies and notices from «المساعدة وتطوير مسار», shown on its menu item.
  const [helpBadge, setHelpBadge] = useState(0);
  useEffect(() => {
    if (demo) return;
    let alive = true;
    const load = () =>
      void fetch('/api/feedback?view=counts', {cache: 'no-store'})
        .then(r => (r.ok ? r.json() : null))
        .then(c => alive && c && setHelpBadge((c.notifications ?? 0) + (c.tickets ?? 0)))
        .catch(() => {});
    load();
    document.addEventListener('visibilitychange', load);
    return () => {
      alive = false;
      document.removeEventListener('visibilitychange', load);
    };
  }, [demo, pathname]);
  // The report link carries the page the teacher is on (path only), so the report starts with it.
  const reportHref = () => {
    const q = new URLSearchParams({tab: 'report', from: pathname.replace(/^\/demo(?=\/)/, '').slice(0, 300)});
    if (workspaceId) q.set('workspace', workspaceId);
    return `${demo ? '/demo' : ''}/help?${q}`;
  };
  const drawer = useRef<HTMLElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    if (!open) return;
    const panel = drawer.current;
    if (!panel) return;
    const previous = document.activeElement as HTMLElement | null;
    const items = () =>
      Array.from(panel.querySelectorAll<HTMLElement>('a[href],button:not([disabled])')).filter(
        e => e.getClientRects().length
      );
    items()[0]?.focus();
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setOpen(false);
      }
      if (e.key === 'Tab') {
        const list = items();
        const first = list[0],
          last = list.at(-1);
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last?.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first?.focus();
        }
      }
    };
    const media = matchMedia('(min-width:1024px)');
    const resize = () => {
      if (media.matches) setOpen(false);
    };
    document.addEventListener('keydown', key);
    media.addEventListener('change', resize);
    return () => {
      document.removeEventListener('keydown', key);
      media.removeEventListener('change', resize);
      previous?.focus();
    };
  }, [open]);
  async function logout() {
    let clearCache = async () => {};
    try {
      const {clearLocal, localStore} = await import('@/offline/store');
      clearCache = clearLocal;
      if ((await localStore.queue.count()) && !window.confirm(ar.offlineClearConfirm)) return;
    } catch {
      /* Unavailable IndexedDB must not block account sign-out. */
    }
    if (demo) {
      try {
        await clearCache();
      } catch {}
      window.location.replace('/login');
      return;
    }
    setBusy(true);
    try {
      const response = await fetch('/api/auth', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({action: 'logout'}),
      });
      if (!response.ok) {
        setError(ar.authError);
        return;
      }
      try {
        await clearCache();
      } catch {
        /* The successful response also requests browser storage cleanup. */
      }
      window.location.replace('/login');
    } catch {
      setError(ar.servicesUnavailable);
    } finally {
      setBusy(false);
    }
  }
  const link = (item: Item, compact = false) => {
    const active = item.tab === currentTab;
    return (
      <Link
        key={item.tab}
        href={href(item.tab)}
        onClick={() => setOpen(false)}
        aria-current={active ? 'page' : undefined}
        className={
          compact
            ? `flex min-h-14 flex-1 flex-col items-center justify-center gap-1 text-[11px] font-semibold ${active ? 'text-primary' : 'text-muted-foreground'}`
            : `flex min-h-11 items-center gap-3 rounded-xl px-3 text-sm font-semibold ${active ? 'bg-[var(--sidebar-active)] text-white' : 'text-white/75 hover:bg-white/10 hover:text-white'}`
        }
      >
        <span className="relative">
          <item.icon className="size-5 shrink-0" />
          {item.tab === 'help' && helpBadge > 0 && compact && (
            <span className="absolute -end-1.5 -top-1 size-2.5 rounded-full bg-red-500" aria-hidden />
          )}
        </span>
        <span className="min-w-0 flex-1">{item.label}</span>
        {item.tab === 'help' && helpBadge > 0 && !compact && (
          <span
            className="rounded-full bg-red-500 px-1.5 text-xs text-white"
            aria-label={`${helpBadge} ${feedbackAr.newBadge}`}
          >
            {helpBadge}
          </span>
        )}
      </Link>
    );
  };
  return (
    <div className="workspace-shell min-h-screen lg:ps-64">
      <a href="#main-content" className="skip-link">
        انتقل إلى المحتوى
      </a>
      {open && (
        <button
          className="fixed inset-0 z-30 bg-black/40 lg:hidden"
          aria-label={ar.close}
          onClick={() => setOpen(false)}
        />
      )}
      <aside
        ref={drawer}
        id="workspace-navigation"
        role={open ? 'dialog' : undefined}
        aria-modal={open ? true : undefined}
        aria-label={ar.menu}
        className={`fixed inset-y-0 start-0 z-40 flex w-64 flex-col overflow-y-auto bg-sidebar px-4 py-5 text-white transition-transform ${open ? 'translate-x-0' : 'invisible translate-x-full lg:visible lg:translate-x-0'}`}
      >
        <div className="flex items-center justify-between px-2">
          <Brand light />
          <button
            className="icon-button border-white/20! bg-transparent! text-white lg:hidden!"
            aria-label={ar.close}
            onClick={() => setOpen(false)}
          >
            <X className="size-4" />
          </button>
        </div>
        <div className="mx-2 mb-4 mt-6 rounded-xl bg-white/5 p-3">
          <p className="truncate text-sm font-bold">{name}</p>
          <p className="mt-0.5 truncate text-xs text-white/60">{school}</p>
        </div>
        <nav aria-label={ar.menu} className="space-y-5">
          {groups.map(group => (
            <div key={group.title}>
              <p className="mb-1.5 px-3 text-[11px] font-semibold text-white/55">{group.title}</p>
              <div className="space-y-0.5">{group.items.map(item => link(item))}</div>
            </div>
          ))}
          <div className="space-y-0.5 border-t border-white/10 pt-4">
            {demo && (
              <Link
                href="/demo/admin"
                className="flex min-h-11 items-center gap-3 rounded-xl px-3 text-sm text-white/70 hover:bg-white/10 hover:text-white"
              >
                <ShieldCheck className="size-5" />
                {adminAr.title}
              </Link>
            )}
          </div>
        </nav>
        <div className="mt-auto pt-6">
          {error && (
            <p role="alert" className="mb-3 px-3 text-xs text-red-300">
              {error}
            </p>
          )}
          <a
            href={supportTelegram}
            target="_blank"
            rel="noopener noreferrer"
            className="flex min-h-11 w-full items-center gap-3 rounded-xl px-3 text-sm font-semibold text-white hover:bg-white/10"
          >
            <TelegramIcon className="size-4 text-[#5ec2f0]" />
            {ar.support.label}
          </a>
          <button
            disabled={busy}
            onClick={logout}
            className="flex min-h-11 w-full items-center gap-3 rounded-xl px-3 text-sm text-white/70 hover:bg-white/10 hover:text-white"
          >
            {busy ? <Loader2 className="size-4 animate-spin" /> : <LogOut className="size-4" />}
            {demo ? ar.exitDemo : ar.logout}
          </button>
        </div>
      </aside>
      <header
        inert={open}
        className="sticky top-0 z-20 flex h-16 items-center justify-between border-b border-border bg-card/95 px-4 backdrop-blur sm:px-8"
      >
        <div className="min-w-0">
          <p className="truncate text-base font-bold">{selected?.label ?? ar.home}</p>
          <p className="truncate text-xs text-muted-foreground">{school}</p>
        </div>
        <div className="flex items-center gap-2">
          {/* Phones: support sits in the top bar, where it never covers the page. */}
          <a
            href={supportTelegram}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={ar.support.label}
            title={ar.support.label}
            className="grid size-11 place-items-center rounded-xl bg-[#229ED9] text-white lg:hidden"
          >
            <TelegramIcon />
          </a>
          <Link
            href={reportHref()}
            aria-label={feedbackAr.reportShort}
            title={feedbackAr.reportShort}
            className="icon-button text-muted-foreground hover:text-foreground"
          >
            <Bug className="size-4" />
          </Link>
          <InstallGuide />
          <ThemeToggle />
        </div>
      </header>
      <main id="main-content" tabIndex={-1} inert={open} className="mx-auto max-w-6xl px-4 py-5 sm:px-8 sm:py-8">
        {(!online || waiting > 0 || sentNotice) && (
          <p
            role="status"
            className={`mb-5 rounded-xl p-3 text-sm ${!online ? 'bg-warning/15 text-warning' : waiting ? 'bg-sky-500/10 text-sky-900 dark:text-sky-200' : 'bg-success/10 text-success'}`}
          >
            {!online ? ar.offlineBanner : waiting ? ar.offlineWaiting(waiting) : ar.offlineSent}
          </p>
        )}
        {children}
      </main>
      <nav
        inert={open}
        aria-label={ar.quickNav}
        className="fixed inset-x-0 bottom-0 z-20 flex border-t border-border bg-card pb-[env(safe-area-inset-bottom)] lg:hidden"
      >
        {bottomTabs.map(tab => link(allItems.find(i => i.tab === tab)!, true))}
        <button
          ref={trigger}
          aria-label={ar.menu}
          aria-expanded={open}
          aria-controls="workspace-navigation"
          onClick={() => setOpen(true)}
          className={`flex min-h-14 flex-1 flex-col items-center justify-center gap-1 text-[11px] font-semibold ${bottomTabs.includes(currentTab) ? 'text-muted-foreground' : 'text-primary'}`}
        >
          <MoreHorizontal className="size-5" />
          {ar.more}
        </button>
      </nav>
      <SupportButton desktopOnly />
      {(demo || workspaceId) && <AskLauncher workspaceId={workspaceId} demo={demo} />}
    </div>
  );
}
