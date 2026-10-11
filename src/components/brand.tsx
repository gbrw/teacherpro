import Link from 'next/link';
import {GraduationCap} from 'lucide-react';
import {ar} from '@/i18n/ar';
export function Brand({light = false}: {light?: boolean}) {
  return (
    <Link href="/" className="inline-flex items-center gap-3">
      <span className="grid size-11 place-items-center rounded-2xl bg-primary text-white">
        <GraduationCap className="size-6" />
      </span>
      <span>
        <span dir="ltr" className={`block text-xl font-extrabold tracking-tight ${light ? 'text-white' : ''}`}>
          {ar.brand}
        </span>
        <span className={`block text-xs ${light ? 'text-white/60' : 'text-muted-foreground'}`}>{ar.brandArabic}</span>
      </span>
    </Link>
  );
}
