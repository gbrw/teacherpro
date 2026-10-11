import Link from 'next/link';
import {LogoMark} from './logo';
import {ar} from '@/i18n/ar';
export function Brand({light = false}: {light?: boolean}) {
  return (
    <Link href="/" className="inline-flex items-center gap-2.5" aria-label={ar.brand}>
      <LogoMark className="size-10" tone={light ? 'white' : 'color'} />
      <span className="leading-none">
        <span className={`block text-2xl font-extrabold ${light ? 'text-white' : ''}`}>{ar.brand}</span>
        <span
          dir="ltr"
          className={`mt-1 block text-[10px] font-semibold tracking-[0.35em] ${light ? 'text-white/70' : 'text-muted-foreground'}`}
        >
          {ar.brandLatin}
        </span>
      </span>
    </Link>
  );
}
