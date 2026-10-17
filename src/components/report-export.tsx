'use client';
import {useRef, useState} from 'react';
import {createPortal} from 'react-dom';
import {Download, FileDown, Loader2} from 'lucide-react';
import {ar} from '@/i18n/ar';
import type {ReportDocument, ReportOptions} from '@/domain/reports';
import {reportXlsx} from '@/lib/report-files';
import {downloadFile} from '@/lib/student-files';
import {ReportView, deliverPdf} from './reports-manager';
import {isApple, useApple} from '@/lib/device';
import {printElement} from '@/lib/print';
import {pageFooterText, printDateText} from '@/lib/print-date';
import {PrintDateField} from './print-date-field';

type Source =
  // A report the server builds (with the saved template and the names from settings).
  | {kind: 'server'; workspaceId: string; options: Omit<ReportOptions, 'layout'>; fallback?: () => ReportDocument}
  // A document made on this page (the demo, the student name list).
  | {kind: 'local'; build: () => ReportDocument};
// Print and «Excel» next to a sheet: the same official report as the reports page, without leaving the page.
// Computers and Android print it directly («طباعة»); iPhone and iPad get «طباعة / PDF» (a PDF in the share sheet,
// which offers printing).
export function ReportExport({
  source,
  filename,
  printLabel,
  excel = true,
}: {
  source: Source;
  filename: string;
  printLabel?: string;
  excel?: boolean;
}) {
  const apple = useApple();
  const label = printLabel ?? (apple ? ar.quickExport.pdf : ar.quickExport.print);
  const [doc, setDoc] = useState<ReportDocument | null>(null);
  const [busy, setBusy] = useState<'' | 'pdf' | 'xlsx'>('');
  const [error, setError] = useState('');
  const host = useRef<HTMLDivElement>(null);
  async function load(format: 'print' | 'xlsx'): Promise<ReportDocument | Blob> {
    if (source.kind === 'local') return {...source.build(), date: printDateText()};
    // No internet: the report is made here from the page's own data (the copy saved on the device).
    const offline = () => ({...source.fallback!(), date: printDateText()});
    if (source.fallback && !navigator.onLine) return offline();
    let r: Response;
    try {
      r = await fetch('/api/reports', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({workspaceId: source.workspaceId, format, options: source.options, savedLayout: true}),
      });
    } catch (e) {
      if (source.fallback && e instanceof TypeError) return offline();
      throw e;
    }
    if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error?.code ?? '');
    return format === 'xlsx' ? r.blob() : {...((await r.json()).document as ReportDocument), date: printDateText()};
  }
  async function run(format: 'pdf' | 'xlsx') {
    setBusy(format);
    setError('');
    try {
      if (format === 'xlsx') {
        const out = await load('print');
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
      const {reportToPdf, fitFooterToPage} = await import('@/lib/report-pdf');
      if (!isApple()) {
        // A4 within 12 mm margins, as the report's own print style sets; the footer goes to the bottom of the page.
        const mm = 96 / 25.4,
          [width, height] = next.orientation === 'portrait' ? [186, 273] : [273, 186];
        await printElement(element, {
          pageCss: `@page { size: A4 ${next.orientation}; margin: 0; }`,
          padded: true,
          width: `${width}mm`,
          prepare: copy => {
            copy.classList.add('print-measure');
            fitFooterToPage(
              copy,
              (height - 12) * mm,
              'tr, .report-table, p, dl, .report-metadata, .report-signatures',
              '.report-end'
            );
            copy.classList.remove('print-measure');
          },
        });
        return;
      }
      await deliverPdf(
        new File([await reportToPdf(element, next.orientation, {pageFooter: pageFooterText()})], `${filename}.pdf`, {
          type: 'application/pdf',
        })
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
      <PrintDateField />
      <button className="btn-secondary gap-1.5" disabled={!!busy} onClick={() => void run('pdf')}>
        {busy === 'pdf' ? <Loader2 className="size-4 animate-spin" /> : <FileDown className="size-4" />}
        {label}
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
