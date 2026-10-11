'use client';
import {useSyncExternalStore, useRef, useState} from 'react';
import Link from 'next/link';
import {ar} from '@/i18n/ar';
import {useRouter} from 'next/navigation';
import {useDigits} from './digits-provider';
import {saveDigits, type Digits} from '@/lib/digits';
import {z} from 'zod';
import {applyDemoSettings, type SettingsCommand, type SettingsSnapshot} from '@/domain/settings';
import {WorkspaceShell} from './workspace-shell';
import {ThemeToggle} from './theme-toggle';
import {MembersPanel} from './members-panel';
import type {MembersSnapshot} from '@/domain/members';
import {deletionRequestMessage, whatsappLink} from '@/domain/subscription-request';
const inputClass = 'control';
const demoPreferences = z
  .object({
    fullName: z.string().trim().min(2).max(100),
    name: z.string().trim().min(2).max(100),
    schoolName: z.string().trim().min(2).max(100),
    passingScore: z.number().min(0).max(100),
    secondRoundMaxSubjects: z.int().min(0).max(20).optional(),
  })
  .strict();
const subscribe = () => () => {};
export function SettingsManager(props: {
  initial: SettingsSnapshot;
  members?: MembersSnapshot;
  email?: string;
  demo?: boolean;
}) {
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
  members,
  email,
  demo = false,
}: {
  initial: SettingsSnapshot;
  members?: MembersSnapshot;
  email?: string;
  demo?: boolean;
}) {
  const [state, setState] = useState(initial),
    [fullName, setFullName] = useState(initial.profile.fullName),
    [name, setName] = useState(initial.workspace.name),
    [school, setSchool] = useState(initial.workspace.schoolName),
    [score, setScore] = useState(String(initial.workspace.passingScore)),
    [rounds, setRounds] = useState(String(initial.workspace.secondRoundMaxSubjects)),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [notice, setNotice] = useState('');
  const pending = useRef<SettingsCommand | null>(null);
  function replace(s: SettingsSnapshot) {
    setState(s);
    setFullName(s.profile.fullName);
    setName(s.workspace.name);
    setSchool(s.workspace.schoolName);
    setScore(String(s.workspace.passingScore));
    setRounds(String(s.workspace.secondRoundMaxSubjects));
  }
  async function refresh() {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const response = await fetch('/api/settings?workspace=' + state.workspace.id, {cache: 'no-store'});
      if (!response.ok) throw new Error();
      replace((await response.json()).state);
      pending.current = null;
      setNotice('تم تحديث الإعدادات من الخادم.');
    } catch {
      setError('تعذر تحديث الإعدادات. تحقق من الاتصال.');
    } finally {
      setBusy(false);
    }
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
            name: name.trim(),
            schoolName: school.trim(),
            passingScore: Number(score),
            secondRoundMaxSubjects: Number(rounds),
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
            ? 'تعديل إعدادات المساحة يتطلب اشتراكًا ساريًا.'
            : code === 'FORBIDDEN'
              ? 'تعديل إعدادات المساحة متاح للمالك والمدير.'
              : 'تعذر الحفظ. تحقق من القيم والاتصال ثم أعد المحاولة.'
      );
    } finally {
      setBusy(false);
    }
  }
  const href = (path: string) => `${demo ? '/demo' : ''}/${path}?workspace=${state.workspace.id}`;
  return (
    <WorkspaceShell
      name={state.workspace.name}
      school={state.workspace.schoolName}
      workspaceId={state.workspace.id}
      demo={demo}
    >
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold">الإعدادات</h1>
            <p className="mt-2 text-sm text-muted-foreground">إدارة بياناتك وإعدادات المدرسة وتفضيلات العرض.</p>
          </div>
          {!demo && (
            <button className="btn-secondary" disabled={busy} onClick={refresh}>
              تحديث الإعدادات
            </button>
          )}
        </div>
        {demo && (
          <p className="rounded-2xl border border-border bg-card p-4 text-sm leading-7">
            إعدادات تجريبية محفوظة في هذا المتصفح. صفحات الدراسة الأخرى تستخدم بياناتها الوهمية المستقلة.
          </p>
        )}
        {error && (
          <p role="alert" className="rounded-xl bg-red-50 p-4 text-sm text-red-700">
            {error}
          </p>
        )}
        {notice && (
          <p role="status" className="rounded-xl bg-primary/8 p-4 text-sm">
            {notice}
          </p>
        )}
        <section className="rounded-2xl border border-border bg-card p-6">
          <h2 className="text-lg font-bold">الحساب الشخصي</h2>
          <form
            className="mt-5 space-y-4"
            onSubmit={e => {
              e.preventDefault();
              void save('profile.update');
            }}
          >
            <label className="field">
              <span>اسم المدرّس</span>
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
            <p className="text-sm text-muted-foreground">
              البريد الإلكتروني: {demo ? 'teacher@example.com' : (email ?? 'غير متاح')}
            </p>
            <button className="btn-primary" disabled={busy}>
              حفظ الاسم
            </button>
            {!demo && (
              <Link className="btn-secondary ms-3" href="/forgot-password">
                تغيير كلمة المرور
              </Link>
            )}
          </form>
        </section>
        <section className="rounded-2xl border border-border bg-card p-6">
          <h2 className="text-lg font-bold">المدرسة والمساحة</h2>
          <p className="mt-2 text-sm leading-7 text-muted-foreground">
            المالك والمدير يمكنهما تعديل هذه البيانات عند سريان الاشتراك.
          </p>
          <form
            className="mt-5 space-y-4"
            onSubmit={e => {
              e.preventDefault();
              void save('workspace.update');
            }}
          >
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="field">
                <span>اسم المساحة</span>
                <input
                  className={inputClass}
                  required
                  minLength={2}
                  maxLength={100}
                  value={name}
                  disabled={busy || !state.workspace.editable}
                  onChange={e => setName(e.target.value)}
                />
              </label>
              <label className="field">
                <span>اسم المدرسة</span>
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
                <span>درجة النجاح الافتراضية</span>
                <input
                  className={inputClass}
                  type="number"
                  required
                  min={0}
                  max={100}
                  step="0.01"
                  value={score}
                  disabled={busy || !state.workspace.editable}
                  onChange={e => setScore(e.target.value)}
                />
              </label>
              <label className="field">
                <span>أقصى عدد مواد للدور الثاني</span>
                <input
                  className={inputClass}
                  type="number"
                  required
                  min={0}
                  max={20}
                  step="1"
                  value={rounds}
                  disabled={busy || !state.workspace.editable}
                  onChange={e => setRounds(e.target.value)}
                />
              </label>
              <div className="text-sm leading-7">
                <p>المنطقة الزمنية: بغداد</p>
                <p>اللغة: العربية</p>
              </div>
            </div>
            <p className="text-sm leading-7 text-muted-foreground">
              درجة النجاح الافتراضية تُستخدم عند إنشاء دفتر درجات جديد؛ سياسات الدفاتر السابقة ونتائجها محفوظة. الطالب
              الراسب في عدد مواد لا يتجاوز حد الدور الثاني يكون مكملًا، ومن يتجاوزه أو يرسب في الدور الثاني يكون راسبًا؛
              صفر يعني عدم وجود دور ثانٍ. هذا الحد يغيّر النتيجة العامة فورًا.
            </p>
            <button className="btn-primary" disabled={busy || !state.workspace.editable}>
              حفظ إعدادات المساحة
            </button>
          </form>
        </section>
        {members && <MembersPanel initial={members} demo={demo} />}
        <section className="rounded-2xl border border-border bg-card p-6">
          <h2 className="text-lg font-bold">المظهر</h2>
          <div className="mt-4 flex items-center gap-4">
            <span className="text-sm">التبديل بين الوضع الفاتح والداكن</span>
            <ThemeToggle />
          </div>
          <DigitsSetting />
        </section>
        {state.workspace.role === 'owner' && (
          <section className="rounded-2xl border border-red-500/30 bg-card p-6">
            <h2 className="text-lg font-bold">حذف المساحة وبياناتها</h2>
            <p className="mt-2 text-sm leading-7 text-muted-foreground">
              الحذف نهائي: تُمحى أسماء الطلاب وبياناتهم الشخصية وملاحظاتهم، وتُغلق المساحة لكل الأعضاء. صدّر نسخة من
              بياناتك من صفحة الاشتراك قبل الطلب. يصل الطلب عبر واتساب، ويُنفَّذ بعد التحقق من هويتك.
            </p>
            <a
              className="btn-secondary mt-4 inline-flex"
              href={whatsappLink(
                deletionRequestMessage({
                  teacherName: state.profile.fullName,
                  email: demo ? 'teacher@example.com' : (email ?? ''),
                  schoolName: state.workspace.schoolName,
                  workspaceName: state.workspace.name,
                  workspaceId: state.workspace.id,
                })
              )}
              target="_blank"
              rel="noopener noreferrer"
            >
              طلب حذف المساحة عبر واتساب
            </a>
          </section>
        )}
        <section className="rounded-2xl border border-border bg-card p-6">
          <h2 className="text-lg font-bold">إدارة الدراسة والخدمات</h2>
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            {[
              ['academic?tab=years', 'السنوات الدراسية'],
              ['academic?tab=subjects', 'المواد الدراسية'],
              ['academic?tab=classes', 'الصفوف والشعب'],
              ['subscription', 'الاشتراك والباقات'],
            ].map(([path, label]) => (
              <Link
                key={path}
                className="btn-secondary"
                href={
                  path.includes('?') ? `${demo ? '/demo' : ''}/${path}&workspace=${state.workspace.id}` : href(path)
                }
              >
                {label}
              </Link>
            ))}
            <Link className="btn-secondary" href="/offline-shell.html">
              إدارة العمل دون إنترنت
            </Link>
          </div>
        </section>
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
