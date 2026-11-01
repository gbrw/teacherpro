'use client';
import {useMemo, useState} from 'react';
import {Copy, MessageCircle, UserRoundSearch} from 'lucide-react';
import {ar} from '@/i18n/ar';
import type {ReportSnapshot} from '@/domain/reports';
import {absenceLimit, needsFollowUp, parentMessage, whatsappTo} from '@/domain/follow-up';

const t = ar.followUp;
// Students who need attention (many absences or a term grade below the pass mark), with a ready WhatsApp message
// for each parent.
export function FollowUpList({
  snapshot,
  yearId,
  classId,
  teacher = '',
}: {
  snapshot: ReportSnapshot;
  yearId: string;
  classId: string | null;
  teacher?: string;
}) {
  const list = useMemo(() => needsFollowUp(snapshot, yearId, classId), [snapshot, yearId, classId]);
  const [all, setAll] = useState(false);
  const [copied, setCopied] = useState('');
  const school = snapshot.grades.roster.academic.workspace.schoolName;
  const shown = all ? list : list.slice(0, 8);
  return (
    <section className="panel overflow-hidden" aria-labelledby="follow-up-title">
      <div className="border-b border-border px-4 py-3">
        <h2 id="follow-up-title" className="flex items-center gap-2 font-bold">
          <UserRoundSearch className="size-5 text-amber-600 dark:text-amber-400" />
          {t.title}
          {list.length > 0 && (
            <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-xs text-amber-800 dark:text-amber-200">
              {list.length}
            </span>
          )}
        </h2>
        <p className="mt-1 text-xs text-muted-foreground">{t.hint(absenceLimit)}</p>
      </div>
      {!list.length ? (
        <p className="p-4 text-sm text-muted-foreground">{t.none}</p>
      ) : (
        <ul className="divide-y divide-border" aria-label={t.title}>
          {shown.map(x => {
            const message = parentMessage(x, school, teacher);
            const link = whatsappTo(x.phone, message);
            const low = x.subjects.filter(s => s.low).map(s => s.subject);
            return (
              <li key={x.enrollmentId} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                <div className="min-w-0">
                  <p className="font-semibold">{x.name}</p>
                  <p className="text-xs text-muted-foreground">
                    {[x.className, x.sectionName].filter(Boolean).join(' · ')}
                  </p>
                  <div className="mt-1.5 flex flex-wrap gap-1.5 text-xs">
                    {x.reasons.includes('absences') && (
                      <span className="rounded-full bg-red-500/10 px-2 py-0.5 text-red-700 dark:text-red-300">
                        {t.absences(x.absences)}
                      </span>
                    )}
                    {low.length > 0 && (
                      <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-amber-800 dark:text-amber-200">
                        {t.lowIn(low.join('، '))}
                      </span>
                    )}
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  {link ? (
                    <a
                      href={link}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="btn-secondary min-h-10 gap-1.5 text-sm"
                      aria-label={t.whatsappTo(x.name)}
                    >
                      <MessageCircle className="size-4 text-emerald-600" />
                      {t.whatsapp}
                    </a>
                  ) : (
                    <span className="self-center text-xs text-muted-foreground">{t.noPhone}</span>
                  )}
                  <button
                    type="button"
                    className="btn-secondary min-h-10 gap-1.5 text-sm"
                    aria-label={t.copyFor(x.name)}
                    onClick={() =>
                      void navigator.clipboard
                        ?.writeText(message)
                        .then(() => setCopied(x.enrollmentId))
                        .catch(() => {})
                    }
                  >
                    <Copy className="size-4" />
                    {copied === x.enrollmentId ? t.copied : t.copy}
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {list.length > 8 && (
        <button
          type="button"
          className="w-full border-t border-border p-3 text-sm text-primary"
          onClick={() => setAll(v => !v)}
        >
          {all ? t.showLess : t.showAll(list.length)}
        </button>
      )}
    </section>
  );
}
