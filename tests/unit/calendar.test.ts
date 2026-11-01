import {describe, expect, it} from 'vitest';
import {calendarCommandSchema, holidayOn, weekdayOf} from '@/domain/calendar';
import {monthWeeks} from '@/components/attendance-sheet';
const ids = {workspaceId: '11111111-1111-4111-8111-111111111111', operationId: '22222222-2222-4222-8222-222222222222'};
describe('school calendar', () => {
  it('the attendance month follows the working days and keeps Sunday-based weeks', () => {
    // November 2026 starts on a Sunday.
    expect(monthWeeks('2026-11')[0]).toEqual(['2026-11-01', '2026-11-02', '2026-11-03', '2026-11-04', '2026-11-05']);
    const withSaturday = monthWeeks('2026-11', [0, 1, 2, 3, 4, 6]);
    expect(withSaturday[0].at(-1)).toBe('2026-11-07');
    expect(weekdayOf('2026-11-07')).toBe(6);
    expect(
      monthWeeks('2026-11', [5])
        .flat()
        .every(d => weekdayOf(d) === 5)
    ).toBe(true);
  });
  it('finds the holiday covering a date', () => {
    const h = [{id: 'h', name: 'عطلة نصف السنة', startsOn: '2027-01-24', endsOn: '2027-02-04'}];
    expect(holidayOn(h, '2027-01-24')?.name).toBe('عطلة نصف السنة');
    expect(holidayOn(h, '2027-02-04')).not.toBeNull();
    expect(holidayOn(h, '2027-02-05')).toBeNull();
  });
  it('refuses bad days, times, dates and unknown fields', () => {
    expect(
      calendarCommandSchema.safeParse({...ids, action: 'days.save', weekdays: [0, 1], periods: 6, baseVersion: 0})
        .success
    ).toBe(true);
    expect(
      calendarCommandSchema.safeParse({...ids, action: 'days.save', weekdays: [], periods: 6, baseVersion: 0}).success
    ).toBe(false);
    expect(
      calendarCommandSchema.safeParse({...ids, action: 'days.save', weekdays: [7], periods: 6, baseVersion: 0}).success
    ).toBe(false);
    const slot = {...ids, action: 'slot.save', weekday: 0, period: 1, sectionId: ids.workspaceId};
    expect(calendarCommandSchema.safeParse({...slot, startsAt: '08:00', endsAt: '08:45'}).success).toBe(true);
    expect(calendarCommandSchema.safeParse({...slot, startsAt: '09:00', endsAt: '08:45'}).success).toBe(false);
    expect(calendarCommandSchema.safeParse({...slot, startsAt: '25:00'}).success).toBe(false);
    expect(calendarCommandSchema.safeParse({...slot, period: 13}).success).toBe(false);
    expect(calendarCommandSchema.safeParse({...slot, owner: 'x'}).success).toBe(false);
    const holiday = {...ids, action: 'holiday.create', name: 'عطلة', startsOn: '2027-01-24', endsOn: '2027-01-20'};
    expect(calendarCommandSchema.safeParse(holiday).success).toBe(false);
  });
});
