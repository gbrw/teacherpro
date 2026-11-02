'use client';
import {useEffect, useRef, useState} from 'react';

// Phones and tablets: the page sections as a row of buttons fixed under the header.
// The section on screen is highlighted, and its button slides into view.
export function LandingSectionNav({links}: {links: readonly (readonly [string, string])[]}) {
  const [current, setCurrent] = useState('');
  const list = useRef<HTMLUListElement>(null);
  useEffect(() => {
    const sections = links
      .map(([href]) => document.querySelector<HTMLElement>(href))
      .filter((s): s is HTMLElement => !!s);
    const seen = new Map<string, boolean>();
    const observer = new IntersectionObserver(
      entries => {
        for (const e of entries) seen.set('#' + e.target.id, e.isIntersecting);
        // The first section (in page order) that crosses the reading line.
        setCurrent(links.map(([h]) => h).find(h => seen.get(h)) ?? '');
      },
      {rootMargin: '-40% 0px -55% 0px'}
    );
    sections.forEach(s => observer.observe(s));
    return () => observer.disconnect();
  }, [links]);
  useEffect(() => {
    if (!current) return;
    list.current
      ?.querySelector<HTMLElement>(`a[href="${current}"]`)
      ?.scrollIntoView({block: 'nearest', inline: 'center', behavior: 'smooth'});
  }, [current]);
  return (
    <nav aria-label="أقسام الصفحة" className="border-t border-border lg:hidden">
      <ul ref={list} className="flex gap-2 overflow-x-auto px-5 py-2 [scrollbar-width:none] sm:px-10">
        <li className="shrink-0">
          <a
            href="/register"
            className="inline-flex min-h-9 items-center rounded-full border border-primary bg-primary px-4 text-sm font-semibold text-primary-foreground"
          >
            ابدأ مجانًا
          </a>
        </li>
        {links.map(([href, label]) => (
          <li key={href} className="shrink-0">
            <a
              href={href}
              aria-current={current === href ? 'location' : undefined}
              className={`inline-flex min-h-9 items-center rounded-full border px-4 text-sm font-semibold transition-colors ${current === href ? 'border-primary bg-primary/10 text-primary' : 'border-border bg-card text-foreground'}`}
            >
              {label}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}
