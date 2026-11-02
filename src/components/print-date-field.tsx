'use client';
import {ar} from '@/i18n/ar';
import {setPrintDate, usePrintDate} from '@/lib/print-date';

// The date printed on reports, next to the print buttons; today's date unless changed.
export function PrintDateField() {
  const value = usePrintDate();
  return (
    <label className="flex items-center gap-2 text-sm">
      <span className="font-semibold">{ar.printDateField}</span>
      <input
        type="date"
        className="control min-h-10 w-auto py-1"
        dir="ltr"
        value={value}
        onChange={e => setPrintDate(e.target.value)}
      />
    </label>
  );
}
