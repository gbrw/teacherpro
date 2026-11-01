'use client';
import {useEffect, useSyncExternalStore} from 'react';
import {Gift} from 'lucide-react';
import {referralCookie, validReferralCode} from '@/domain/referral';
const subscribe = () => () => {};
const inviteCode = () => {
  const code = new URLSearchParams(location.search).get('ref');
  return validReferralCode(code) ? code.toUpperCase() : '';
};
// On the register page: keeps a friend's invite code (?ref=) for 30 days so onboarding can credit the friend, even when
// the teacher signs in with Google or confirms the email first.
export function ReferralCapture() {
  const code = useSyncExternalStore(subscribe, inviteCode, () => '');
  useEffect(() => {
    if (code) document.cookie = `${referralCookie}=${code}; path=/; max-age=${60 * 60 * 24 * 30}; samesite=lax`;
  }, [code]);
  if (!code) return null;
  return (
    <p className="mb-6 flex items-center gap-2 rounded-xl bg-emerald-500/10 px-4 py-3 text-sm font-semibold text-emerald-800 dark:text-emerald-300">
      <Gift className="size-4 shrink-0" />
      دعاك صديقك إلى مسار. سجّل مجانًا وجرّب الدرجات والامتحانات 30 يومًا.
    </p>
  );
}
