'use client';
import {useState} from 'react';
import {
  applyDemoMembers,
  canInvite,
  canManage,
  inviteLink,
  memberRoles,
  roleNames,
  type MemberRole,
  type MembersCommand,
  type MembersResult,
  type MembersSnapshot,
} from '@/domain/members';
import {AcademicError} from '@/domain/academic';

const field = 'w-full rounded-xl border border-border bg-background px-4 py-3';
const errors: Record<string, string> = {
  FORBIDDEN: 'هذا الإجراء غير متاح لدورك.',
  INVITATION_LIMIT: 'وصلت إلى 20 دعوة معلقة. ألغِ دعوات قديمة أولًا.',
  SUBSCRIPTION_READ_ONLY: 'إنشاء الدعوات يتطلب اشتراكًا ساريًا.',
  NOT_FOUND: 'العنصر لم يعد موجودًا. حدّث الصفحة.',
};
const day = (value: string) => new Date(value).toLocaleDateString('ar-IQ', {timeZone: 'Asia/Baghdad'});

export function MembersPanel({initial, demo = false}: {initial: MembersSnapshot; demo?: boolean}) {
  const [state, setState] = useState(initial),
    [role, setRole] = useState<MemberRole>('teacher'),
    [link, setLink] = useState(''),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [notice, setNotice] = useState('');
  const manager = ['owner', 'admin'].includes(state.role);
  async function run(cmd: MembersCommand): Promise<MembersResult | null> {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      if (demo) {
        const next = applyDemoMembers(state, cmd);
        setState(next.state);
        return next.result;
      }
      const r = await fetch('/api/members', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify(cmd),
      });
      const body = await r.json();
      if (!r.ok) throw new AcademicError(body.error?.code ?? '');
      setState(body.state);
      return body.result;
    } catch (e) {
      setError(
        errors[e instanceof AcademicError ? e.code : ''] ?? 'تعذر تنفيذ الطلب. تحقق من الاتصال ثم أعد المحاولة.'
      );
      return null;
    } finally {
      setBusy(false);
    }
  }
  async function invite() {
    const result = await run({action: 'invite.create', workspaceId: state.workspace.id, role});
    if (result?.token) {
      setLink(inviteLink(window.location.origin, result.token));
      setNotice('أُنشئ رابط الدعوة. انسخه الآن وأرسله؛ لن يظهر مرة أخرى، وينتهي بعد 7 أيام.');
    }
  }
  async function copy() {
    try {
      await navigator.clipboard.writeText(link);
      setNotice('نُسخ الرابط.');
    } catch {
      setNotice('انسخ الرابط يدويًا من الحقل.');
    }
  }
  const share = `https://wa.me/?text=${encodeURIComponent(`دعوة للانضمام إلى مساحة «${state.workspace.name}» في TeacherPro:\n${link}`)}`;
  return (
    <section className="rounded-2xl border border-border bg-card p-6" aria-labelledby="members-title">
      <h2 id="members-title" className="text-lg font-bold">
        أعضاء المساحة
      </h2>
      <p className="mt-2 text-sm leading-7 text-muted-foreground">
        المالك يدعو مديرين ومدرّسين، والمدير يدعو مدرّسين. المدرّس يدخل الدرجات والحضور ولا يغيّر التنظيم أو الترحيل أو
        الاشتراك.
      </p>
      {error && (
        <p role="alert" className="mt-4 rounded-xl bg-red-50 p-4 text-sm text-red-700">
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="mt-4 rounded-xl bg-primary/8 p-4 text-sm">
          {notice}
        </p>
      )}
      <ul className="mt-5 divide-y divide-border">
        {state.members.map(m => (
          <li key={m.profileId} className="flex flex-wrap items-center justify-between gap-3 py-3">
            <div>
              <p className="font-semibold">
                {m.name}
                {m.self && ' (أنت)'}
              </p>
              <p className="text-sm text-muted-foreground">{roleNames[m.role]}</p>
            </div>
            {manager && canManage(state.role, m) && (
              <div className="flex flex-wrap gap-2">
                {state.role === 'owner' && (
                  <select
                    aria-label={`دور ${m.name}`}
                    className="rounded-xl border border-border bg-background px-3 py-2 text-sm"
                    disabled={busy}
                    value={m.role}
                    onChange={e =>
                      void run({
                        action: 'member.role',
                        workspaceId: state.workspace.id,
                        profileId: m.profileId,
                        role: e.target.value as MemberRole,
                      })
                    }
                  >
                    {memberRoles.map(r => (
                      <option key={r} value={r}>
                        {roleNames[r]}
                      </option>
                    ))}
                  </select>
                )}
                <button
                  className="btn-secondary"
                  disabled={busy}
                  onClick={() => {
                    if (confirm(`إزالة ${m.name} من المساحة؟ يفقد الوصول فورًا وتبقى البيانات التي أدخلها.`))
                      void run({action: 'member.remove', workspaceId: state.workspace.id, profileId: m.profileId});
                  }}
                >
                  إزالة
                </button>
              </div>
            )}
          </li>
        ))}
      </ul>
      {manager && (
        <div className="mt-6 space-y-4 border-t border-border pt-5">
          <h3 className="font-bold">دعوة عضو جديد</h3>
          <div className="flex flex-wrap items-end gap-3">
            <label className="field min-w-48">
              <span>الدور</span>
              <select
                className={field}
                value={role}
                disabled={busy}
                onChange={e => setRole(e.target.value as MemberRole)}
              >
                {memberRoles
                  .filter(r => canInvite(state.role, r))
                  .map(r => (
                    <option key={r} value={r}>
                      {roleNames[r]}
                    </option>
                  ))}
              </select>
            </label>
            <button className="btn-primary" disabled={busy || !canInvite(state.role, role)} onClick={invite}>
              إنشاء رابط دعوة
            </button>
          </div>
          {link && (
            <div className="space-y-3 rounded-xl bg-muted p-4">
              <label className="field">
                <span>رابط الدعوة</span>
                <input className={field} dir="ltr" readOnly value={link} onFocus={e => e.target.select()} />
              </label>
              <div className="flex flex-wrap gap-3">
                <button className="btn-secondary" onClick={copy}>
                  نسخ الرابط
                </button>
                <a className="btn-secondary" href={share} target="_blank" rel="noopener noreferrer">
                  مشاركة عبر واتساب
                </a>
              </div>
            </div>
          )}
          <h3 className="font-bold">الدعوات المعلقة</h3>
          {!state.invitations.length ? (
            <p className="text-sm text-muted-foreground">لا توجد دعوات معلقة.</p>
          ) : (
            <ul className="divide-y divide-border">
              {state.invitations.map(i => (
                <li key={i.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                  <p className="text-sm">
                    {roleNames[i.role]} · تنتهي {day(i.expiresAt)}
                  </p>
                  {canInvite(state.role, i.role) && (
                    <button
                      className="btn-secondary"
                      disabled={busy}
                      onClick={() =>
                        void run({action: 'invite.revoke', workspaceId: state.workspace.id, invitationId: i.id})
                      }
                    >
                      إلغاء الدعوة
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}
