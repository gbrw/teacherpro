'use client';
import {useEffect, useRef, useState} from 'react';
import {Loader2, X} from 'lucide-react';
import {ar} from '@/i18n/ar';
import type {TeacherFile} from '@/domain/files';

const t = ar.filesPage;
// Shows a file inside the app: images as they are, PDF pages drawn one under another (so phones show them too), and
// Word documents as plain formatted text. The bytes are fetched once and never leave the page.
export function FilePreview({
  file,
  load,
  onClose,
}: {
  file: TeacherFile;
  load: () => Promise<Blob>;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [image, setImage] = useState('');
  const [html, setHtml] = useState('');
  useEffect(() => {
    dialog.current?.showModal();
    let alive = true;
    let url = '';
    let cleanup = () => {};
    (async () => {
      const blob = await load();
      if (!alive) return;
      if (file.mime.startsWith('image/')) {
        url = URL.createObjectURL(blob);
        setImage(url);
      } else if (file.mime === 'application/pdf') {
        const pdfjs = await import('pdfjs-dist');
        pdfjs.GlobalWorkerOptions.workerSrc = new URL(
          'pdfjs-dist/build/pdf.worker.min.mjs',
          import.meta.url
        ).toString();
        const task = pdfjs.getDocument({data: new Uint8Array(await blob.arrayBuffer())});
        cleanup = () => void task.destroy();
        const doc = await task.promise;
        const host = body.current;
        if (!alive || !host) return;
        const width = Math.max(280, host.clientWidth - 16);
        for (let n = 1; n <= Math.min(doc.numPages, 60); n++) {
          const page = await doc.getPage(n);
          if (!alive) return;
          const base = page.getViewport({scale: 1});
          const ratio = window.devicePixelRatio || 1;
          const viewport = page.getViewport({scale: (width / base.width) * ratio});
          const canvas = document.createElement('canvas');
          canvas.width = Math.floor(viewport.width);
          canvas.height = Math.floor(viewport.height);
          canvas.style.width = `${Math.floor(viewport.width / ratio)}px`;
          canvas.className = 'mx-auto mb-3 block max-w-full bg-white shadow';
          canvas.setAttribute('aria-label', t.page(n));
          host.appendChild(canvas);
          await page.render({canvas, viewport}).promise;
          if (n === 1) setState('ready');
        }
      } else {
        const mammoth = await import('mammoth');
        const result = await mammoth.convertToHtml({arrayBuffer: await blob.arrayBuffer()});
        // Links inside the document are shown as text only.
        const parsed = new DOMParser().parseFromString(result.value, 'text/html');
        parsed.querySelectorAll('a').forEach(a => a.removeAttribute('href'));
        setHtml(parsed.body.innerHTML || `<p>${t.emptyDocument}</p>`);
      }
      if (alive) setState('ready');
    })().catch(() => alive && setState('error'));
    return () => {
      alive = false;
      cleanup();
      if (url) URL.revokeObjectURL(url);
    };
    // Loads once when the preview opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <dialog
      ref={dialog}
      className="m-auto h-[min(92dvh,60rem)] w-[min(96vw,56rem)] overflow-hidden rounded-2xl border border-border bg-card p-0 text-foreground backdrop:bg-black/60"
      aria-labelledby="preview-title"
      onCancel={onClose}
    >
      <div className="flex h-full flex-col">
        <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-3">
          <h2 id="preview-title" className="truncate font-bold" title={file.name}>
            {file.name}
          </h2>
          <button type="button" className="btn-secondary px-2" aria-label={t.closePreview} onClick={onClose}>
            <X className="size-5" />
          </button>
        </div>
        <div className="flex-1 overflow-auto bg-muted p-2" data-digits="keep">
          {state === 'loading' && (
            <p role="status" className="flex items-center justify-center gap-2 p-8 text-sm text-muted-foreground">
              <Loader2 className="size-5 animate-spin" />
              {t.previewLoading}
            </p>
          )}
          {state === 'error' && (
            <p role="alert" className="p-8 text-center text-sm text-red-700 dark:text-red-300">
              {t.previewFailed}
            </p>
          )}
          {/* eslint-disable-next-line @next/next/no-img-element -- a local blob, not an optimizable remote image */}
          {image && <img src={image} alt={file.name} className="mx-auto max-h-full max-w-full object-contain" />}
          {html && (
            <article
              className="mx-auto max-w-3xl rounded-xl bg-white p-6 leading-8 text-black [&_h1]:text-xl [&_h1]:font-bold [&_h2]:text-lg [&_h2]:font-bold [&_li]:list-inside [&_ol]:list-decimal [&_p]:mb-3 [&_table]:w-full [&_td]:border [&_td]:p-1 [&_ul]:list-disc"
              dir="auto"
              dangerouslySetInnerHTML={{__html: html}}
            />
          )}
          <div ref={body} />
        </div>
      </div>
    </dialog>
  );
}
