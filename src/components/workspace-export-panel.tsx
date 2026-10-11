'use client';
import {useState} from 'react';
import {createDemoExport} from '@/demo/export-fixtures';
import {serializeWorkspaceExport} from '@/lib/workspace-export';
export function WorkspaceExportPanel({
  workspaceId,
  workspaceVersion,
  enabled,
  demo = false,
}: {
  workspaceId: string;
  workspaceVersion: number;
  enabled: boolean;
  demo?: boolean;
}) {
  const [busy, setBusy] = useState(false),
    [message, setMessage] = useState(''),
    [error, setError] = useState('');
  async function download() {
    setBusy(true);
    setError('');
    setMessage('');
    try {
      let blob: Blob;
      if (demo) blob = new Blob([serializeWorkspaceExport(createDemoExport())], {type: 'application/json'});
      else {
        const response = await fetch('/api/workspace-export', {
          method: 'POST',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify({workspaceId, workspaceVersion}),
        });
        if (!response.ok) {
          const code = (await response.json()).error?.code;
          throw new Error(code);
        }
        blob = await response.blob();
      }
      const url = URL.createObjectURL(blob),
        link = document.createElement('a');
      link.href = url;
      link.download = demo ? 'teacherpro-demo-academic-export.json' : 'teacherpro-academic-export.json';
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setMessage(
        demo ? 'تم تنزيل بيانات وهمية مستقلة للتجربة.' : 'تم تنزيل البيانات الأكاديمية كاملة ضمن نطاق التصدير.'
      );
    } catch (e) {
      const code = e instanceof Error ? e.message : '';
      setError(
        code === 'EXPORT_LIMIT'
          ? 'تجاوزت البيانات حد التصدير: 100 ألف سجل أو 25 ميغابايت. لم يُنزّل ملف ناقص.'
          : code === 'VERSION_CONFLICT'
            ? 'تغيّرت المساحة. حدّث الاشتراك ثم أعد التصدير.'
            : 'تعذر التصدير. تحقق من الاتصال والصلاحية وإعدادات الباقة.'
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="rounded-2xl border border-border bg-card p-6">
      <h2 className="text-lg font-bold">تصدير بيانات المساحة</h2>
      <p className="mt-2 text-sm leading-7 text-muted-foreground">
        ملف JSON يشمل السنوات والمواد والصفوف والطلاب والدرجات والحضور والترحيل، بما فيها السجلات المؤرشفة. لا يشمل
        الحسابات والمدفوعات وسجلات النظام، ولا يوفّر استعادة تلقائية.
      </p>
      {demo && (
        <p className="mt-2 text-sm">
          التنزيل التجريبي يحتوي بيانات وهمية ثابتة، ولا يشمل تعديلاتك المؤقتة في الصفحات الأخرى.
        </p>
      )}
      <button className="btn-primary mt-4" disabled={!enabled || busy} onClick={download}>
        {busy ? 'جارٍ تجهيز الملف…' : 'تنزيل بيانات المساحة JSON'}
      </button>
      {!enabled && <p className="mt-3 text-sm">متاح للمالك عند تفعيل ميزة التصدير في باقة سارية.</p>}
      {error && (
        <p className="mt-3 text-sm" role="alert">
          {error}
        </p>
      )}
      {message && (
        <p className="mt-3 text-sm" role="status">
          {message}
        </p>
      )}
    </section>
  );
}
