import { describe, it, expect } from 'vitest';
import { calculateWeeklyBalances } from '../balanceCalculator';
import { createTripChecker, findEarliestTrip, findLongestTrip } from '../tripFinder';
import { formatDate, parseDate } from '../dateUtils';
import { getHolidaysForYearRange } from '../holidayLoader';
import type { Holiday, PlaceholderTrip, PlannedVacation, UserProfile } from '../../types';

const START = new Date(2026, 10, 29);
const END = new Date(2036, 11, 31);

const profile = (overrides: Partial<UserProfile> = {}): UserProfile => ({
  startDate: '2019-03-04',
  currentBalance: 60,
  balanceAsOfDate: '2026-11-29',
  workSchedule: { type: '9/80' },
  ...overrides,
});

const holidays: Holiday[] = getHolidaysForYearRange(2026, 2028, '9/80').map((h) => ({ ...h, hours: 9 }));

const vacations: PlannedVacation[] = [
  { id: 'a', startDate: '2027-01-11', endDate: '2027-01-14' },
  { id: 'b', startDate: '2027-06-14', endDate: '2027-06-25', personalDayUsed: true },
];

/** What previewVacation computes: the engine, re-run with the trip included */
const engine = (p: UserProfile, start: string, end: string, placeholders: PlaceholderTrip[] = []) => {
  const weeks = calculateWeeklyBalances(
    p, START, END, [...vacations, { id: 'x', startDate: start, endDate: end }], holidays, undefined, placeholders
  );
  let lowest = p.currentBalance;
  let after: number | null = null;
  for (const w of weeks) {
    lowest = Math.min(lowest, w.endingBalance);
    if (after === null && w.weekEndDate >= end) after = w.endingBalance;
  }
  return { lowest, after: after!, canAfford: lowest >= 0 };
};

const checkerFor = (p: UserProfile, placeholders: PlaceholderTrip[] = []) =>
  createTripChecker(
    calculateWeeklyBalances(p, START, END, vacations, holidays, undefined, placeholders),
    p.currentBalance,
    p.workSchedule,
    holidays
  );

const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);

describe('createTripChecker', () => {
  const placeholder: PlaceholderTrip = {
    id: 'p', windowStart: '2027-07-01', windowEnd: '2027-08-31', days: 7, hours: 40,
  };
  const cases: [string, UserProfile, PlaceholderTrip[]][] = [
    ['low balance', profile({ currentBalance: 20 }), []],
    ['mid balance with a placeholder', profile(), [placeholder]],
    ['near the cap', profile({ currentBalance: 300 }), []],
    ['5/40 at the cap', profile({ currentBalance: 320, workSchedule: { type: '5/40' } }), [placeholder]],
  ];

  it.each(cases)('matches the engine for many trips (%s)', (_, p, placeholders) => {
    const check = checkerFor(p, placeholders);
    let mismatches = 0;
    for (let offset = 14; offset < 700; offset += 9) {
      for (const length of [1, 3, 9, 16, 30]) {
        const start = addDays(START, offset);
        const end = addDays(start, length - 1);
        const s = formatDate(start), e = formatDate(end);
        if (vacations.some((v) => v.startDate <= e && v.endDate >= s)) continue;
        const fast = check(start, end);
        const real = engine(p, s, e, placeholders);
        expect(fast.lowestBalance).toBeCloseTo(real.lowest, 6);
        expect(fast.lowestFromTrip).toBeGreaterThanOrEqual(fast.lowestBalance);
        expect(fast.balanceAfter).toBeCloseTo(real.after, 6);
        if (fast.canAfford !== real.canAfford) mismatches++;
      }
    }
    expect(mismatches).toBe(0);
  });

  it('refuses trips past the end of the forecast', () => {
    const check = checkerFor(profile());
    expect(check(new Date(2036, 11, 20), new Date(2037, 0, 10)).canAfford).toBe(false);
  });
});

