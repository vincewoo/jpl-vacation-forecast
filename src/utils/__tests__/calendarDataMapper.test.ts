import { describe, it, expect } from 'vitest';
import { mapWeeklyBalancesToDays } from '../calendarDataMapper';
import { calculateWeeklyBalances } from '../balanceCalculator';
import { dateToInteger } from '../dateUtils';
import type { UserProfile, PlannedVacation } from '../../types';

const profile: UserProfile = {
  startDate: '2020-01-15',
  currentBalance: 100,
  balanceAsOfDate: '2026-01-05', // Monday
  workSchedule: { type: '5/40' },
};

const start = new Date(2026, 0, 5);
const end = new Date(2026, 1, 1);

describe('mapWeeklyBalancesToDays', () => {
  it("shows each Mon–Sun week's ending balance on its Saturday, at the end of the Sunday-first row", () => {
    const vacations: PlannedVacation[] = [
      { id: 'v', startDate: '2026-01-12', endDate: '2026-01-16' }, // Mon–Fri
    ];
    const weeks = calculateWeeklyBalances(profile, start, end, vacations, []);
    const days = mapWeeklyBalancesToDays(weeks, vacations, [], profile.workSchedule, start, end);

    // Week Mon Jan 12 – Sun Jan 18 is shown on Sat Jan 17, alongside its workdays
    const week = weeks.find((w) => w.weekStartDate === '2026-01-12')!;
    const saturday = days.get(dateToInteger(new Date(2026, 0, 17)))!;
    expect(saturday.balance).toBe(week.endingBalance);
    expect(saturday.balanceWeekStartDate).toBe('2026-01-12');
    expect(saturday.balanceWeekEndDate).toBe('2026-01-18');
    expect(week.used).toBe(40);

    // No balances on any other day of the week
    for (let d = 11; d <= 16; d++) {
      expect(days.get(dateToInteger(new Date(2026, 0, d)))!.balance).toBeUndefined();
    }
    expect(days.get(dateToInteger(new Date(2026, 0, 18)))!.balance).toBeUndefined();
  });
});
