import { describe, it, expect } from 'vitest';
import { calculateWeeklyBalances, MAX_VACATION_BALANCE } from '../balanceCalculator';
import { findCapLosses, getCapLookaheadWindow, hoursToWorkdays, sumForfeitedHours } from '../capPlanner';
import type { PlannedVacation, UserProfile } from '../../types';

// 14 hrs/month tier, 240h at the start of 2027: reaches the cap around June
const profile: UserProfile = {
  startDate: '2010-01-04',
  currentBalance: 240,
  balanceAsOfDate: '2027-01-03',
  workSchedule: { type: '5/40' },
};

const window = { from: '2027-01-04', to: '2028-12-31' };
const forecast = (vacations: PlannedVacation[] = []) =>
  calculateWeeklyBalances(profile, new Date(2027, 0, 3), new Date(2029, 11, 31), vacations, []);

describe('forfeited hours', () => {
  it('records what the cap cuts off each week and nothing below it', () => {
    const weeks = forecast();
    for (const week of weeks) {
      const uncapped = week.startingBalance + week.accrued - week.used;
      expect(week.endingBalance + week.forfeited).toBeCloseTo(uncapped, 9);
      if (uncapped <= MAX_VACATION_BALANCE) expect(week.forfeited).toBe(0);
    }
    expect(weeks.some((w) => w.forfeited > 0)).toBe(true);
  });
});

describe('findCapLosses', () => {
  it('groups losses by year with the first week that loses hours', () => {
    const weeks = forecast();
    const losses = findCapLosses(weeks, window);
    expect(losses.map((l) => l.year)).toEqual([2027, 2028]);

    const first = weeks.find((w) => w.forfeited > 0)!;
    expect(losses[0]!.firstLossWeekStart).toBe(first.weekStartDate);
    expect(losses[0]!.firstLossWeekEnd).toBe(first.weekEndDate);
    // Roughly June onwards at 14h/month, plus the unused Personal Day
    expect(losses[0]!.hoursLost).toBeGreaterThan(70);
    expect(losses[0]!.hoursLost).toBeLessThan(104);

    const total = losses.reduce((sum, l) => sum + l.hoursLost, 0);
    expect(sumForfeitedHours(weeks, window)).toBeCloseTo(total, 9);
  });

  it('ignores losses outside the window', () => {
    // The week of Dec 27 has its Saturday in 2028, so stop the window before it
    const losses = findCapLosses(forecast(), { from: '2027-01-04', to: '2027-12-26' });
    expect(losses.map((l) => l.year)).toEqual([2027]);
  });

  it("taking the year's lost hours before its first loss keeps all of them", () => {
    const before = findCapLosses(forecast(), window);
    const lost2027 = before[0]!.hoursLost;
    // 13 workdays = 104h in early March, well before the summer deadline
    const trip: PlannedVacation = { id: 't', startDate: '2027-03-01', endDate: '2027-03-17' };
    expect(trip.endDate < before[0]!.firstLossWeekStart).toBe(true);
    expect(104).toBeGreaterThanOrEqual(lost2027);

    const afterWeeks = forecast([trip]);
    const after = findCapLosses(afterWeeks, window);
    expect(after.find((l) => l.year === 2027)).toBeUndefined();
    // Every hour of the trip came out of what the cap would have taken
    expect(sumForfeitedHours(forecast(), window) - sumForfeitedHours(afterWeeks, window)).toBeCloseTo(104, 6);
  });
});

describe('getCapLookaheadWindow', () => {
  it('runs from today for 24 months', () => {
    expect(getCapLookaheadWindow(new Date(2026, 11, 12))).toEqual({ from: '2026-12-12', to: '2028-12-12' });
  });
});

describe('hoursToWorkdays', () => {
  it('rounds up to whole days for the schedule', () => {
    expect(hoursToWorkdays(26.4, '9/80')).toBe(3);
    expect(hoursToWorkdays(27, '9/80')).toBe(3);
    expect(hoursToWorkdays(16, '5/40')).toBe(2);
    expect(hoursToWorkdays(16.1, '5/40')).toBe(3);
    expect(hoursToWorkdays(0.2, '5/40')).toBe(1);
  });
});

describe('Saturday grouping', () => {
  it('counts a year-end week under the year of its Saturday', () => {
    const losses = findCapLosses(forecast(), { from: '2027-12-27', to: '2027-12-31' });
    expect(losses.map((l) => l.year)).toEqual([2028]);
    expect(losses[0]!.firstLossWeekEnd).toBe('2028-01-02');
  });
});
