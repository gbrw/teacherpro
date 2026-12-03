import {describe, expect, it} from 'vitest';
import {dayText, instantText, keepDateOrder, todayBaghdad} from '@/lib/digits';

const L = '\u200e';
describe('keepDateOrder', () => {
  it('marks the dash of a year, in either digits', () => {
    expect(keepDateOrder('2026–2027')).toBe(`2026${L}–${L}2027`);
    expect(keepDateOrder('السنة ٢٠٢٦–٢٠٢٧ · مفتوحة')).toBe(`السنة ٢٠٢٦${L}–${L}٢٠٢٧ · مفتوحة`);
  });
  it('marks every dash of a date and of a date range', () => {
    expect(keepDateOrder('2026-09-01')).toBe(`2026${L}-${L}09${L}-${L}01`);
    expect(keepDateOrder('2026-09-01 — 2027-06-30')).toBe(
      `2026${L}-${L}09${L}-${L}01 ${L}—${L} 2027${L}-${L}06${L}-${L}30`
    );
  });
  it('runs again without adding more marks', () => {
    const once = keepDateOrder('٢٠٢٦-٠٩-٠١');
    expect(keepDateOrder(once)).toBe(once);
  });
  it('leaves ranges without a year and ordinary text alone', () => {
    for (const text of ['5-10', '٤٥–٥٠ درجة', 'الحصة 3 - 4', 'من 2026 - 5 أيام', '١٢:٣٠'])
      expect(keepDateOrder(text)).toBe(text);
  });
});

describe('dayText', () => {
  it('writes dd/mm/yy', () => {
    expect(dayText('2026-09-01')).toBe('01/09/26');
    expect(dayText('2027-11-30T21:00:00.000Z')).toBe('30/11/27');
    expect(dayText('')).toBe('');
  });
  it('gives a moment its Baghdad day', () => {
    // 22:00 UTC on 6 November is already 7 November in Baghdad.
    expect(instantText('2026-11-06T22:00:00Z')).toBe('07/11/26');
  });
});

describe('todayBaghdad', () => {
  it('is already the next day in Baghdad after 21:00 UTC', () => {
    expect(todayBaghdad(Date.parse('2026-11-07T21:30:00Z'))).toBe('2026-11-08');
    expect(todayBaghdad(Date.parse('2026-11-07T20:30:00Z'))).toBe('2026-11-07');
  });
});
