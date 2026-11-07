'use client';
import type {ComponentProps} from 'react';
import {ar} from '@/i18n/ar';
import {dayText} from '@/lib/digits';
import {cn} from '@/lib/utils';
import {convertDigits, useDigits} from './digits-provider';

// A date field that always shows dd/mm/yy. A plain date field follows the browser's language (11/07/2026 for
// 7 November in English), so its own text is hidden and the date is drawn over it; the field underneath still
// opens the calendar and takes the keyboard, and its value stays YYYY-MM-DD. The date is drawn by CSS, so it is not
// part of the label's text (a field is still found by its label alone).
export function DateInput({
  className,
  wrapClassName,
  value,
  ...props
}: Omit<ComponentProps<'input'>, 'type' | 'value'> & {value?: string; wrapClassName?: string}) {
  const digits = useDigits();
  const text = value ? convertDigits(dayText(value), digits) : ar.datePlaceholder;
  return (
    <span className={cn('relative block', wrapClassName)}>
      <input
        type="date"
        value={value}
        className={cn(className, 'text-transparent! [&::-webkit-datetime-edit]:opacity-0')}
        {...props}
      />
      <span
        aria-hidden="true"
        data-text={text}
        className={cn(
          'pointer-events-none absolute inset-y-0 start-0 flex items-center ps-3 text-sm before:content-[attr(data-text)]',
          !value && 'text-muted-foreground'
        )}
      />
    </span>
  );
}
