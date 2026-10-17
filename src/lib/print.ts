'use client';
// Prints one element of the page (a report, an exam paper) on computers and Android: a copy is placed alone in the
// document for the print dialog and removed afterwards. iPhone and iPad use the PDF and share sheet instead.
export async function printElement(
  element: HTMLElement,
  {
    pageCss,
    prepare,
    width,
    padded = false,
  }: {pageCss?: string; prepare?: (copy: HTMLElement) => void; width?: string; padded?: boolean} = {}
) {
  const root = document.createElement('div');
  root.className = padded ? 'print-root print-padded' : 'print-root';
  root.setAttribute('dir', 'rtl');
  const copy = element.cloneNode(true) as HTMLElement;
  root.appendChild(copy);
  document.body.appendChild(root);
  document.body.classList.add('print-only');
  const style = pageCss ? document.createElement('style') : null;
  if (style) {
    style.textContent = `@media print { ${pageCss} }`;
    document.head.appendChild(style);
  }
  const done = () => {
    root.remove();
    style?.remove();
    document.body.classList.remove('print-only');
  };
  try {
    await document.fonts.ready;
    if (prepare) {
      // Laid out at paper width, off screen, while the footer is measured and placed.
      root.style.cssText = `display:block;position:fixed;top:0;left:-20000px;width:${width ?? '210mm'};background:#fff`;
      prepare(copy);
      root.style.cssText = '';
    }
    window.addEventListener('afterprint', done, {once: true});
    window.print();
  } catch (e) {
    done();
    throw e;
  }
}
