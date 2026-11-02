'use client';
import {useLayoutEffect, useRef, useState, type ReactNode} from 'react';

// Narrow screens: the report sheet is laid out at paper width and scaled down to fit, so a phone shows the page as it
// prints instead of large text that scrolls sideways. Wide screens, printing and PDFs are unchanged (the PDF is made
// from a copy at paper width). `paused` turns the scaling off while a file is being prepared.
const SHEET = 760;
export function ReportFit({children, paused = false}: {children: ReactNode; paused?: boolean}) {
  const box = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = () => setScale(Math.min(1, el.clientWidth / SHEET));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  const fit = !paused && scale < 1;
  return (
    <div ref={box} className="report-fit">
      <div className="report-fit-sheet" style={fit ? {width: SHEET, zoom: scale} : undefined}>
        {children}
      </div>
    </div>
  );
}
