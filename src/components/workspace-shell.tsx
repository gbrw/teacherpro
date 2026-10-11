'use client';
import Link from 'next/link';
import {useEffect, useRef, useState} from 'react';
import {usePathname, useSearchParams} from 'next/navigation';
import {
  LayoutDashboard,
  Users,
  School,
  Table2,
  CalendarCheck,
  FileText,
  CreditCard,
  Settings,
  Menu,
  X,
  LogOut,
  Loader2,
} from 'lucide-react';
import {Brand} from './brand';
import {ThemeToggle} from './theme-toggle';
import {ar} from '@/i18n/ar';
import {adminAr} from '@/i18n/admin-ar';
const nav = [
  {label: ar.home, icon: LayoutDashboard, tab: ''},
  {label: ar.years, icon: CalendarCheck, tab: 'years'},
  {label: ar.subjects, icon: Table2, tab: 'subjects'},
  {label: ar.classes, icon: School, tab: 'classes'},
  {label: ar.students, icon: Users, tab: 'students'},
  {label: ar.grades, icon: Table2, tab: 'grades'},
  {label: ar.attendance, icon: CalendarCheck, tab: 'attendance'},
  {label: ar.promotion, icon: School, tab: 'promotion'},
  {label: ar.reports, icon: FileText, tab: 'reports'},
  {label: ar.subscription, icon: CreditCard, tab: 'subscription'},
  {label: ar.settings, icon: Settings, tab: 'settings'},
];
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
  const params = useSearchParams();
  const currentTab = pathname.endsWith('/settings')
    ? 'settings'
    : pathname.endsWith('/subscription')
      ? 'subscription'
      : pathname.endsWith('/reports')
        ? 'reports'
        : pathname.endsWith('/promotion')
          ? 'promotion'
          : pathname.endsWith('/attendance')
            ? 'attendance'
            : pathname.endsWith('/grades')
              ? 'grades'
              : pathname.endsWith('/students')
                ? 'students'
                : pathname.endsWith('/academic')
                  ? (params.get('tab') ?? 'years')
                  : '';
  const selected = nav.find(n => n.tab === currentTab);
  const academicHref = (tab: string) =>
    `${demo ? '/demo/academic' : '/academic'}?tab=${tab}${workspaceId ? '&workspace=' + workspaceId : ''}`;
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
  return (
    <div className="workspace-shell min-h-screen lg:pe-0 lg:ps-72">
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
        className={`fixed inset-y-0 start-0 z-40 flex w-72 flex-col overflow-y-auto border-e border-border bg-card p-6 transition-transform ${open ? 'translate-x-0' : 'invisible translate-x-full lg:visible lg:translate-x-0'}`}
      >
        <div className="flex items-center justify-between">
          <Brand />
          <button className="icon-button lg:hidden!" aria-label={ar.close} onClick={() => setOpen(false)}>
            <X className="size-4" />
          </button>
        </div>
        <div className="mb-6 mt-9 rounded-xl bg-muted p-4">
          <p className="text-sm font-bold">{name}</p>
          <p className="mt-1 text-xs text-muted-foreground">{school}</p>
        </div>
        <nav className="space-y-1.5" aria-label={ar.menu}>
          {nav.map(item =>
            item.tab !== undefined ? (
              <Link
                key={item.label}
                href={
                  item.tab === 'settings'
                    ? (demo ? '/demo/settings' : '/settings') + (workspaceId ? '?workspace=' + workspaceId : '')
                    : item.tab === 'subscription'
                      ? (demo ? '/demo/subscription' : '/subscription') +
                        (workspaceId ? '?workspace=' + workspaceId : '')
                      : item.tab === 'reports'
                        ? (demo ? '/demo/reports' : '/reports') + (workspaceId ? '?workspace=' + workspaceId : '')
                        : item.tab === 'promotion'
                          ? (demo ? '/demo/promotion' : '/promotion') + (workspaceId ? '?workspace=' + workspaceId : '')
                          : item.tab === 'attendance'
                            ? (demo ? '/demo/attendance' : '/attendance') +
                              (workspaceId ? '?workspace=' + workspaceId : '')
                            : item.tab === 'grades'
                              ? (demo ? '/demo/grades' : '/grades') + (workspaceId ? '?workspace=' + workspaceId : '')
                              : item.tab === 'students'
                                ? (demo ? '/demo/students' : '/students') +
                                  (workspaceId ? '?workspace=' + workspaceId : '')
                                : item.tab
                                  ? academicHref(item.tab)
                                  : demo
                                    ? '/demo'
                                    : '/dashboard' + (workspaceId ? '?workspace=' + workspaceId : '')
                }
                onClick={() => setOpen(false)}
                className={`flex min-h-12 items-center gap-3 rounded-xl px-4 text-sm font-semibold ${item.tab === currentTab ? 'bg-primary/8 text-primary' : 'text-muted-foreground hover:bg-muted'}`}
                aria-current={item.tab === currentTab ? 'page' : undefined}
              >
                <item.icon className="size-5" />
                {item.label}
              </Link>
            ) : (
              <div
                key={item.label}
                className="flex min-h-12 items-center gap-3 rounded-xl px-4 text-sm text-muted-foreground"
              >
                <item.icon className="size-5" />
                {item.label}
                <span className="ms-auto rounded-md bg-muted px-1.5 py-1 text-[9px]">{ar.soon}</span>
              </div>
            )
          )}
          {demo && (
            <Link
              href="/demo/admin"
              className="flex min-h-12 items-center gap-3 rounded-xl px-4 text-sm text-muted-foreground hover:bg-muted"
            >
              {adminAr.title}
            </Link>
          )}
          <a
            href="/offline-shell.html"
            onClick={() => setOpen(false)}
            className="flex min-h-12 items-center gap-3 rounded-xl px-4 text-sm text-muted-foreground hover:bg-muted"
          >
            <CalendarCheck className="size-5" />
            {ar.offlineTitle}
          </a>
        </nav>
        <div className="mt-auto pt-8">
          <p className="mb-4 text-xs leading-6 text-muted-foreground">{ar.phase}</p>
          {error && (
            <p role="alert" className="mb-3 text-xs text-red-600">
              {error}
            </p>
          )}
          <button
            disabled={busy}
            onClick={logout}
            className="flex min-h-11 w-full items-center gap-3 rounded-xl px-4 text-sm text-muted-foreground hover:bg-muted"
          >
            {busy ? <Loader2 className="size-4 animate-spin" /> : <LogOut className="size-4" />}
            {demo ? ar.exitDemo : ar.logout}
          </button>
        </div>
      </aside>
      <header
        inert={open}
        className="flex h-22 items-center justify-between border-b border-border bg-card px-5 sm:px-9"
      >
        <div className="flex items-center gap-3">
          <button
            className="icon-button lg:hidden!"
            ref={trigger}
            aria-label={ar.menu}
            aria-expanded={open}
            aria-controls="workspace-navigation"
            onClick={() => setOpen(true)}
          >
            <Menu className="size-5" />
          </button>
          <div>
            <p className="text-sm font-bold">{selected?.label ?? ar.home}</p>
            <p className="mt-1 text-xs text-muted-foreground">{school}</p>
          </div>
        </div>
        <ThemeToggle />
      </header>
      <main id="main-content" tabIndex={-1} inert={open} className="mx-auto max-w-7xl p-5 sm:p-9">
        {children}
      </main>
    </div>
  );
}
