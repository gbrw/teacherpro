'use client';
import {useState} from 'react';
import {Copy, Loader2, MessageCircle} from 'lucide-react';
import {ar} from '@/i18n/ar';
import {parentMessage, studentSummary, whatsappTo} from '@/domain/follow-up';

const t = ar.followUp;
// From a student's profile: the ready message for the parent (absences and term grades), shown first, then sent
// through WhatsApp to the student's phone number or copied.
export function ParentMessage({
  workspaceId,
  enrollmentId,
  phone,
  demo = false,
}: {
  workspaceId: string;
  enrollmentId: string;
  phone: string;
  demo?: boolean;
}) {
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  async function prepare() {
    setBusy(true);
    setError('');
    try {
      if (demo) {
        const {createDemoReports} = await import('@/demo/report-fixtures');
        const s = createDemoReports();
        const summary = studentSummary(s, enrollmentId);
        if (!summary) throw new Error();
        setMessage(parentMessage(summary, s.grades.roster.academic.workspace.schoolName, ''));
      } else {
        const r = await fetch(`/api/students/summary?workspace=${workspaceId}&enrollment=${enrollmentId}`, {
          cache: 'no-store',
        });
        if (!r.ok) throw new Error();
        setMessage((await r.json()).message);
      }
    } catch {
      setError(t.failed);
    } finally {
      setBusy(false);
    }
  }
  const link = message ? whatsappTo(phone, message) : null;
  return (
    <div className="space-y-3 rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-4">
      {!message ? (
        <button type="button" className="btn-secondary gap-2" disabled={busy} onClick={() => void prepare()}>
          {busy ? <Loader2 className="size-4 animate-spin" /> : <MessageCircle className="size-4 text-emerald-600" />}
          {busy ? t.loading : t.profileButton}
        </button>
      ) : (
        <>
          <p className="whitespace-pre-wrap rounded-lg bg-card p-3 text-sm leading-7" aria-label={t.profileButton}>
            {message}
          </p>
          <div className="flex flex-wrap gap-2">
            {link ? (
              <a href={link} target="_blank" rel="noopener noreferrer" className="btn-primary gap-2">
                <MessageCircle className="size-4" />
                {t.whatsapp}
              </a>
            ) : (
              <span className="self-center text-xs text-muted-foreground">{t.noPhone}</span>
            )}
            <button
              type="button"
              className="btn-secondary gap-2"
              onClick={() =>
                void navigator.clipboard
                  ?.writeText(message)
                  .then(() => setCopied(true))
                  .catch(() => {})
              }
            >
              <Copy className="size-4" />
              {copied ? t.copied : t.copy}
            </button>
          </div>
        </>
      )}
      {error && (
        <p role="alert" className="text-sm text-red-600">
          {error}
        </p>
      )}
    </div>
  );
}
