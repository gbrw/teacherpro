// Builds an A4 PDF from the rendered report. The browser lays out the Arabic text (shaping and direction), the result is
// captured as images, and a minimal PDF is written by hand. This works where window.print() does not: installed
// iPhone apps (PWA) and in-app browsers.
const PAGE = {portrait: {w: 794, h: 1123}, landscape: {w: 1123, h: 794}}; // A4 at 96 dpi
const MARGIN = 40; // ≈ 10.5 mm
const MAX_PIXELS = 14_000_000; // stay below the iOS canvas limit

// Where a new page must start: every element marked break-before: page (each student of a whole-class report, and
// the spacer that moves the signatures to a new page). Printing honours these; the PDF slicing below does too.
function forcedBreaks(root: HTMLElement, top: number) {
  return [...root.querySelectorAll<HTMLElement>('*')]
    .filter(el => el.style.breakBefore === 'page')
    .map(el => Math.floor(el.getBoundingClientRect().top - top))
    .filter(y => y > 0)
    .sort((a, b) => a - b);
}
// The page breaks of a layout: forced breaks first, otherwise the last clean break (below a row or block) that fits.
function slicesOf(height: number, contentHeight: number, cuts: number[], forced: number[]) {
  const slices: [number, number][] = [];
  for (let start = 0; start < height; ) {
    const limit = start + contentHeight;
    const hard = forced.find(y => y > start + 1 && y <= limit);
    const end = hard ?? (limit >= height ? height : (cuts.filter(y => y > start + 40 && y <= limit).at(-1) ?? limit));
    slices.push([start, end]);
    start = end;
  }
  return slices;
}
// Puts a footer (signatures, the exam's closing line) at the bottom of the last page, even when the page is mostly
// empty: blank space is inserted before it. When the footer no longer fits on the last page, it moves to the bottom of
// a new one. Returns the inserted spacers so a caller can remove them again.
export function fitFooterToPage(root: HTMLElement, contentHeight: number, cuts: string, footer: string): HTMLElement[] {
  const end = root.querySelector<HTMLElement>(footer);
  if (!end?.parentElement) return [];
  const top = root.getBoundingClientRect().top;
  const total = root.scrollHeight;
  const footStart = end.getBoundingClientRect().top - top;
  const footHeight = total - footStart;
  if (footHeight >= contentHeight) return [];
  const breaks = [...root.querySelectorAll(cuts)]
    .map(el => Math.ceil(el.getBoundingClientRect().bottom - top))
    .filter(y => y > 0 && y <= footStart)
    .sort((a, b) => a - b);
  // Where the last page starts, using the same rule as the page slicing below (forced breaks included).
  const pages = slicesOf(
    footStart,
    contentHeight,
    breaks,
    forcedBreaks(root, top).filter(y => y <= footStart)
  );
  const start = pages.length ? pages.at(-1)![0] : 0;
  const room = contentHeight - (footStart - start);
  const spacer = (height: number) => {
    const el = document.createElement('div');
    el.className = 'footer-spacer';
    el.setAttribute('aria-hidden', 'true');
    el.style.height = `${Math.max(0, Math.floor(height))}px`;
    end.parentElement!.insertBefore(el, end);
    return el;
  };
  // A few pixels of tolerance: a page that is already exactly full (an exam sheet) must not gain an empty page.
  if (room + 3 >= footHeight) {
    const fill = spacer(room - footHeight - 2);
    // Margins that merged before the spacer was inserted may separate now; take any overflow back from the spacer.
    const over = root.scrollHeight - start - contentHeight;
    if (over > 0) fill.style.height = `${Math.max(0, fill.getBoundingClientRect().height - over - 1)}px`;
    return [fill];
  }
  const fill = spacer(room);
  const next = spacer(contentHeight - footHeight - 2);
  next.style.breakBefore = 'page';
  return [fill, next];
}

