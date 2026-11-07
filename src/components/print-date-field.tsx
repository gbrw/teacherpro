'use client';
import {ar} from '@/i18n/ar';
import {setPrintDate, usePrintDate} from '@/lib/print-date';
import {DateInput} from './date-input';

// The date printed on reports, next to the print buttons; today's date unless changed.
export function PrintDateField() {
  const value = usePrintDate();
  return (
    <label className="flex items-center gap-2 text-sm">
      <span className="font-semibold">{ar.printDateField}</span>
      <DateInput
        wrapClassName="inline-block w-36"
        className="control min-h-10 py-1"
        value={value}
        onChange={e => setPrintDate(e.target.value)}
      />
    </label>
  );
}
