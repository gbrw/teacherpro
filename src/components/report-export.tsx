'use client';
import {useRef, useState} from 'react';
import {createPortal} from 'react-dom';
import {Download, FileDown, Loader2} from 'lucide-react';
import {ar} from '@/i18n/ar';
import type {ReportDocument, ReportOptions} from '@/domain/reports';
import {reportXlsx} from '@/lib/report-files';
import {downloadFile} from '@/lib/student-files';
import {ReportView, deliverPdf} from './reports-manager';

type Source =
  // A report the server builds (with the saved template and the names from settings).
  | {kind: 'server'; workspaceId: string; options: Omit<ReportOptions, 'layout'>}
  // A document made on this page (the demo, the student name list).
  | {kind: 'local'; build: () => ReportDocument};
// «طباعة / PDF» and «Excel» next to a sheet: the same official report as the reports page, without leaving the page.
export function ReportExport({
  source,
  filename,
  pdfLabel = ar.quickExport.pdf,
  excel = true,
}: {
  source: Source;
  filename: string;
  pdfLabel?: string;
  excel?: boolean;
}) {
  const [doc, setDoc] = useState<ReportDocument | null>(null);
  const [busy, setBusy] = useState<'' | 'pdf' | 'xlsx'>('');
  const [error, setError] = useState('');
  const host = useRef<HTMLDivElement>(null);
  async function load(format: 'print' | 'xlsx'): Promise<ReportDocument | Blob> {
    if (source.kind === 'local') return source.build();
    const r = await fetch('/api/reports', {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({workspaceId: source.workspaceId, format, options: source.options, savedLayout: true}),
    });
    if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error?.code ?? '');
    return format === 'xlsx' ? r.blob() : ((await r.json()).document as ReportDocument);
  }
  async function run(format: 'pdf' | 'xlsx') {
    setBusy(format);
    setError('');
    try {
      if (format === 'xlsx') {
        const out = await load('xlsx');
        const blob = out instanceof Blob ? out : new Blob([(await reportXlsx(out)).buffer as ArrayBuffer]);
        downloadFile(blob, `${filename}.xlsx`, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        return;
      }
      const next = (await load('print')) as ReportDocument;
      setDoc(next);
      await document.fonts.ready;
      await new Promise<void>(r => requestAnimationFrame(() => requestAnimationFrame(() => r())));
      const element = host.current?.querySelector<HTMLElement>('#report-print');
      if (!element) throw new Error('PDF_RENDER');
      const {reportToPdf} = await import('@/lib/report-pdf');
      await deliverPdf(
        new File([await reportToPdf(element, next.orientation)], `${filename}.pdf`, {type: 'application/pdf'})
      );
    } catch (e) {
      const code = e instanceof Error ? e.message : '';
      setError(
        ['FEATURE_NOT_ENABLED', 'SUBSCRIPTION_READ_ONLY'].includes(code) ? ar.reportReadOnly : ar.reportExportError
      );
    } finally {
      setBusy('');
    }
  }
  return (
    <div className="flex flex-wrap items-center gap-2">
      <button className="btn-secondary gap-1.5" disabled={!!busy} onClick={() => void run('pdf')}>
        {busy === 'pdf' ? <Loader2 className="size-4 animate-spin" /> : <FileDown className="size-4" />}
        {pdfLabel}
      </button>
      {excel && (
        <button className="btn-secondary gap-1.5" disabled={!!busy} onClick={() => void run('xlsx')}>
          {busy === 'xlsx' ? <Loader2 className="size-4 animate-spin" /> : <Download className="size-4" />}
          {ar.quickExport.excel}
        </button>
      )}
      {error && (
        <p role="alert" className="w-full text-sm text-red-600">
          {error}
        </p>
      )}
      {/* The report is laid out off screen only while a PDF is being made. */}
      {doc &&
        createPortal(
          <div ref={host} aria-hidden="true" style={{position: 'fixed', left: -20000, top: 0, width: 1100}}>
            <ReportView doc={doc} />
          </div>,
          document.body
        )}
    </div>
  );
}
