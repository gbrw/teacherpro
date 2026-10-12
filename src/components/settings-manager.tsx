'use client';
import {useEffect, useSyncExternalStore, useRef, useState, type FormEvent} from 'react';
import {
  applyAppearance,
  darkPalettes,
  lightPalettes,
  paletteSwatch,
  storedPalette,
  type Palette as PaletteName,
} from '@/lib/palette';
import {Palette, School, UserRound} from 'lucide-react';
import {ar} from '@/i18n/ar';
import {useRouter} from 'next/navigation';
import {useDigits} from './digits-provider';
import {saveDigits, type Digits} from '@/lib/digits';
import {z} from 'zod';
import {applyDemoSettings, type SettingsCommand, type SettingsSnapshot} from '@/domain/settings';
import {PasswordDialog} from './password-dialog';
import {WorkspaceShell} from './workspace-shell';
import {ThemeToggle} from './theme-toggle';
import {deletionRequestMessage, whatsappLink} from '@/domain/subscription-request';
const inputClass = 'control';
const demoPreferences = z
  .object({
    fullName: z.string().trim().min(2).max(100),
    name: z.string().trim().min(2).max(100),
    schoolName: z.string().trim().min(2).max(100),
    principalName: z.string().trim().max(100).optional(),
    exemptionEnabled: z.boolean().optional(),
    passingScore: z.number().min(0).max(100),
    secondRoundMaxSubjects: z.int().min(0).max(20).optional(),
  })
  .strict();
