'use client';
import {useEffect, useRef, useState, type FormEvent} from 'react';
import {Trash2} from 'lucide-react';
import {ar} from '@/i18n/ar';

const t = ar.accountDelete;
// Deleting the account and its data from the platform: the teacher reads what goes, re-enters the password (when the
// account has one; Google or Apple accounts do not) and retypes the phrase. Nothing is deleted in the demo.
export function AccountDeleteDialog({
  demo = false,
  hasPassword,
  onClose,
}: {
  demo?: boolean;
  hasPassword: boolean;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [password, setPassword] = useState('');
  const [phrase, setPhrase] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  const ready = phrase.trim() === t.phrase && (!hasPassword || password.length > 0);
  async function submit(e: FormEvent) {
    e.preventDefault();
    setError('');
    if (!ready) return setError(t.errors.PHRASE);
    if (demo) return setError(t.demo);
    setBusy(true);
    try {
      const r = await fetch('/api/auth', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          action: 'delete-account',
          confirm: phrase.trim(),
          currentPassword: password || undefined,
        }),
      });
      const body = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(body.error?.code ?? '');
      window.location.assign(body.redirect ?? '/');
    } catch (err) {
      const code = err instanceof Error ? err.message : '';
      setError((t.errors as Record<string, string>)[code] ?? t.errors.default);
      setBusy(false);
    }
  }
  return (
    <dialog
      ref={dialog}
      className="m-auto w-[min(92vw,30rem)] rounded-2xl border border-red-500/40 bg-card p-0 text-foreground backdrop:bg-black/50"
      aria-labelledby="account-delete-title"
      onCancel={e => {
        if (busy) e.preventDefault();
        else onClose();
      }}
    >
      <form className="space-y-4 p-6" onSubmit={submit}>
        <h2
          id="account-delete-title"
          className="flex items-center gap-2 text-lg font-bold text-red-700 dark:text-red-300"
        >
          <Trash2 className="size-5" />
          {t.title}
        </h2>
        <ul className="list-disc space-y-1 ps-5 text-sm leading-7 text-muted-foreground">
          {t.what.map(line => (
            <li key={line}>{line}</li>
          ))}
        </ul>
        <p className="rounded-xl bg-amber-500/10 p-3 text-sm leading-7">
          {t.backup}{' '}
          <a className="font-bold text-primary underline" href={demo ? '/demo/subscription' : '/subscription'}>
            {t.backupLink}
          </a>
        </p>
        {hasPassword && (
          <label className="field">
            <span>{t.password}</span>
            <input
              className="control"
              type="password"
              dir="ltr"
              autoComplete="current-password"
              maxLength={128}
              value={password}
              onChange={e => setPassword(e.target.value)}
            />
          </label>
        )}
        <label className="field">
          <span>{t.type(t.phrase)}</span>
          <input
            className="control"
            autoComplete="off"
            maxLength={40}
            value={phrase}
            onChange={e => setPhrase(e.target.value)}
          />
        </label>
        {error && (
          <p role="alert" className="rounded-xl bg-red-500/10 p-3 text-sm text-red-700 dark:text-red-300">
            {error}
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          <button className="btn-primary bg-red-600 hover:bg-red-700" disabled={busy || !ready}>
            {busy ? t.deleting : t.confirm}
          </button>
          <button type="button" className="btn-secondary" disabled={busy} onClick={onClose}>
            {ar.cancel}
          </button>
        </div>
      </form>
    </dialog>
  );
}
