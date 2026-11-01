'use client';
import {useState} from 'react';
import {WorkspaceExportPanel} from './workspace-export-panel';
import {featureKeys, featureNames, statusNames, type BillingSnapshot, type BillingCommand} from '@/domain/billing';
import {subscriptionRequestMessage, whatsappLink} from '@/domain/subscription-request';
import {planCode, sectionLimit, toPricedTiers} from '@/domain/plan-tiers';
import {PricingTable} from './pricing-table';
import {useDigits} from './digits-provider';
import {formatNumber} from '@/lib/digits';
import {ReferralCard} from './referral-card';
import type {Referral} from '@/domain/referral';
export function BillingManager({
  initial,
  contact,
  referral,
  demo = false,
}: {
  initial: BillingSnapshot;
  referral?: Referral | null;
  contact: {name: string; email: string};
  demo?: boolean;
}) {
  const digits = useDigits();
  const number = (v: number) => formatNumber(v, digits);
  const [state, setState] = useState(initial),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [notice, setNotice] = useState(''),
    [clock] = useState(() => Date.now());
  const e = state.subscription.entitlements,
    allowed = ['owner', 'admin'].includes(state.workspace.role),
    effective = ['active', 'trialing'].includes(e.status) && Date.parse(e.endsAt) > clock,
    free = e.plan?.free === true,
    trialing = effective && e.status === 'trialing',
    daysLeft = Math.max(0, Math.ceil((Date.parse(e.endsAt) - clock) / 864e5));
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
        'يبقى الاشتراك فعالًا حتى نهاية الفترة الحالية، ثم ينتقل حسابك إلى الباقة المجانية وتبقى البيانات محفوظة. هل تريد الإلغاء؟'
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
          الحساب الجديد يحصل مرة واحدة على تجربة مجانية لمدة 30 يومًا للدرجات والامتحانات (دون الذكاء الاصطناعي). بعدها
          ينتقل تلقائيًا إلى الباقة المجانية الدائمة: الطلاب والصفوف والحضور وتقاريره تبقى تعمل، ولا تُحذف أي بيانات.
          الباقات المدفوعة شهرية أو سنوية.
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
            <h2 className="text-lg font-bold">{free ? 'الباقة المجانية' : state.subscription.planName}</h2>
            {free ? (
              <p className="mt-2 text-sm">
                دائمة ولا تنتهي. رقِّ إلى باقة مدفوعة متى احتجت الدرجات أو الامتحانات أو الذكاء الاصطناعي.
              </p>
            ) : (
              <>
                <p className="mt-2 text-sm">
                  الحالة:{' '}
                  {statusNames[effective ? e.status : ['active', 'trialing'].includes(e.status) ? 'expired' : e.status]}
                </p>
                <p className="mt-2 text-sm text-muted-foreground">
                  نهاية الفترة:{' '}
                  <time>{new Date(e.endsAt).toLocaleDateString('ar-IQ', {timeZone: 'Asia/Baghdad'})}</time>
                </p>
              </>
            )}
            {trialing && (
              <p
                role={daysLeft <= 7 ? 'alert' : undefined}
                className={`mt-3 rounded-xl p-3 text-sm ${daysLeft <= 7 ? 'bg-amber-500/15 text-amber-900 dark:text-amber-200' : 'bg-primary/8'}`}
              >
                بقي من التجربة {number(daysLeft)} {daysLeft === 1 ? 'يوم' : 'يومًا'}.
                {daysLeft <= 7 && ' بعدها ينتقل حسابك إلى المجانية؛ اشترك الآن لتستمر الدرجات والامتحانات.'}
              </p>
            )}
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
            انتهت الفترة. ينتقل حسابك إلى الباقة المجانية عند فتح أي صفحة، وتبقى كل البيانات محفوظة.
          </p>
        )}
        {free && (
          <p className="mt-4 text-sm leading-7 text-muted-foreground">
            الدرجات والامتحانات السابقة محفوظة ويمكنك عرضها وطباعتها؛ التعديل عليها يحتاج باقة الدرجات أو الامتحانات.
          </p>
        )}
        <div className="mt-5 max-w-xs rounded-xl bg-muted p-4">
          <p className="text-sm">الشعب النشطة</p>
          <p className="mt-2 font-bold">
            {number(e.plan?.activeSections ?? 0)} / {number(e.plan?.sectionLimit ?? sectionLimit)}
          </p>
          <p className="mt-2 text-xs text-muted-foreground">الشعب المؤرشفة لا تُحسب</p>
        </div>
        <div className="mt-5 grid gap-3 sm:grid-cols-2">
          {featureKeys.map(k => (
            <p key={k} className="text-sm">
              {effective && e.features[k] ? '✓' : '—'} {featureNames[k]}
            </p>
          ))}
        </div>
        {allowed && effective && !free && !e.canceledAt && (
          <button className="btn-secondary mt-5" disabled={busy} onClick={cancel}>
            إلغاء الاشتراك
          </button>
        )}
        {!allowed && <p className="mt-5 text-sm">إدارة الاشتراك متاحة لصاحب الحساب.</p>}
      </section>
      {referral && <ReferralCard referral={referral} />}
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
        <PricingTable
          tiers={toPricedTiers(state.plans)}
          current={state.subscription.planName}
          cta={(t, months) => {
            const p = state.plans.find(x => x.code === planCode(t.key, months));
            return allowed && p ? (
              <a
                className={t.highlight ? 'btn-primary' : 'btn-secondary'}
                href={request(p)}
                target="_blank"
                rel="noopener noreferrer"
              >
                طلب الاشتراك عبر واتساب
              </a>
            ) : (
              <p className="text-center text-xs text-muted-foreground">طلب الاشتراك متاح لصاحب الحساب.</p>
            );
          }}
        />
      </section>
    </div>
  );
}