const subscribe = () => () => {};
export function SettingsManager(props: {initial: SettingsSnapshot; email?: string; pendingEmail?: string; demo?: boolean}) {
  const hydrated = useSyncExternalStore(
    subscribe,
    () => true,
    () => false
  );
  if (props.demo && !hydrated)
    return (
      <WorkspaceShell demo name={props.initial.workspace.name} school={props.initial.workspace.schoolName}>
        <h1 className="text-2xl font-bold">الإعدادات</h1>
        <p role="status" className="mt-4">
          جارٍ تحميل إعدادات التجربة…
        </p>
      </WorkspaceShell>
    );
  let initial = props.initial;
  if (props.demo) {
    try {
      const saved = demoPreferences.safeParse(JSON.parse(localStorage.getItem('teacherpro-demo-settings') ?? 'null'));
      if (saved.success) {
        const p = saved.data;
        initial = {
          ...initial,
          profile: {...initial.profile, fullName: p.fullName},
          workspace: {
            ...initial.workspace,
            name: p.name,
            schoolName: p.schoolName,
            principalName: p.principalName ?? initial.workspace.principalName,
            exemptionEnabled: p.exemptionEnabled ?? initial.workspace.exemptionEnabled,
            passingScore: p.passingScore,
            secondRoundMaxSubjects: p.secondRoundMaxSubjects ?? initial.workspace.secondRoundMaxSubjects,
          },
        };
      }
    } catch {
      /* Browser storage is optional. */
    }
  }
  return <SettingsContent {...props} initial={initial} />;
}
function SettingsContent({
  initial,
  email,
  pendingEmail = '',
  demo = false,
}: {
  initial: SettingsSnapshot;
  email?: string;
  pendingEmail?: string;
  demo?: boolean;
}) {
  const [state, setState] = useState(initial),
    [fullName, setFullName] = useState(initial.profile.fullName),
    [school, setSchool] = useState(initial.workspace.schoolName),
    [principal, setPrincipal] = useState(initial.workspace.principalName ?? ''),
    [exemption, setExemption] = useState(initial.workspace.exemptionEnabled ?? false),
    [score, setScore] = useState(String(initial.workspace.passingScore)),
    [emailOpen, setEmailOpen] = useState(false),
    [newEmail, setNewEmail] = useState(''),
    [waitingEmail, setWaitingEmail] = useState(pendingEmail),
    [passwordOpen, setPasswordOpen] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [notice, setNotice] = useState('');
  const pending = useRef<SettingsCommand | null>(null);
  function replace(s: SettingsSnapshot) {
    setState(s);
    setFullName(s.profile.fullName);
    setSchool(s.workspace.schoolName);
    setPrincipal(s.workspace.principalName ?? '');
    setExemption(s.workspace.exemptionEnabled ?? false);
    setScore(String(s.workspace.passingScore));
  }
  async function save(action: 'profile.update' | 'workspace.update') {
    setBusy(true);
    setError('');
    setNotice('');
    const base = {
      workspaceId: state.workspace.id,
      workspaceVersion: state.workspace.version,
      operationId: crypto.randomUUID(),
    };
    let cmd: SettingsCommand =
      action === 'profile.update'
        ? {...base, action, profileVersion: state.profile.version, fullName: fullName.trim()}
        : {
            ...base,
            action,
            name: school.trim(),
            schoolName: school.trim(),
            passingScore: Number(score),
            secondRoundMaxSubjects: 0,
            // Older servers do not know this field yet (it appears in the snapshot once they do).
            ...(state.workspace.principalName !== undefined ? {principalName: principal.trim()} : {}),
            ...(state.workspace.exemptionEnabled !== undefined ? {exemptionEnabled: exemption} : {}),
          };
    if (
      pending.current &&
      JSON.stringify({...pending.current, operationId: ''}) === JSON.stringify({...cmd, operationId: ''})
    )
      cmd = pending.current;
    pending.current = cmd;
    try {
      let next: SettingsSnapshot;
      let persisted = true;
      if (demo) {
        next = applyDemoSettings(state, cmd);
        try {
          localStorage.setItem(
            'teacherpro-demo-settings',
            JSON.stringify({
              fullName: next.profile.fullName,
              name: next.workspace.name,
              schoolName: next.workspace.schoolName,
              principalName: next.workspace.principalName,
              exemptionEnabled: next.workspace.exemptionEnabled,
              passingScore: next.workspace.passingScore,
              secondRoundMaxSubjects: next.workspace.secondRoundMaxSubjects,
            })
          );
        } catch {
          persisted = false;
        }
      } else {
        const response = await fetch('/api/settings', {
          method: 'POST',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify(cmd),
        });
        if (!response.ok) throw new Error((await response.json()).error?.code);
        next = (await response.json()).state;
      }
      replace(next);
      pending.current = null;
      setNotice(
        demo
          ? persisted
            ? 'تم حفظ إعدادات التجربة في هذا المتصفح.'
            : 'تم حفظ الإعدادات لهذه الصفحة؛ تخزين المتصفح غير متاح.'
          : 'تم حفظ الإعدادات.'
      );
    } catch (e) {
      const code = e instanceof Error ? e.message : '';
      setError(
        ['VERSION_CONFLICT', 'OPERATION_CONFLICT'].includes(code)
          ? 'تغيّرت الإعدادات. حدّث الصفحة من الخادم وراجع القيم قبل الحفظ.'
          : code === 'SUBSCRIPTION_READ_ONLY'
            ? ar.settingsPage.readOnly
            : code === 'FORBIDDEN'
              ? ar.settingsPage.readOnly
              : 'تعذر الحفظ. تحقق من القيم والاتصال ثم أعد المحاولة.'
      );
    } finally {
      setBusy(false);
    }
  }
  async function changeEmail(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    setNotice('');
    try {
      if (demo) {
        setNotice(ar.settingsPage.emailSentDemo);
      } else {
        const response = await fetch('/api/auth', {
          method: 'POST',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify({action: 'change-email', email: newEmail.trim()}),
        });
        if (!response.ok) throw new Error((await response.json()).error?.code);
        setNotice(ar.settingsPage.emailSent(newEmail.trim(), currentEmail));
        setWaitingEmail(newEmail.trim());
      }
      setNewEmail('');
      setEmailOpen(false);
    } catch (err) {
      const code = err instanceof Error ? err.message : '';
      setError(
        code === 'NO_CHANGE'
          ? ar.settingsPage.emailSame
          : code === 'RATE_LIMITED'
            ? ar.settingsPage.emailRateLimited
            : ar.settingsPage.emailFailed
      );
    } finally {
      setBusy(false);
    }
  }
  const currentEmail = demo ? 'teacher@example.com' : (email ?? '');
  return (
    <WorkspaceShell
      name={state.workspace.schoolName}
      school={state.workspace.schoolName}
      workspaceId={state.workspace.id}
      demo={demo}
    >
      <div className="mx-auto max-w-3xl space-y-6">
        <div>
          <h1 className="text-2xl font-bold">{ar.settingsPage.title}</h1>
          <p className="mt-2 text-sm text-muted-foreground">{ar.settingsPage.description}</p>
        </div>
        {demo && (
          <p className="rounded-2xl border border-border bg-card p-4 text-sm leading-7">{ar.settingsPage.demo}</p>
        )}
        {error && (
          <p role="alert" className="rounded-xl bg-red-500/10 p-4 text-sm text-red-700 dark:text-red-300">
            {error}
          </p>
        )}
        {notice && (
          <p role="status" className="rounded-xl bg-emerald-500/10 p-4 text-sm text-emerald-800 dark:text-emerald-200">
            {notice}
          </p>
        )}
        <section className="rounded-2xl border border-border bg-card p-6" aria-labelledby="settings-account">
          <h2 id="settings-account" className="flex items-center gap-2 text-lg font-bold">
            <UserRound className="size-5 text-primary" />
            {ar.settingsPage.account}
          </h2>
          <form
            className="mt-5 flex flex-wrap items-end gap-3"
            onSubmit={e => {
              e.preventDefault();
              void save('profile.update');
            }}
          >
            <label className="field min-w-0 flex-1">
              <span>{ar.settingsPage.teacherName}</span>
              <input
                className={inputClass}
                autoComplete="name"
                required
                minLength={2}
                maxLength={100}
                value={fullName}
                disabled={busy}
                onChange={e => setFullName(e.target.value)}
              />
            </label>
            <button className="btn-primary" disabled={busy || fullName.trim() === state.profile.fullName}>
              {ar.settingsPage.saveName}
            </button>
          </form>
          <div className="mt-5 border-t border-border pt-5">
            <p className="text-sm text-muted-foreground">{ar.settingsPage.email}</p>
            <div className="mt-1 flex flex-wrap items-center justify-between gap-3">
              <bdi dir="ltr" className="font-bold break-all">
                {currentEmail || '—'}
              </bdi>
              {!emailOpen && (
                <button type="button" className="btn-secondary" disabled={busy} onClick={() => setEmailOpen(true)}>
                  {ar.settingsPage.changeEmail}
                </button>
              )}
            </div>
            {waitingEmail && !emailOpen && (
              <p className="mt-3 rounded-xl bg-amber-500/10 p-3 text-sm leading-7 text-amber-800 dark:text-amber-200">
                {ar.settingsPage.emailWaiting(waitingEmail, currentEmail)}
              </p>
            )}
            {emailOpen && (
              <form className="mt-4 space-y-3 rounded-xl bg-muted p-4" onSubmit={changeEmail}>
                <label className="field">
                  <span>{ar.settingsPage.newEmail}</span>
                  <input
                    className={inputClass}
                    type="email"
                    dir="ltr"
                    autoComplete="email"
                    required
                    maxLength={254}
                    value={newEmail}
                    disabled={busy}
                    onChange={e => setNewEmail(e.target.value)}
                  />
                </label>
                <p className="text-xs leading-6 text-muted-foreground">{ar.settingsPage.emailHint}</p>
                <div className="flex flex-wrap gap-2">
                  <button className="btn-primary" disabled={busy}>
                    {ar.settingsPage.sendConfirmation}
                  </button>
                  <button
                    type="button"
                    className="btn-secondary"
                    disabled={busy}
                    onClick={() => {
                      setEmailOpen(false);
                      setNewEmail('');
                    }}
                  >
                    {ar.cancel}
                  </button>
                </div>
              </form>
            )}
          </div>
          <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-border pt-5">
            <p className="text-sm text-muted-foreground">{ar.settingsPage.password}</p>
            <button type="button" className="btn-secondary" disabled={busy} onClick={() => setPasswordOpen(true)}>
              {ar.settingsPage.changePassword}
            </button>
          </div>
          {passwordOpen && (
            <PasswordDialog
              demo={demo}
              onClose={() => setPasswordOpen(false)}
              onChanged={() => {
                setError('');
                setNotice(ar.passwordDialog.changed);
              }}
            />
          )}
        </section>
        <section className="rounded-2xl border border-border bg-card p-6" aria-labelledby="settings-school">
          <h2 id="settings-school" className="flex items-center gap-2 text-lg font-bold">
            <School className="size-5 text-primary" />
            {ar.settingsPage.school}
          </h2>
          <form
            className="mt-5 space-y-4"
            onSubmit={e => {
              e.preventDefault();
              void save('workspace.update');
            }}
          >
            <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_12rem]">
              <label className="field">
                <span>{ar.settingsPage.schoolName}</span>
                <input
                  className={inputClass}
                  required
                  minLength={2}
                  maxLength={100}
                  value={school}
                  disabled={busy || !state.workspace.editable}
                  onChange={e => setSchool(e.target.value)}
                />
              </label>
              <label className="field">
                <span>{ar.settingsPage.passingScore}</span>
                <input
                  className={inputClass}
                  type="number"
                  inputMode="decimal"
                  required
                  min={0}
                  max={100}
                  step="0.01"
                  value={score}
                  disabled={busy || !state.workspace.editable}
                  onChange={e => setScore(e.target.value)}
                />
              </label>
            </div>
            <p className="text-xs leading-6 text-muted-foreground">{ar.settingsPage.passingHint}</p>
            {state.workspace.principalName !== undefined && (
              <label className="field">
                <span>{ar.settingsPage.principalName}</span>
                <input
                  className={inputClass}
                  maxLength={100}
                  autoComplete="off"
                  value={principal}
                  disabled={busy || !state.workspace.editable}
                  onChange={e => setPrincipal(e.target.value)}
                />
                <small className="text-xs text-muted-foreground">{ar.settingsPage.principalHint}</small>
              </label>
            )}
            {state.workspace.exemptionEnabled !== undefined && (
              <label className="flex items-start gap-3 rounded-xl border border-border p-4">
                <input
                  type="checkbox"
                  className="mt-1 size-5"
                  checked={exemption}
                  disabled={busy || !state.workspace.editable}
                  onChange={e => setExemption(e.target.checked)}
                />
                <span>
                  <b className="block text-sm">{ar.settingsPage.exemption}</b>
                  <span className="mt-1 block text-xs leading-6 text-muted-foreground">
                    {ar.settingsPage.exemptionHint}
                  </span>
                </span>
              </label>
            )}
            {!state.workspace.editable && (
              <p className="rounded-xl bg-amber-500/10 p-3 text-sm">{ar.settingsPage.readOnly}</p>
            )}
            <button className="btn-primary" disabled={busy || !state.workspace.editable}>
              {ar.settingsPage.saveSchool}
            </button>
          </form>
        </section>
        <section className="rounded-2xl border border-border bg-card p-6" aria-labelledby="settings-display">
          <h2 id="settings-display" className="flex items-center gap-2 text-lg font-bold">
            <Palette className="size-5 text-primary" />
            {ar.settingsPage.display}
          </h2>
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
            <span className="text-sm">{ar.settingsPage.theme}</span>
            <ThemeToggle />
          </div>
          <ThemePicker />
          <DigitsSetting />
        </section>
        {state.workspace.role === 'owner' && (
          <details className="rounded-2xl border border-red-500/30 bg-card p-6">
            <summary className="cursor-pointer text-sm font-bold text-red-700 dark:text-red-300">
              {ar.settingsPage.deleteTitle}
            </summary>
            <p className="mt-3 text-sm leading-7 text-muted-foreground">{ar.settingsPage.deleteHint}</p>
            <a
              className="btn-secondary mt-4 inline-flex"
              href={whatsappLink(
                deletionRequestMessage({
                  teacherName: state.profile.fullName,
                  email: currentEmail,
                  schoolName: state.workspace.schoolName,
                  workspaceName: state.workspace.name,
                  workspaceId: state.workspace.id,
                })
              )}
              target="_blank"
              rel="noopener noreferrer"
            >
              {ar.settingsPage.deleteRequest}
            </a>
          </details>
        )}
      </div>
    </WorkspaceShell>
  );
}
// Number system for the whole platform on this browser: Hindi digits (١٢٣) or Latin digits (123).
function DigitsSetting() {
  const current = useDigits();
  const router = useRouter();
  const choose = (value: Digits) => {
    saveDigits(value);
    router.refresh();
  };
  return (
    <fieldset className="mt-6">
      <legend className="text-sm font-semibold">{ar.digitsTitle}</legend>
      <p className="mt-1 text-xs text-muted-foreground">{ar.digitsHint}</p>
      <div className="mt-3 flex flex-wrap gap-2" role="radiogroup" aria-label={ar.digitsTitle}>
        {(
          [
            ['arab', ar.digitsArab],
            ['latn', ar.digitsLatn],
          ] as const
        ).map(([value, label]) => (
          <button
            key={value}
            type="button"
            role="radio"
            data-digits="keep"
            aria-checked={current === value}
            onClick={() => choose(value)}
            className={`min-h-11 rounded-xl border px-4 text-sm font-semibold ${current === value ? 'border-primary bg-primary/10 text-primary' : 'border-border bg-card hover:bg-muted'}`}
          >
            {label}
          </button>
        ))}
      </div>
    </fieldset>
  );
}
// Five colour themes for each mode; picking one also switches to its mode.
function ThemePicker() {
  const [current, setCurrent] = useState<{dark: boolean; palette: PaletteName} | null>(null);
  useEffect(() => {
    const read = () => {
      const dark = document.documentElement.classList.contains('dark');
      setCurrent({dark, palette: storedPalette(dark)});
    };
    read();
    // The header toggle switches modes too; follow it.
    const observer = new MutationObserver(read);
    observer.observe(document.documentElement, {attributes: true, attributeFilter: ['class', 'data-palette']});
    return () => observer.disconnect();
  }, []);
  return (
    <div className="mt-6 space-y-4">
      {(
        [
          [false, lightPalettes, ar.settingsPage.lightThemes],
          [true, darkPalettes, ar.settingsPage.darkThemes],
        ] as const
      ).map(([dark, list, label]) => (
        <fieldset key={label}>
          <legend className="text-sm font-semibold">{label}</legend>
          <div className="mt-2 flex flex-wrap gap-3" role="radiogroup" aria-label={label}>
            {list.map(p => {
              const [accent, base] = paletteSwatch[p];
              const selected = current?.dark === dark && current.palette === p;
              return (
                <button
                  key={p}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  aria-label={ar.settingsPage.palettes[p]}
                  title={ar.settingsPage.palettes[p]}
                  onClick={() => applyAppearance(dark, p)}
                  className={`flex flex-col items-center gap-1 rounded-xl p-1.5 text-xs ${selected ? 'ring-2 ring-primary' : 'hover:bg-muted'}`}
                >
                  <span
                    className="block size-10 rounded-full border border-border shadow-inner"
                    style={{background: `linear-gradient(135deg, ${accent} 0 50%, ${base} 50% 100%)`}}
                  />
                  {ar.settingsPage.palettes[p]}
                </button>
              );
            })}
          </div>
        </fieldset>
      ))}
    </div>
  );
}
