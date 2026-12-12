import { describe, it, expect } from 'vitest';
import {
  calculateWeeklyBalances,
  calculateProjectedBalance,
  calculateMinimumProjectedBalance,
  calculateAnnualSummary,
  MAX_VACATION_BALANCE,
} from '../balanceCalculator';
import type { UserProfile, PlannedVacation, Holiday } from '../../types';

const baseProfile: UserProfile = {
  startDate: '2020-01-15', // 6 yrs by 2026 → tier 1, rate 12 hrs/mo
  currentBalance: 100,
  balanceAsOfDate: '2026-01-05', // Monday
  workSchedule: { type: '5/40' },
};

describe('calculateProjectedBalance', () => {
  it('accrues from balanceAsOfDate to the target date (regression: prior bug used today)', () => {
    // balanceAsOfDate is months in the past. The buggy version returned currentBalance
    // because it accrued from "today" forward; the correct behaviour accrues the gap.
    const target = new Date(2026, 3, 5); // Apr 5, 2026 — ~91 days after balanceAsOfDate
    const projected = calculateProjectedBalance(baseProfile, target, [], []);
    // Tier 1: 12 hrs/mo. ~3 months ≈ 36 hours.
    expect(projected).toBeGreaterThan(baseProfile.currentBalance + 30);
    expect(projected).toBeLessThan(baseProfile.currentBalance + 45);
  });

  it('returns approximately currentBalance when target equals balanceAsOfDate', () => {
    // The accrual range is inclusive, so a single day still earns ~0.4 hours.
    const target = new Date(2026, 0, 5);
    const projected = calculateProjectedBalance(baseProfile, target, [], []);
    expect(projected - baseProfile.currentBalance).toBeLessThan(1);
  });

  it('does not accrue when target is before balanceAsOfDate', () => {
    const target = new Date(2025, 11, 1);
    const projected = calculateProjectedBalance(baseProfile, target, [], []);
    expect(projected).toBe(baseProfile.currentBalance);
  });

  it('subtracts vacation hours that end on or before the target date', () => {
    const vacations: PlannedVacation[] = [
      { id: '1', startDate: '2026-02-02', endDate: '2026-02-06' }, // Mon-Fri = 40 hrs
    ];
    const target = new Date(2026, 2, 1);
    const withVacation = calculateProjectedBalance(baseProfile, target, vacations, []);
    const withoutVacation = calculateProjectedBalance(baseProfile, target, [], []);
    expect(withoutVacation - withVacation).toBe(40);
  });

  it('does not subtract vacations that end after the target date', () => {
    const vacations: PlannedVacation[] = [
      { id: '1', startDate: '2026-04-06', endDate: '2026-04-10' },
    ];
    const target = new Date(2026, 2, 1); // before the vacation
    const projected = calculateProjectedBalance(baseProfile, target, vacations, []);
    const baseline = calculateProjectedBalance(baseProfile, target, [], []);
    expect(projected).toBe(baseline);
  });

  it('applies the 8-hour Personal Day deduction once per vacation', () => {
    const vacations: PlannedVacation[] = [
      {
        id: '1',
        startDate: '2026-02-02',
        endDate: '2026-02-06',
        personalDayUsed: true,
      },
    ];
    const target = new Date(2026, 2, 1);
    const withPersonalDay = calculateProjectedBalance(baseProfile, target, vacations, []);
    const withoutPersonalDay = calculateProjectedBalance(
      baseProfile,
      target,
      [{ ...vacations[0]!, personalDayUsed: false }],
      []
    );
    // Using the Personal Day costs 8 fewer hours, so the projected balance is 8 higher.
    expect(withPersonalDay - withoutPersonalDay).toBe(8);
  });

  it('respects the 320-hour cap (regression: projection used to accrue past it)', () => {
    const profile: UserProfile = { ...baseProfile, currentBalance: MAX_VACATION_BALANCE };
    const target = new Date(2026, 11, 27); // ~1 year at the cap
    const projected = calculateProjectedBalance(profile, target, [], []);
    expect(projected).toBe(MAX_VACATION_BALANCE);
  });

  it('counts the in-progress portion of a vacation straddling the target date', () => {
    // Two-week vacation; target falls at the end of its first week. The first
    // week's 40 hours are already spent by then and must be subtracted.
    const vacations: PlannedVacation[] = [
      { id: '1', startDate: '2026-02-02', endDate: '2026-02-13' },
    ];
    const target = new Date(2026, 1, 8); // Sunday ending the first vacation week
    const withVacation = calculateProjectedBalance(baseProfile, target, vacations, []);
    const baseline = calculateProjectedBalance(baseProfile, target, [], []);
    expect(baseline - withVacation).toBe(40);
  });
});

