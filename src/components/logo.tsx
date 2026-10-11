import {useId} from 'react';
// Masar mark: an "M" crossed by a rising teal road (the path forward). "white" is for dark backgrounds.
export function LogoMark({className = 'size-10', tone = 'color'}: {className?: string; tone?: 'color' | 'white'}) {
  const id = useId().replace(/:/g, '');
  return (
    <svg viewBox="0 0 100 100" className={className} aria-hidden="true">
      <defs>
        <linearGradient id={`${id}b`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#2563EB" />
          <stop offset="1" stopColor="#1E3A8A" />
        </linearGradient>
        <linearGradient id={`${id}t`} x1="0" y1="1" x2="1" y2="0">
          <stop offset="0" stopColor="#2DD4BF" />
          <stop offset="1" stopColor="#0D9488" />
        </linearGradient>
        <mask id={`${id}m`} maskUnits="userSpaceOnUse" x="0" y="0" width="100" height="100">
          <rect width="100" height="100" fill="#fff" />
          <path d="M0 100V80Q30 40 96 10H100V100Z" fill="#000" />
          <path d="M72 100V36L100 18V100Z" fill="#fff" />
          <path d="M-2 90Q32 46 98 12" stroke="#000" strokeWidth="8" fill="none" />
        </mask>
      </defs>
      <path
        mask={`url(#${id}m)`}
        fill={tone === 'white' ? '#fff' : `url(#${id}b)`}
        d="M6 88V40C6 24 17 13 31 13C40 13 46 18 50 25C54 17 62 12 72 12C85 12 94 22 94 36V80C94 84 91 87 87 87H6Z"
      />
      <path fill={`url(#${id}t)`} d="M8 94Q34 54 90 20Q52 54 34 94Z" />
      <path fill="#5EEAD4" opacity=".55" d="M8 94Q34 54 90 20Q40 54 19 94Z" />
    </svg>
  );
}
