'use client';
import {useEffect, useRef, useState, type FormEvent} from 'react';
import {Eye, EyeOff, KeyRound} from 'lucide-react';
import {ar} from '@/i18n/ar';

const t = ar.passwordDialog;
// Changing the password inside the app: the current password, then the new one twice.
export function PasswordDialog({
  demo = false,
  onClose,
  onChanged,
}: {
  demo?: boolean;
  onClose: () => void;
  onChanged: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [again, setAgain] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  async function submit(e: FormEvent) {
    e.preventDefault();
    setError('');
    if (next.length < 12) return setError(t.errors.SHORT);
    if (next !== again) return setError(t.errors.MISMATCH);
    if (next === current) return setError(t.errors.SAME);
    setBusy(true);
    try {
      if (!demo) {
        const r = await fetch('/api/auth', {
          method: 'POST',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify({action: 'change-password', currentPassword: current, password: next}),
        });
        if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error?.code ?? '');
      }
      onChanged();
      onClose();
    } catch (err) {
      const code = err instanceof Error ? err.message : '';
      setError((t.errors as Record<string, string>)[code] ?? t.errors.default);
    } finally {
      setBusy(false);
    }
  }
  const type = show ? 'text' : 'password';
  return (
    <dialog
      ref={dialog}
      className="m-auto w-[min(92vw,28rem)] rounded-2xl border border-border bg-card p-0 text-foreground backdrop:bg-black/50"
      aria-labelledby="password-title"
      onCancel={e => {
        if (busy) e.preventDefault();
        else onClose();
      }}
    >
      <form className="space-y-4 p-6" onSubmit={submit}>
        <h2 id="password-title" className="flex items-center gap-2 text-lg font-bold">
          <KeyRound className="size-5 text-primary" />
          {t.title}
        </h2>
        <label className="field">
          <span>{t.current}</span>
          <input
            className="control"
            type={type}
            dir="ltr"
            autoComplete="current-password"
            required
            maxLength={128}
            value={current}
            onChange={e => setCurrent(e.target.value)}
          />
        </label>
        <label className="field">
          <span>{t.next}</span>
          <input
            className="control"
            type={type}
            dir="ltr"
            autoComplete="new-password"
            required
            minLength={12}
            maxLength={128}
            value={next}
            onChange={e => setNext(e.target.value)}
          />
        </label>
        <label className="field">
          <span>{t.again}</span>
          <input
            className="control"
            type={type}
            dir="ltr"
            autoComplete="new-password"
            required
            minLength={12}
            maxLength={128}
            value={again}
            onChange={e => setAgain(e.target.value)}
          />
        </label>
        <p className="text-xs text-muted-foreground">{t.hint}</p>
        <button
          type="button"
          className="flex items-center gap-1.5 text-sm text-primary"
          onClick={() => setShow(s => !s)}
        >
          {show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
          {show ? t.hide : t.show}
        </button>
        {error && (
          <p role="alert" className="rounded-xl bg-red-500/10 p-3 text-sm text-red-700 dark:text-red-300">
            {error}
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          <button className="btn-primary" disabled={busy}>
            {busy ? t.saving : t.save}
          </button>
          <button type="button" className="btn-secondary" disabled={busy} onClick={onClose}>
            {ar.cancel}
          </button>
        </div>
      </form>
    </dialog>
  );
}