describe('calculateMinimumProjectedBalance', () => {
  it('catches a later planned vacation being pushed negative (end-date check alone misses it)', () => {
    const profile: UserProfile = { ...baseProfile, currentBalance: 0 };
    const vacations: PlannedVacation[] = [
      { id: 'aug', startDate: '2026-08-03', endDate: '2026-08-14' }, // 80 hrs
      { id: 'dec', startDate: '2026-11-30', endDate: '2026-12-11' }, // 80 hrs
    ];

    // At the August vacation's end date the balance is still positive...
    const atAugustEnd = calculateProjectedBalance(profile, new Date(2026, 7, 16), vacations, []);
    expect(atAugustEnd).toBeGreaterThanOrEqual(0);

    // ...but the December vacation drives the balance negative later, which
    // the minimum-balance check must surface.
    const minBalance = calculateMinimumProjectedBalance(
      profile,
      new Date(2026, 0, 5),
      new Date(2026, 11, 27),
      vacations,
      []
    );
    expect(minBalance).toBeLessThan(0);
  });

  it('returns a non-negative minimum when the plan is affordable', () => {
    const minBalance = calculateMinimumProjectedBalance(
      baseProfile,
      new Date(2026, 0, 5),
      new Date(2026, 11, 27),
      [{ id: '1', startDate: '2026-06-15', endDate: '2026-06-19' }],
      []
    );
    expect(minBalance).toBeGreaterThanOrEqual(0);
  });
});

