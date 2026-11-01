'use client';
import {useState} from 'react';
import {Landmark, Loader2} from 'lucide-react';
import {ar} from '@/i18n/ar';
import {
  authorities,
  authorityLines,
  authorityNames,
  defaultDirectorate,
  type Authority,
  type SchoolProfile,
} from '@/domain/school-authority';

const t = ar.schoolAuthority;
// «جهة المدرسة»: a Ministry of Education school or an Islamic school of the Sunni or Shia endowment. It sets the
// official header of every printed report, the timetable and the plan book.
export function SchoolAuthorityCard({
  workspaceId,
  initial,
  editable,
  demo = false,
}: {
  workspaceId: string;
  initial: SchoolProfile;
  editable: boolean;
  demo?: boolean;
}) {
  const [saved, setSaved] = useState(initial),
    [authority, setAuthority] = useState<Authority>(initial.authority),
    [directorate, setDirectorate] = useState(initial.directorate),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [notice, setNotice] = useState('');
  async function save() {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      let version = saved.version + 1;
      if (!demo) {
        const r = await fetch('/api/school-profile', {
          method: 'POST',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify({
            workspaceId,
            operationId: crypto.randomUUID(),
            authority,
            directorate,
            baseVersion: saved.version,
          }),
        });
        const body = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(body.error?.code ?? '');
        version = body.version;
      }
      setSaved({authority, directorate: directorate.trim(), version});
      setNotice(t.saved);
    } catch (e) {
      setError((t.errors as Record<string, string>)[e instanceof Error ? e.message : ''] ?? t.errors.default);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="rounded-2xl border border-border bg-card p-6" aria-labelledby="settings-authority">
      <h2 id="settings-authority" className="flex items-center gap-2 text-lg font-bold">
        <Landmark className="size-5 text-primary" />
        {t.title}
      </h2>
      <p className="mt-1 text-sm leading-6 text-muted-foreground">{t.hint}</p>
      <form
        className="mt-5 space-y-4"
        onSubmit={e => {
          e.preventDefault();
          void save();
        }}
      >
        <fieldset className="grid gap-2 sm:grid-cols-3">
          <legend className="mb-2 text-sm font-semibold">{t.authority}</legend>
          {authorities.map(a => (
            <label
              key={a}
              className={`flex min-h-12 cursor-pointer items-center gap-2 rounded-xl border px-3 text-sm ${authority === a ? 'border-primary bg-primary/8 font-semibold' : 'border-border'}`}
            >
              <input
                type="radio"
                name="authority"
                checked={authority === a}
                disabled={busy || !editable}
                onChange={() => setAuthority(a)}
              />
              {authorityNames[a]}
            </label>
          ))}
        </fieldset>
        <label className="field">
          <span>{t.directorate}</span>
          <input
            className="control"
            maxLength={150}
            value={directorate}
            placeholder={defaultDirectorate[authority]}
            disabled={busy || !editable}
            onChange={e => setDirectorate(e.target.value)}
          />
          <small className="text-xs text-muted-foreground">{t.directorateHint}</small>
        </label>
        <div className="rounded-xl bg-muted p-3 text-sm leading-7" aria-label={t.preview}>
          <span className="block text-xs text-muted-foreground">{t.preview}</span>
          {authorityLines({authority, directorate}).map(l => (
            <b key={l} className="block">
              {l}
            </b>
          ))}
        </div>
        {error && (
          <p role="alert" className="text-sm text-red-700 dark:text-red-300">
            {error}
          </p>
        )}
        {notice && (
          <p role="status" className="text-sm text-emerald-800 dark:text-emerald-200">
            {notice}
          </p>
        )}
        <button className="btn-primary gap-2" disabled={busy || !editable}>
          {busy && <Loader2 className="size-4 animate-spin" />}
          {t.save}
        </button>
      </form>
    </section>
  );
}