const CUTS = 'tr, .report-table, p, dl, .report-metadata, .report-signatures';
// Reports use the default margin and break below rows and blocks. A source that already draws its own page (an exam
// paper) passes margin 0 and its own break points.
export async function reportToPdf(
  source: HTMLElement,
  orientation: 'portrait' | 'landscape',
  options: {margin?: number; cuts?: string; footer?: string; pageFooter?: string} = {}
): Promise<Blob> {
  const {toCanvas} = await import('html-to-image');
  const page = PAGE[orientation];
  const margin = options.margin ?? MARGIN;
  const width = page.w - margin * 2;
  const contentHeight = page.h - margin * 2;
  // Lay the report out at paper width, light colors, off screen, so phones produce the same pages as computers.
  const host = document.createElement('div');
  host.setAttribute('dir', 'rtl');
  host.className = 'pdf-render';
  Object.assign(host.style, {position: 'fixed', top: '0', left: '-20000px', width: `${width}px`, background: '#fff'});
  host.appendChild(source.cloneNode(true));
  document.body.appendChild(host);
  try {
    await document.fonts.ready;
    fitFooterToPage(host, contentHeight, options.cuts ?? CUTS, options.footer ?? '.report-end');
    const top = host.getBoundingClientRect().top;
    const height = Math.ceil(host.scrollHeight);
    // Page breaks fall below whole rows and blocks, never through the middle of a line.
    const cuts = [...host.querySelectorAll(`${options.cuts ?? CUTS}, .footer-spacer`)]
      .map(el => Math.ceil(el.getBoundingClientRect().bottom - top))
      .filter(y => y > 0 && y <= height)
      .sort((a, b) => a - b);
    const slices = slicesOf(height, contentHeight, cuts, forcedBreaks(host, top));
    const ratio = Math.max(1, Math.min(2, Math.sqrt(MAX_PIXELS / (width * height))));
    // The copy sits off screen; the captured clone must be placed at the origin or the image is blank.
    const canvas = await toCanvas(host, {
      pixelRatio: ratio,
      backgroundColor: '#ffffff',
      width,
      height,
      style: {position: 'static', left: '0', top: '0', margin: '0'},
    });
    const pages: Uint8Array[] = [];
    const sizes: [number, number][] = [];
    // With a page footer, every page image is a full page tall and the footer is written in its bottom margin.
    const band = options.pageFooter ? Math.min(margin - 8, 28) : 0;
    const placed: [number, number][] = [];
    for (const [start, end] of slices) {
      const part = document.createElement('canvas');
      part.width = Math.round(width * ratio);
      const tall = band ? contentHeight + band : end - start;
      placed.push([0, tall]);
      part.height = Math.max(1, Math.round(tall * ratio));
      const ctx = part.getContext('2d')!;
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, part.width, part.height);
      const drawn = Math.round((end - start) * ratio);
      ctx.drawImage(canvas, 0, Math.round(start * ratio), part.width, drawn, 0, 0, part.width, drawn);
      if (band) {
        ctx.fillStyle = '#444';
        ctx.font = `600 ${Math.round(10 * ratio)}px Tajawal, "Noto Sans Arabic", Arial, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'bottom';
        ctx.direction = 'rtl';
        ctx.fillText(options.pageFooter!, part.width / 2, part.height - Math.round(2 * ratio));
      }
      const blob = await new Promise<Blob>((resolve, reject) =>
        part.toBlob(b => (b ? resolve(b) : reject(new Error('PDF_RENDER'))), 'image/jpeg', 0.9)
      );
      pages.push(new Uint8Array(await blob.arrayBuffer()));
      sizes.push([part.width, part.height]);
    }
    return writePdf(pages, sizes, band ? placed : slices, page, width, margin);
  } finally {
    host.remove();
  }
}

// A source already laid out as A4 pages (an exam paper, see exam-paper.tsx): one image per page, nothing sliced.
export async function pagesToPdf(pages: HTMLElement[]): Promise<Blob> {
  const {toCanvas} = await import('html-to-image');
  await document.fonts.ready;
  const page = PAGE.portrait;
  const images: Uint8Array[] = [];
  const sizes: [number, number][] = [];
  for (const el of pages) {
    const canvas = await toCanvas(el, {pixelRatio: 2, backgroundColor: '#ffffff', width: page.w, height: page.h});
    const blob = await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob(b => (b ? resolve(b) : reject(new Error('PDF_RENDER'))), 'image/jpeg', 0.92)
    );
    images.push(new Uint8Array(await blob.arrayBuffer()));
    sizes.push([canvas.width, canvas.height]);
  }
  return writePdf(
    images,
    sizes,
    pages.map(() => [0, page.h] as [number, number]),
    page,
    page.w,
    0
  );
}
// Minimal PDF 1.4: one JPEG image per page, placed inside the margins.
function writePdf(
  images: Uint8Array[],
  pixels: [number, number][],
  slices: [number, number][],
  page: {w: number; h: number},
  width: number,
  margin: number
): Blob {
  const pt = 0.75; // CSS px → PDF points
  const encoder = new TextEncoder();
  const parts: Uint8Array[] = [];
  const offsets: number[] = [];
  let length = 0;
  const push = (chunk: string | Uint8Array) => {
    const bytes = typeof chunk === 'string' ? encoder.encode(chunk) : chunk;
    parts.push(bytes);
    length += bytes.length;
  };
  const object = (id: number, body: () => void) => {
    offsets[id] = length;
    push(`${id} 0 obj\n`);
    body();
    push('\nendobj\n');
  };
  push('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');
  const pageIds = images.map((_, i) => 3 + i * 3);
  object(1, () => push('<< /Type /Catalog /Pages 2 0 R >>'));
  object(2, () =>
    push(`<< /Type /Pages /Kids [${pageIds.map(id => `${id} 0 R`).join(' ')}] /Count ${images.length} >>`)
  );
  images.forEach((jpeg, i) => {
    const [pageId, contentId, imageId] = [3 + i * 3, 4 + i * 3, 5 + i * 3];
    const w = width * pt;
    const h = (slices[i][1] - slices[i][0]) * pt;
    const x = margin * pt;
    const y = page.h * pt - margin * pt - h;
    object(pageId, () =>
      push(
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${(page.w * pt).toFixed(2)} ${(page.h * pt).toFixed(2)}] /Resources << /XObject << /Im${i} ${imageId} 0 R >> >> /Contents ${contentId} 0 R >>`
      )
    );
    const draw = `q ${w.toFixed(2)} 0 0 ${h.toFixed(2)} ${x.toFixed(2)} ${y.toFixed(2)} cm /Im${i} Do Q`;
    object(contentId, () => push(`<< /Length ${draw.length} >>\nstream\n${draw}\nendstream`));
    object(imageId, () => {
      push(
        `<< /Type /XObject /Subtype /Image /Width ${pixels[i][0]} /Height ${pixels[i][1]} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>\nstream\n`
      );
      push(jpeg);
      push('\nendstream');
    });
  });
  const count = 3 + images.length * 3;
  const xref = length;
  push(`xref\n0 ${count}\n0000000000 65535 f \n`);
  for (let id = 1; id < count; id++) push(`${String(offsets[id]).padStart(10, '0')} 00000 n \n`);
  push(`trailer\n<< /Size ${count} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`);
  return new Blob(parts as BlobPart[], {type: 'application/pdf'});
}
