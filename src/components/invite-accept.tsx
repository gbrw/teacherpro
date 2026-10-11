'use client';
import {useEffect, useState} from 'react';
import Link from 'next/link';
import {useRouter} from 'next/navigation';
import {pendingInviteKey} from '@/domain/members';

const messages: Record<string, string> = {
  INVITATION_INVALID: 'الرابط غير صالح أو منتهي أو مستخدم. اطلب رابطًا جديدًا من مالك المساحة.',
  ALREADY_MEMBER: 'أنت عضو في هذه المساحة بالفعل.',
  NAME_REQUIRED: 'اكتب اسمك الكامل (حرفان على الأقل).',
  FORBIDDEN: 'حسابك غير متاح حاليًا.',
};

export function InviteAccept({token, signedIn, needsName}: {token: string; signedIn: boolean; needsName: boolean}) {
  const router = useRouter();
  const [name, setName] = useState(''),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  // Keep the link across login or registration (email confirmation returns to the dashboard).
  useEffect(() => {
    try {
      if (signedIn) localStorage.removeItem(pendingInviteKey);
      else localStorage.setItem(pendingInviteKey, token);
    } catch {
      /* Optional convenience. */
    }
  }, [signedIn, token]);
  async function accept(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const r = await fetch('/api/members', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({action: 'invite.accept', token, ...(needsName ? {fullName: name.trim()} : {})}),
      });
      const body = await r.json();
      if (!r.ok) {
        setError(messages[body.error?.code] ?? 'تعذر قبول الدعوة. أعد المحاولة.');
        return;
      }
      router.replace('/dashboard');
      router.refresh();
    } catch {
      setError('تعذر الاتصال. أعد المحاولة.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="mx-auto max-w-lg space-y-5 p-6">
      <h1 className="text-2xl font-bold">دعوة للانضمام إلى مساحة</h1>
      {!signedIn ? (
        <>
          <p className="leading-7">
            سجّل الدخول أو أنشئ حسابًا بالبريد الذي تريد استخدامه، ثم تعود إلى هذه الدعوة تلقائيًا.
          </p>
          <div className="flex flex-wrap gap-3">
            <Link className="btn-primary" href="/login">
              تسجيل الدخول
            </Link>
            <Link className="btn-secondary" href="/register">
              إنشاء حساب
            </Link>
          </div>
        </>
      ) : (
        <form className="space-y-4" onSubmit={accept}>
          {needsName && (
            <label className="field">
              <span>اسمك الكامل</span>
              <input
                className="w-full rounded-xl border border-border bg-background px-4 py-3"
                required
                minLength={2}
                maxLength={100}
                value={name}
                onChange={e => setName(e.target.value)}
                autoComplete="name"
              />
            </label>
          )}
          {error && (
            <p role="alert" className="rounded-xl bg-red-50 p-4 text-sm text-red-700">
              {error}
            </p>
          )}
          <button className="btn-primary" disabled={busy}>
            {busy ? 'جارٍ القبول…' : 'قبول الدعوة'}
          </button>
        </form>
      )}
    </main>
  );
}
