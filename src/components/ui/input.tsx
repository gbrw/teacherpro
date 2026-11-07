import * as React from 'react';
import {cn} from '@/lib/utils';
export const inputClass =
  'h-12 w-full rounded-xl border border-border bg-background px-4 text-sm outline-none transition focus:border-primary focus:ring-3 focus:ring-primary/10 disabled:opacity-50';
export function Input({className, ...props}: React.ComponentProps<'input'>) {
  return (
    <input
      data-slot="input"
      className={cn(
        inputClass,
        className
      )}
      {...props}
    />
  );
}