describe('calculateWeeklyBalances', () => {
  it('does not accrue before balanceAsOfDate', () => {
    const balances = calculateWeeklyBalances(
      baseProfile,
      new Date(2025, 11, 1), // before balanceAsOfDate
      new Date(2025, 11, 28),
      [],
      []
    );
    balances.forEach(b => expect(b.accrued).toBe(0));
  });

  it('starts running balance at currentBalance and accrues on or after balanceAsOfDate', () => {
    const balances = calculateWeeklyBalances(
      baseProfile,
      new Date(2026, 0, 5),
      new Date(2026, 0, 25),
      [],
      []
    );
    expect(balances[0]!.startingBalance).toBe(100);
    expect(balances[0]!.accrued).toBeGreaterThan(0);
    // Each week's ending balance becomes the next week's starting balance.
    for (let i = 1; i < balances.length; i++) {
      expect(balances[i]!.startingBalance).toBeCloseTo(balances[i - 1]!.endingBalance, 5);
    }
  });

  it('caps the ending balance at MAX_VACATION_BALANCE', () => {
    const profile: UserProfile = { ...baseProfile, currentBalance: MAX_VACATION_BALANCE };
    const balances = calculateWeeklyBalances(
      profile,
      new Date(2026, 0, 5),
      new Date(2026, 1, 28),
      [],
      []
    );
    balances.forEach(b => expect(b.endingBalance).toBeLessThanOrEqual(MAX_VACATION_BALANCE));
  });

  it('subtracts a multi-week vacation across the weeks it spans', () => {
    const vacation: PlannedVacation = {
      id: '1',
      startDate: '2026-02-02', // Mon
      endDate: '2026-02-13',   // Fri (two full work weeks)
    };
    const balances = calculateWeeklyBalances(
      baseProfile,
      new Date(2026, 1, 1),
      new Date(2026, 1, 28),
      [vacation],
      []
    );
    const totalUsed = balances.reduce((sum, b) => sum + b.used, 0);
    expect(totalUsed).toBe(80); // 2 weeks × 40 hours
  });

  it('applies the Personal Day deduction in the week containing the vacation start, not every week', () => {
    const vacation: PlannedVacation = {
      id: '1',
      startDate: '2026-02-02',
      endDate: '2026-02-13',
      personalDayUsed: true,
    };
    const balances = calculateWeeklyBalances(
      baseProfile,
      new Date(2026, 1, 1),
      new Date(2026, 1, 28),
      [vacation],
      []
    );
    const totalUsed = balances.reduce((sum, b) => sum + b.used, 0);
    expect(totalUsed).toBe(72); // 80 - 8 personal day, applied only once
  });

  it('credits 8 unused Personal Day hours on the last week of the year if no vacation used it', () => {
    const profile: UserProfile = {
      ...baseProfile,
      personalDayUsedInStartYear: false,
    };
    const balances = calculateWeeklyBalances(
      profile,
      new Date(2026, 0, 5),
      new Date(2027, 0, 11),
      [],
      []
    );
    // Find the week that crosses the year boundary (Mon Dec 28, 2026 → Sun Jan 3, 2027).
    const yearEndWeek = balances.find(
      b => b.weekStartDate.startsWith('2026-12') && b.weekEndDate.startsWith('2027-01')
    );
    expect(yearEndWeek).toBeDefined();
    // Compare against a baseline week (no vacation, same accrual rate) — the year-end
    // week should be ~8 hours higher.
    const otherWeek = balances.find(b => b.weekStartDate === '2026-06-15')!;
    expect(yearEndWeek!.accrued - otherWeek.accrued).toBeCloseTo(8, 1);
  });

  it('does NOT credit the rollover when a vacation in that year used the Personal Day', () => {
    const vacation: PlannedVacation = {
      id: '1',
      startDate: '2026-06-15',
      endDate: '2026-06-19',
      personalDayUsed: true,
    };
    const balances = calculateWeeklyBalances(
      baseProfile,
      new Date(2026, 0, 5),
      new Date(2027, 0, 11),
      [vacation],
      []
    );
    const yearEndWeek = balances.find(
      b => b.weekStartDate.startsWith('2026-12') && b.weekEndDate.startsWith('2027-01')
    )!;
    const otherWeek = balances.find(b => b.weekStartDate === '2026-08-03')!;
    // No bonus 8 hours on rollover — accruals should be roughly equal.
    expect(yearEndWeek.accrued).toBeCloseTo(otherWeek.accrued, 1);
  });

  it('does not lose the Personal Day credit when a vacation starts on a weekend', () => {
    // Vacation starts Saturday: its first week (Mon Feb 2 – Sun Feb 8) contains
    // zero vacation work-hours, so the 8-hour credit must carry into the next
    // week instead of evaporating against the empty first week.
    const vacation: PlannedVacation = {
      id: '1',
      startDate: '2026-02-07', // Saturday
      endDate: '2026-02-13',   // Friday (Mon-Fri = 40 hrs of workdays)
      personalDayUsed: true,
    };
    const balances = calculateWeeklyBalances(
      baseProfile,
      new Date(2026, 1, 1),
      new Date(2026, 1, 28),
      [vacation],
      []
    );
    const totalUsed = balances.reduce((sum, b) => sum + b.used, 0);
    expect(totalUsed).toBe(32); // 40 - 8, credit fully applied
  });

  it('does not credit a rollover that happened before balanceAsOfDate', () => {
    // balanceAsOfDate is Jan 1, 2026: the 2025 Personal Day rollover (Dec 31,
    // 2025) is already baked into currentBalance and must not be re-credited
    // in the first forecast week (Mon Dec 29, 2025 – Sun Jan 4, 2026).
    const profile: UserProfile = {
      ...baseProfile,
      balanceAsOfDate: '2026-01-01',
    };
    const balances = calculateWeeklyBalances(
      profile,
      new Date(2026, 0, 1),
      new Date(2026, 0, 31),
      [],
      []
    );
    const firstWeek = balances[0]!;
    expect(firstWeek.weekStartDate).toBe('2025-12-29');
    expect(firstWeek.accrued).toBe(0);
  });

  it('respects personalDayUsedInStartYear and skips rollover for the starting year', () => {
    const profile: UserProfile = {
      ...baseProfile,
      personalDayUsedInStartYear: true,
    };
    const balances = calculateWeeklyBalances(
      profile,
      new Date(2026, 0, 5),
      new Date(2027, 0, 11),
      [],
      []
    );
    const yearEndWeek = balances.find(
      b => b.weekStartDate.startsWith('2026-12') && b.weekEndDate.startsWith('2027-01')
    )!;
    const otherWeek = balances.find(b => b.weekStartDate === '2026-08-03')!;
    expect(yearEndWeek.accrued).toBeCloseTo(otherWeek.accrued, 1);
  });
});

