'use client';
import {useSyncExternalStore} from 'react';
import Link from 'next/link';
import {inviteTokenPattern, pendingInviteKey} from '@/domain/members';
const subscribe = () => () => {};
const read = () => {
  try {
    const v = localStorage.getItem(pendingInviteKey);
    return v && inviteTokenPattern.test(v) ? v : '';
  } catch {
    return '';
  }
};
// Shown to a newly registered user who opened an invitation before signing up, instead of creating a separate workspace.
export function PendingInviteBanner() {
  const token = useSyncExternalStore(subscribe, read, () => '');
  if (!token) return null;
  return (
    <p className="mb-6 rounded-xl border border-primary/30 bg-primary/8 p-4 text-sm leading-7">
      لديك دعوة للانضمام إلى مساحة قائمة.{' '}
      <Link className="font-bold underline" href={`/invite/${token}`}>
        قبول الدعوة
      </Link>{' '}
      بدل إنشاء مساحة جديدة.
    </p>
  );
}