describe('findLongestTrip', () => {
  const opts = (overrides = {}) => ({
    vacations, workSchedule: profile().workSchedule, holidays, forecastEnd: END, ...overrides,
  });

  it('runs as long as the balance allows, then adds the free days that follow', () => {
    const p = profile({ currentBalance: 60 });
    const check = checkerFor(p);
    const start = new Date(2027, 2, 1); // Mon Mar 1, 2027
    const result = findLongestTrip(check, start, opts());
    expect(result.kind).toBe('found');
    if (result.kind !== 'found') return;
    expect(result.limitedBy).toBe('balance');
    const { option } = result;
    expect(engine(p, option.startDate, option.endDate).canAfford).toBe(true);

    // One more workday would not be affordable
    let next = addDays(parseDate(option.endDate), 1);
    while (check(start, next).hours === option.hours) next = addDays(next, 1);
    expect(engine(p, option.startDate, formatDate(next)).canAfford).toBe(false);
    // Free days after the last day off are included: the next day is a workday
    const dayAfter = addDays(parseDate(option.endDate), 1);
    expect(check(dayAfter, dayAfter).hours).toBeGreaterThan(0);
  });

  it('stops before the next vacation', () => {
    const check = checkerFor(profile({ currentBalance: 300 }));
    const result = findLongestTrip(check, new Date(2027, 5, 1), opts());
    expect(result.kind === 'found' && result.limitedBy).toBe('next-vacation');
    expect(result.kind === 'found' && result.option.endDate).toBe('2027-06-13');
  });

  it('caps the length', () => {
    const check = checkerFor(profile({ currentBalance: 300 }));
    const result = findLongestTrip(check, new Date(2027, 8, 1), opts({ maxDays: 10 }));
    expect(result.kind === 'found' && result.limitedBy).toBe('max-length');
    expect(result.kind === 'found' && result.option.days).toBeGreaterThanOrEqual(10);
  });

  it('reports a start date inside a vacation', () => {
    const result = findLongestTrip(checkerFor(profile()), new Date(2027, 0, 12), opts());
    expect(result).toEqual({ kind: 'overlap', vacation: vacations[0] });
  });

  it('reports when not even one day fits (here the plan is already below zero)', () => {
    const p = profile({ currentBalance: 0 });
    const result = findLongestTrip(checkerFor(p), new Date(2026, 11, 14), opts());
    expect(result.kind).toBe('cannot-afford');
  });
});

describe('findEarliestTrip', () => {
  it('finds the first start date that is affordable and clear of other trips', () => {
    const p = profile({ currentBalance: 30 });
    const check = checkerFor(p);
    const from = new Date(2026, 11, 14);
    const option = findEarliestTrip(check, { days: 9, from, latestEnd: END, vacations })!;
    expect(option).not.toBeNull();
    // Not affordable right away: the search had to move forward
    expect(option.startDate > '2027-01-01').toBe(true);
    expect(engine(p, option.startDate, option.endDate).canAfford).toBe(true);
    // Every earlier start either overlaps a vacation or isn't affordable
    for (let s = from; formatDate(s) < option.startDate; s = addDays(s, 1)) {
      const e = formatDate(addDays(s, 8));
      const overlaps = vacations.some((v) => v.startDate <= e && v.endDate >= formatDate(s));
      expect(overlaps || !engine(p, formatDate(s), e).canAfford).toBe(true);
    }
  });

  it('can require a Saturday or Monday start', () => {
    const check = checkerFor(profile({ currentBalance: 40 }));
    const base = { days: 9, from: new Date(2026, 11, 14), latestEnd: END, vacations };
    expect(parseDate(findEarliestTrip(check, { ...base, startDay: 'saturday' })!.startDate).getDay()).toBe(6);
    expect(parseDate(findEarliestTrip(check, { ...base, startDay: 'monday' })!.startDate).getDay()).toBe(1);
  });

  it('returns null when nothing fits in the window', () => {
    const check = checkerFor(profile({ currentBalance: 40 }));
    expect(
      findEarliestTrip(check, { days: 14, from: new Date(2026, 11, 14), latestEnd: new Date(2027, 0, 10), vacations })
    ).toBeNull();
  });
});
