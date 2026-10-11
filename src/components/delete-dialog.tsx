'use client';
import {useEffect, useRef, useState} from 'react';
import {AlertTriangle, Trash2} from 'lucide-react';
import {countNames, type DeleteCounts, type DeleteKind} from '@/domain/delete';
import {formatNumber} from '@/lib/digits';
import {useDigits} from './digits-provider';
import {ar} from '@/i18n/ar';

const kindNames: Record<DeleteKind, string> = {
  student: 'الطالب',
  section: 'الشعبة',
  class: 'الصف',
  subject: 'المادة',
  year: 'السنة الدراسية',
};
const errors: Record<string, string> = {
  CONFIRM_NAME: 'الاسم المكتوب لا يطابق.',
  DELETE_CURRENT_YEAR: 'لا يمكن حذف السنة الحالية. اجعل سنة أخرى حالية أولًا.',
  DELETE_ONLY_YEAR: 'لا يمكن حذف السنة الوحيدة في المساحة.',
  FORBIDDEN: 'الحذف النهائي متاح لمالك المساحة ومديرها فقط.',
  SUBSCRIPTION_READ_ONLY: ar.readOnly,
  NOT_FOUND: 'العنصر غير موجود؛ ربما حُذف من جهاز آخر.',
};

// Permanent deletion: shows what goes with the item, then asks for its exact name.
// In the demo the counts come from the page and nothing is sent anywhere.
export function DeleteDialog({
  workspaceId,
  kind,
  targetId,
  name,
  demo = false,
  demoCounts = {},
  onDeleted,
  onClose,
}: {
  workspaceId: string;
  kind: DeleteKind;
  targetId: string;
  name: string;
  demo?: boolean;
  demoCounts?: DeleteCounts;
  onDeleted: () => void | Promise<void>;
  onClose: () => void;
}) {
  const digits = useDigits();
  const dialog = useRef<HTMLDialogElement>(null);
  const [counts, setCounts] = useState<DeleteCounts | null>(demo ? demoCounts : null);
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function call(preview: boolean) {
    const r = await fetch('/api/delete', {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({workspaceId, kind, targetId, preview, ...(preview ? {} : {confirmName: typed})}),
    });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(data.error?.code ?? 'SERVICE_UNAVAILABLE');
    return data.result as {counts: DeleteCounts};
  }
  useEffect(() => {
    dialog.current?.showModal();
    if (demo) return;
    let live = true;
    call(true)
      .then(r => live && setCounts(r.counts))
      .catch(e => live && setError(errors[e.message] ?? ar.servicesUnavailable));
    return () => {
      live = false;
    };
    // Runs once when the dialog opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  async function confirm() {
    setBusy(true);
    setError('');
    try {
      if (!demo) await call(false);
      await onDeleted();
      onClose();
    } catch (e) {
      setError(errors[e instanceof Error ? e.message : ''] ?? ar.servicesUnavailable);
    } finally {
      setBusy(false);
    }
  }
  const listed = Object.entries(counts ?? {}).filter(([k, v]) => v && k !== 'students') as [
    keyof DeleteCounts,
    number,
  ][];
  const matches = typed.trim() === name.trim();
  return (
    <dialog
      ref={dialog}
      className="m-auto w-[min(92vw,30rem)] rounded-2xl border border-red-500/40 bg-card p-0 text-foreground backdrop:bg-black/50"
      aria-labelledby="delete-title"
      onCancel={e => {
        if (busy) e.preventDefault();
        else onClose();
      }}
    >
      <div className="space-y-4 p-6">
        <div className="flex items-start gap-3">
          <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-red-500/10 text-red-600">
            <AlertTriangle className="size-5" />
          </span>
          <div>
            <h2 id="delete-title" className="text-lg font-bold">
              حذف {kindNames[kind]} «{name}» نهائيًا
            </h2>
            <p className="mt-1 text-sm leading-7 text-muted-foreground">
              لا يمكن التراجع عن الحذف. إذا أردت إخفاءه فقط مع حفظ بياناته فاستخدم «أرشفة».
            </p>
          </div>
        </div>
        {counts === null && !error && <p className="text-sm">جارٍ حساب ما سيُحذف…</p>}
        {counts !== null && (
          <div className="rounded-xl bg-red-500/5 p-4 text-sm">
            {listed.length ? (
              <>
                <p className="mb-2 font-semibold">سيُحذف معه أيضًا:</p>
                <ul className="list-inside list-disc space-y-1">
                  {listed.map(([k, v]) => (
                    <li key={k}>
                      {formatNumber(v, digits)} {countNames[k]}
                    </li>
                  ))}
                </ul>
              </>
            ) : (
              <p>لا توجد بيانات مرتبطة به.</p>
            )}
          </div>
        )}
        <label className="field">
          <span className="text-sm">
            للتأكيد اكتب: <b className="select-all">{name}</b>
          </span>
          <input className="control" value={typed} autoComplete="off" onChange={e => setTyped(e.target.value)} />
        </label>
        {error && (
          <p role="alert" className="text-sm text-red-600">
            {error}
          </p>
        )}
        <div className="flex flex-wrap justify-end gap-2">
          <button
            type="button"
            className="min-h-11 rounded-xl border border-border px-4 text-sm"
            disabled={busy}
            onClick={onClose}
          >
            {ar.cancel}
          </button>
          <button
            type="button"
            className="flex min-h-11 items-center gap-2 rounded-xl bg-red-700 px-4 text-sm font-semibold text-white disabled:opacity-50"
            disabled={!matches || busy || counts === null}
            onClick={confirm}
          >
            <Trash2 className="size-4" />
            {busy ? 'جارٍ الحذف…' : 'حذف نهائي'}
          </button>
        </div>
      </div>
    </dialog>
  );
}
