import {useId} from 'react';
// Masar mark: four rising bars (progress), cyan → blue, the last one cut like an arrow.
export function LogoMark({className = 'size-10'}: {className?: string}) {
  const id = useId();
  return (
    <svg viewBox="0 0 48 48" className={className} aria-hidden="true">
      <defs>
        <linearGradient id={id} x1="0" y1="1" x2="1" y2="0">
          <stop offset="0" stopColor="#22D3EE" />
          <stop offset="1" stopColor="#2563EB" />
        </linearGradient>
      </defs>
      <g fill={`url(#${id})`}>
        <rect x="3" y="30" width="8" height="15" rx="2.5" />
        <rect x="14" y="22" width="8" height="23" rx="2.5" />
        <rect x="25" y="14" width="8" height="31" rx="2.5" />
        <path d="M36 12.5 44.5 3v39.5a2.5 2.5 0 0 1-2.5 2.5h-3.5a2.5 2.5 0 0 1-2.5-2.5Z" />
      </g>
    </svg>
  );
}
