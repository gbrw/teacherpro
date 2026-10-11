'use client';
import {useState} from 'react';
import {WorkspaceExportPanel} from './workspace-export-panel';
import {periodLabels} from '@/domain/subscription-policy';
import {
  featureKeys,
  featureNames,
  limitKeys,
  limitNames,
  statusNames,
  type BillingSnapshot,
  type BillingCommand,
} from '@/domain/billing';
import {subscriptionRequestMessage, whatsappLink} from '@/domain/subscription-request';
const number = (v: number) => v.toLocaleString('ar-IQ');
export function BillingManager({
  initial,
  contact,
  demo = false,
}: {
  initial: BillingSnapshot;
  contact: {name: string; email: string};
  demo?: boolean;
}) {
  const [state, setState] = useState(initial),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [notice, setNotice] = useState(''),
    [clock] = useState(() => Date.now());
  const e = state.subscription.entitlements,
    allowed = ['owner', 'admin'].includes(state.workspace.role),
    effective = ['active', 'trialing'].includes(e.status) && Date.parse(e.endsAt) > clock;
  async function refresh() {
    setBusy(true);
    try {
      const r = await fetch(`/api/billing?workspace=${state.workspace.id}`, {cache: 'no-store'});
      if (!r.ok) throw new Error();
      setState((await r.json()).state);
      setError('');
    } catch {
      setError('تعذر تحديث الاشتراك. تحقق من الاتصال ثم أعد المحاولة.');
    } finally {
      setBusy(false);
    }
  }
  // Payment happens outside the platform; only cancellation remains a server operation here.
  async function act(command: BillingCommand) {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      if (demo)
        setState(s => ({
          ...s,
          workspace: {...s.workspace, version: s.workspace.version + 1},
          subscription: {
            ...s.subscription,
            version: s.subscription.version + 1,
            entitlements: {...s.subscription.entitlements, canceledAt: new Date().toISOString()},
          },
        }));
      else {
        const r = await fetch('/api/billing', {
          method: 'POST',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify(command),
        });
        if (!r.ok) {
          const code = (await r.json()).error?.code;
          throw new Error(code);
        }
        setState((await r.json()).state);
      }
      setNotice('أُلغي التجديد. يبقى الاشتراك فعالًا حتى نهاية الفترة الحالية.');
    } catch (ex) {
      if (!demo) {
        try {
          const latest = await fetch('/api/billing?workspace=' + state.workspace.id, {cache: 'no-store'});
          if (latest.ok) setState((await latest.json()).state);
        } catch {}
      }
      const code = ex instanceof Error ? ex.message : '';
      setError(
        ['VERSION_CONFLICT', 'OPERATION_CONFLICT'].includes(code)
          ? 'تغيّرت البيانات. حدّث الاشتراك وراجع الحالة قبل المتابعة.'
          : 'تعذر إتمام الطلب. حدّث الصفحة ثم أعد المحاولة.'
      );
    } finally {
      setBusy(false);
    }
  }
  const request = (p: BillingSnapshot['plans'][number]) =>
    whatsappLink(
      subscriptionRequestMessage({
        plan: {name: p.name, priceIqd: p.priceIqd!, periodMonths: p.periodMonths!},
        teacherName: contact.name,
        email: contact.email,
        schoolName: state.workspace.schoolName,
        workspaceName: state.workspace.name,
        workspaceId: state.workspace.id,
        currentPlan: state.subscription.planName,
        status: effective ? e.status : ['active', 'trialing'].includes(e.status) ? 'expired' : e.status,
        endsAt: e.endsAt,
      })
    );
  async function cancel() {
    if (
      !confirm(
        'يبقى الاشتراك فعالًا حتى نهاية الفترة الحالية ثم يتوقف ولا يُجدَّد، وتبقى البيانات محفوظة للقراءة. هل تريد الإلغاء؟'
      )
    )
      return;
    const reason = prompt('سبب الإلغاء (خمسة أحرف على الأقل)');
    if (!reason) return;
    if (reason.trim().length < 5) {
      setError('اذكر سببًا من خمسة أحرف على الأقل.');
      return;
    }
    await act({
      action: 'subscription.cancel',
      workspaceId: state.workspace.id,
      workspaceVersion: state.workspace.version,
      subscriptionVersion: state.subscription.version,
      operationId: crypto.randomUUID(),
      reason: reason.trim(),
    });
  }
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">الاشتراك والباقات</h1>
        <p className="mt-2 text-sm leading-7 text-muted-foreground">
          اشتراكك الأول تجربة مجانية لمدة 3 أشهر تقويمية. بعدها اختر باقة شهرية، أو 3 أشهر، أو 6 أشهر، أو سنوية.
        </p>
      </div>
      <div className="rounded-2xl border border-border bg-card p-5 text-sm leading-7" role="note">
        الاشتراك عبر واتساب: اختر الباقة فتُفتح محادثة على رقم 07730694474 فيها بياناتك والباقة المطلوبة. أرسل الرسالة
        وأكمل الدفع، ثم يُفعَّل اشتراكك يدويًا وتظهر المدة الجديدة هنا بعد تحديث الصفحة.
        {demo && ' (تجربة محلية: الرسالة تحتوي بيانات وهمية.)'}
      </div>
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
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold">{state.subscription.planName}</h2>
            <p className="mt-2 text-sm">
              الحالة:{' '}
              {statusNames[effective ? e.status : ['active', 'trialing'].includes(e.status) ? 'expired' : e.status]}
            </p>
            <p className="mt-2 text-sm text-muted-foreground">
              نهاية الفترة: <time>{new Date(e.endsAt).toLocaleDateString('ar-IQ', {timeZone: 'Asia/Baghdad'})}</time>
            </p>
            {e.canceledAt && effective && (
              <p className="mt-2 text-sm">أُلغي التجديد؛ يبقى الاشتراك فعالًا حتى نهاية الفترة.</p>
            )}
          </div>
          {!demo && (
            <button className="btn-secondary" disabled={busy} onClick={refresh}>
              تحديث الاشتراك
            </button>
          )}
        </div>
        {!effective && (
          <p className="mt-4 text-sm leading-7">
            البيانات محفوظة ومتاحة للقراءة. تعديل البيانات والميزات المدفوعة متوقف حتى تجديد الاشتراك الفعلي.
          </p>
        )}
        <div className="mt-5 grid gap-3 sm:grid-cols-3">
          {limitKeys.map(k => (
            <div key={k} className="rounded-xl bg-muted p-4">
              <p className="text-sm">{limitNames[k]}</p>
              <p className="mt-2 font-bold">
                {number(state.usage[k])} / {e.limits[k] === null ? 'غير مهيأ' : number(e.limits[k]!)}
              </p>
              <p className="mt-2 text-xs text-muted-foreground">تحتسب البيانات المؤرشفة ضمن الاستخدام</p>
            </div>
          ))}
        </div>
        <div className="mt-5 grid gap-3 sm:grid-cols-2">
          {featureKeys.map(k => (
            <p key={k} className="text-sm">
              {effective && e.features[k] ? '✓' : '—'} {featureNames[k]}
            </p>
          ))}
        </div>
        {allowed && effective && !e.canceledAt && (
          <button className="btn-secondary mt-5" disabled={busy} onClick={cancel}>
            إلغاء الاشتراك
          </button>
        )}
        {!allowed && <p className="mt-5 text-sm">إدارة الاشتراك متاحة لمالك المساحة ومديرها.</p>}
      </section>
      <WorkspaceExportPanel
        workspaceId={state.workspace.id}
        workspaceVersion={state.workspace.version}
        enabled={state.workspace.role === 'owner' && effective && e.features.backup_export}
        demo={demo}
      />
      <section>
        <h2 className="mb-4 text-lg font-bold">الباقات المتاحة</h2>
        {!state.plans.length && (
          <p className="rounded-2xl border border-border bg-card p-5 text-sm">
            لم تُنشر باقات بعد. تُحدد الأسعار والحدود في إعدادات الباقات.
          </p>
        )}
        <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-4">
          {state.plans.map(p => (
            <article key={p.id} className="rounded-2xl border border-border bg-card p-6">
              <h3 className="font-bold">{p.name}</h3>
              <p className="my-4 text-xl font-bold">
                {p.priceIqd === null ? 'السعر لم يُحدد بعد' : `${number(p.priceIqd)} د.ع`}{' '}
                <span className="mt-2 block text-sm font-normal">{periodLabels[p.periodMonths!]}</span>
              </p>
              <div className="space-y-2 text-sm">
                {limitKeys.map(k => (
                  <p key={k}>
                    {limitNames[k]}:{' '}
                    {p.limits[k] === null || p.limits[k] === undefined ? 'غير مهيأ' : number(p.limits[k]!)}
                  </p>
                ))}
                {featureKeys.map(k => (
                  <p key={k}>
                    {p.features[k] ? '✓' : '—'} {featureNames[k]}
                  </p>
                ))}
              </div>
              {allowed && p.priceIqd !== null && p.periodMonths !== null ? (
                <a className="btn-primary mt-5" href={request(p)} target="_blank" rel="noopener noreferrer">
                  طلب الاشتراك عبر واتساب
                </a>
              ) : (
                <p className="mt-5 text-xs text-muted-foreground">
                  {allowed ? 'السعر لم يُحدد بعد.' : 'طلب الاشتراك متاح لمالك المساحة ومديرها.'}
                </p>
              )}
            </article>
          ))}
        </div>
      </section>
    </div>
  );
}