describe('calculateAnnualSummary', () => {
  it('aggregates accrued and used hours across the year', () => {
    const vacation: PlannedVacation = {
      id: '1',
      startDate: '2026-06-15',
      endDate: '2026-06-19',
    };
    const balances = calculateWeeklyBalances(
      baseProfile,
      new Date(2026, 0, 5),
      new Date(2026, 11, 27),
      [vacation],
      []
    );
    const summary = calculateAnnualSummary(balances, 2026);
    expect(summary.year).toBe(2026);
    expect(summary.totalUsed).toBe(40);
    expect(summary.totalAccrued).toBeGreaterThan(0);
    expect(summary.totalPlannedVacations).toBe(1);
  });

  it('returns a zeroed summary when no weekly balances fall in the year', () => {
    const summary = calculateAnnualSummary([], 2030);
    expect(summary).toEqual({
      year: 2030,
      startingBalance: 0,
      totalAccrued: 0,
      totalUsed: 0,
      endingBalance: 0,
      totalPlannedVacations: 0,
      totalHolidayHours: 0,
    });
  });

  it('sums holiday hours', () => {
    const holidays: Holiday[] = [
      { name: 'Memorial Day', date: '2026-05-25', hours: 8 },
      { name: 'Independence Day', date: '2026-07-03', hours: 8 },
    ];
    const balances = calculateWeeklyBalances(
      baseProfile,
      new Date(2026, 4, 1),
      new Date(2026, 6, 31),
      [],
      holidays
    );
    const summary = calculateAnnualSummary(balances, 2026);
    expect(summary.totalHolidayHours).toBe(16);
  });
});

describe('placeholder trips', () => {
  const start = new Date(2026, 0, 5);
  const end = new Date(2026, 11, 31);
  const held = (placeholders: import('../../types').PlaceholderTrip[], profile = baseProfile) =>
    calculateWeeklyBalances(profile, start, end, [], [], undefined, placeholders);
  const trip = { id: 'p', windowStart: '2026-07-01', windowEnd: '2026-08-31', days: 7, hours: 40 };

  it('holds the hours in the week the window starts', () => {
    const without = held([]);
    const withTrip = held([trip]);
    const i = withTrip.findIndex((w) => w.held > 0);
    expect(withTrip[i]!.weekStartDate).toBe('2026-06-29'); // Mon of the week with Jul 1
    expect(withTrip[i]!.held).toBe(40);
    expect(withTrip[i]!.heldTrips).toEqual([trip]);
    expect(withTrip[i]!.used).toBe(0);
    expect(withTrip[i - 1]!.endingBalance).toBeCloseTo(without[i - 1]!.endingBalance, 9);
    expect(withTrip[i]!.endingBalance).toBeCloseTo(without[i]!.endingBalance - 40, 9);
    expect(withTrip.filter((w) => w.held > 0)).toHaveLength(1);
  });

  it('holds a window that has already started at the balance date, and ignores one that has ended', () => {
    const profile = { ...baseProfile, balanceAsOfDate: '2026-07-13' };
    const startedEarlier = held([{ ...trip, windowStart: '2026-06-01' }], profile);
    expect(startedEarlier.find((w) => w.held > 0)!.weekStartDate).toBe('2026-07-13');
    const ended = held([{ ...trip, windowStart: '2026-05-01', windowEnd: '2026-06-30' }], profile);
    expect(ended.some((w) => w.held > 0)).toBe(false);
  });

  it('counts in projections only once the hold date is reached', () => {
    expect(calculateProjectedBalance(baseProfile, new Date(2026, 6, 1), [], [], [trip])).toBeCloseTo(
      calculateProjectedBalance(baseProfile, new Date(2026, 6, 1), [], []) - 40,
      9
    );
    expect(calculateProjectedBalance(baseProfile, new Date(2026, 5, 30), [], [], [trip])).toBeCloseTo(
      calculateProjectedBalance(baseProfile, new Date(2026, 5, 30), [], []),
      9
    );
  });
});
