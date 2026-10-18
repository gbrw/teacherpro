'use client';
import {useState, useSyncExternalStore} from 'react';
import {Check, Copy, Gift, MessageCircle} from 'lucide-react';
import {referralLink, referralMessage, type Referral} from '@/domain/referral';
import {formatPrintDate} from '@/lib/print-date';
import {convertDigits, useDigits} from './digits-provider';
const subscribe = () => () => {};
// Invite a friend: the teacher's own link, shared over WhatsApp or copied, and where the free month stands.
export function ReferralCard({referral}: {referral: Referral}) {
  const origin = useSyncExternalStore(
    subscribe,
    () => location.origin,
    () => ''
  );
  const [copied, setCopied] = useState(false);
  const digits = useDigits();
  const link = referralLink(origin, referral.code);
  const status = referral.rewardedAt
    ? `حصلت على شهرك المجاني في ${convertDigits(formatPrintDate(referral.rewardedAt.slice(0, 10)), digits)}. شكرًا لدعوتك!`
    : referral.joined
      ? 'سجّل صديقك من رابطك. يُضاف شهرك المجاني فور تفعيل اشتراكه المدفوع.'
      : 'لم يسجّل أحد من رابطك بعد.';
  return (
    <section aria-labelledby="referral-title" className="rounded-2xl border border-emerald-500/30 bg-emerald-500/5 p-6">
      <div className="flex items-start gap-3">
        <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-emerald-500/15 text-emerald-700 dark:text-emerald-300">
          <Gift className="size-5" />
        </span>
        <div>
          <h2 id="referral-title" className="text-lg font-bold">
            ادعُ صديقك واحصل على شهر مجاني
          </h2>
          <p className="mt-1 text-sm leading-7 text-muted-foreground">
            شارك رابطك مع مدرّس صديق. عندما يفعّل اشتراكه المدفوع لأول مرة، يُضاف شهر مجاني إلى اشتراكك. العرض لصديق
            واحد.
          </p>
        </div>
      </div>
      {!referral.rewardedAt && (
        <>
          <div className="mt-5 flex flex-col gap-2 sm:flex-row">
            <input
              readOnly
              dir="ltr"
              aria-label="رابط الدعوة"
              value={link}
              onFocus={e => e.currentTarget.select()}
              className="min-h-11 flex-1 rounded-xl border border-border bg-card px-3 text-sm"
            />
            <button
              type="button"
              className="btn-secondary gap-2"
              onClick={() =>
                void navigator.clipboard
                  ?.writeText(link)
                  .then(() => setCopied(true))
                  .catch(() => {})
              }
            >
              {copied ? <Check className="size-4 text-emerald-600" /> : <Copy className="size-4" />}
              {copied ? 'تم نسخ الرابط' : 'نسخ الرابط'}
            </button>
            <a
              href={`https://wa.me/?text=${encodeURIComponent(referralMessage(link))}`}
              target="_blank"
              rel="noopener noreferrer"
              className="btn-primary gap-2"
            >
              <MessageCircle className="size-4" />
              إرسال عبر واتساب
            </a>
          </div>
          <p className="mt-3 text-xs text-muted-foreground">
            رمز الدعوة:{' '}
            <bdi dir="ltr" className="font-bold">
              {referral.code}
            </bdi>
          </p>
        </>
      )}
      <p className="mt-3 text-sm font-semibold text-emerald-800 dark:text-emerald-300">
        {status}
      </p>
    </section>
  );
}
