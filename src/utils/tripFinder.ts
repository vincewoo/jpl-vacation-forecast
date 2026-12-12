import { Holiday, PlannedVacation, WeeklyBalance, WorkSchedule } from '../types';
import { MAX_VACATION_BALANCE } from './balanceCalculator';
import { formatDate, getWeekStart, parseDate, parseDateToInteger } from './dateUtils';
import { calculateVacationHoursForRange } from './workScheduleUtils';

/*
 * "How much can I take?" Answers come from the forecast as it stands, without
 * re-running the weekly engine for every candidate:
 *
 * Adding a trip only lowers balances. If D is how far the forecast drops after
 * a week, the next week's drop is what the trip uses that week plus D, less
 * whatever the cap would have cut off anyway:
 *   new balance = min(cap, baseline uncapped − D − trip hours)
 *   D           = baseline balance − new balance
 * Once the trip is over and D is back to 0, the rest of the forecast is the
 * baseline's. That makes each check a short loop over weeks, so a search can
 * try hundreds of dates. It matches `previewVacation` (the engine) for trips
 * that don't use the Personal Day.
 */

export interface TripCheck {
  canAfford: boolean;
  /** Hours the trip uses */
  hours: number;
  /** Lowest weekly balance anywhere in the forecast with the trip included */
  lowestBalance: number;
  /** Lowest weekly balance from the trip's first week on */
  lowestFromTrip: number;
  /** Balance at the end of the week the trip ends in */
  balanceAfter: number;
}

export type TripChecker = (start: Date, end: Date) => TripCheck;

const DAY_MS = 86_400_000;
const EPSILON = 1e-9;

const addDays = (date: Date, days: number): Date =>
  new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);

export const createTripChecker = (
  weeks: WeeklyBalance[],
  startingBalance: number,
  workSchedule: WorkSchedule,
  holidays: Holiday[]
): TripChecker => {
  const holidayInts = new Set(holidays.map((h) => parseDateToInteger(h.date)));
  const indexByWeekStart = new Map(weeks.map((w, i) => [w.weekStartDate, i]));

  // Lowest balance before week i (the starting balance counts), and from week i on
  const prefixMin: number[] = [];
  let running = startingBalance;
  for (const week of weeks) {
    prefixMin.push(running);
    running = Math.min(running, week.endingBalance);
  }
  const suffixMin: number[] = new Array(weeks.length + 1).fill(Infinity);
  for (let i = weeks.length - 1; i >= 0; i--) {
    suffixMin[i] = Math.min(weeks[i]!.endingBalance, suffixMin[i + 1]!);
  }

  return (start, end) => {
    const i0 = indexByWeekStart.get(formatDate(getWeekStart(start)));
    const lastWeek = weeks[weeks.length - 1];
    if (i0 === undefined || !lastWeek || formatDate(end) > lastWeek.weekEndDate) {
      return { canAfford: false, hours: 0, lowestBalance: -Infinity, lowestFromTrip: -Infinity, balanceAfter: 0 };
    }
    const endStr = formatDate(end);

    let lowestFromTrip = Infinity;
    let drop = 0;
    let hours = 0;
    let balanceAfter: number | null = null;

    for (let i = i0; i < weeks.length; i++) {
      const week = weeks[i]!;
      const weekStart = parseDate(week.weekStartDate);
      const weekEnd = parseDate(week.weekEndDate);
      let tripHours = 0;
      if (weekStart <= end && weekEnd >= start) {
        tripHours = calculateVacationHoursForRange(
          start > weekStart ? start : weekStart,
          end < weekEnd ? end : weekEnd,
          workSchedule,
          holidays,
          undefined,
          holidayInts
        );
        hours += tripHours;
      }

      const uncapped = week.endingBalance + week.forfeited;
      const newBalance = Math.min(MAX_VACATION_BALANCE, uncapped - drop - tripHours);
      drop = week.endingBalance - newBalance;
      lowestFromTrip = Math.min(lowestFromTrip, newBalance);
      if (balanceAfter === null && week.weekEndDate >= endStr) balanceAfter = newBalance;

      // Past the trip and fully absorbed: the rest is the baseline
      if (week.weekEndDate >= endStr && drop <= EPSILON) {
        lowestFromTrip = Math.min(lowestFromTrip, suffixMin[i + 1]!);
        break;
      }
    }

    const lowest = Math.min(prefixMin[i0]!, lowestFromTrip);
    return {
      canAfford: lowest >= -EPSILON,
      hours,
      lowestBalance: lowest,
      lowestFromTrip,
      balanceAfter: balanceAfter ?? lowestFromTrip,
    };
  };
};

/** The first vacation that overlaps [start, end], if any */
const findOverlap = (start: string, end: string, vacations: PlannedVacation[]) =>
  vacations.find((v) => v.startDate <= end && v.endDate >= start);

const isFreeDay = (date: Date, workSchedule: WorkSchedule, holidays: Holiday[]): boolean =>
  calculateVacationHoursForRange(date, date, workSchedule, holidays) === 0;

export interface TripOption extends TripCheck {
  startDate: string;
  endDate: string;
  /** Days off in a row, counting weekends, RDOs and holidays inside the trip */
  days: number;
}

const toOption = (start: Date, end: Date, check: TripCheck): TripOption => ({
  ...check,
  startDate: formatDate(start),
  endDate: formatDate(end),
  days: Math.round((end.getTime() - start.getTime()) / DAY_MS) + 1,
});

export type LongestTripResult =
  | { kind: 'found'; option: TripOption; limitedBy: 'balance' | 'next-vacation' | 'max-length' | 'forecast' }
  | { kind: 'overlap'; vacation: PlannedVacation }
  | { kind: 'cannot-afford' };

/**
 * The longest trip starting on `start` that stays affordable, doesn't run into
 * another vacation, and is at most `maxDays` long. Free days (weekends, RDOs,
 * holidays) right after the last day off are added on, since they cost nothing.
 */
export const findLongestTrip = (
  check: TripChecker,
  start: Date,
  options: {
    vacations: PlannedVacation[];
    workSchedule: WorkSchedule;
    holidays: Holiday[];
    forecastEnd: Date;
    maxDays?: number;
  }
): LongestTripResult => {
  const { vacations, workSchedule, holidays, forecastEnd, maxDays = 60 } = options;
  const startStr = formatDate(start);
  const overlap = findOverlap(startStr, startStr, vacations);
  if (overlap) return { kind: 'overlap', vacation: overlap };

  // Hard limits: the next vacation, the maximum length and the end of the forecast
  const next = vacations
    .filter((v) => v.startDate > startStr)
    .sort((a, b) => a.startDate.localeCompare(b.startDate))[0];
  let limit = addDays(start, maxDays - 1);
  let limitedBy: 'max-length' | 'next-vacation' | 'forecast' = 'max-length';
  if (next && addDays(parseDate(next.startDate), -1) < limit) {
    limit = addDays(parseDate(next.startDate), -1);
    limitedBy = 'next-vacation';
  }
  if (forecastEnd < limit) {
    limit = forecastEnd;
    limitedBy = 'forecast';
  }

  if (!check(start, start).canAfford) return { kind: 'cannot-afford' };

  // More days never cost fewer hours, so affordability only flips once: binary search
  const totalDays = Math.round((limit.getTime() - start.getTime()) / DAY_MS) + 1;
  let lo = 1; // known affordable length
  let hi = totalDays;
  if (check(start, limit).canAfford) {
    lo = totalDays;
  } else {
    while (hi - lo > 1) {
      const mid = Math.floor((lo + hi) / 2);
      if (check(start, addDays(start, mid - 1)).canAfford) lo = mid;
      else hi = mid;
    }
  }

  let end = addDays(start, lo - 1);
  const stoppedByBalance = lo < totalDays;
  // Free days after the last day off come at no cost (up to the next vacation)
  const freeLimit = next ? addDays(parseDate(next.startDate), -1) : forecastEnd;
  while (end < freeLimit && isFreeDay(addDays(end, 1), workSchedule, holidays)) {
    end = addDays(end, 1);
  }

  return {
    kind: 'found',
    option: toOption(start, end, check(start, end)),
    limitedBy: stoppedByBalance ? 'balance' : limitedBy,
  };
};

export type StartDay = 'any' | 'saturday' | 'monday';

/**
 * The earliest trip of `days` days off in a row, starting on or after `from`
 * (and ending by `latestEnd`, if given), that fits around other vacations and
 * keeps the balance from going negative anywhere in the forecast.
 */
export const findEarliestTrip = (
  check: TripChecker,
  options: {
    days: number;
    from: Date;
    latestEnd: Date;
    vacations: PlannedVacation[];
    startDay?: StartDay;
  }
): TripOption | null => {
  const { days, from, latestEnd, vacations, startDay = 'any' } = options;
  for (let start = from; addDays(start, days - 1) <= latestEnd; start = addDays(start, 1)) {
    if (startDay === 'saturday' && start.getDay() !== 6) continue;
    if (startDay === 'monday' && start.getDay() !== 1) continue;
    const end = addDays(start, days - 1);
    if (findOverlap(formatDate(start), formatDate(end), vacations)) continue;
    const result = check(start, end);
    if (result.canAfford) return toOption(start, end, result);
  }
  return null;
};

/** Hours a placeholder holds by default: about a week's worth (40h) per 7 days, on either schedule */
export const defaultHoursForDays = (days: number): number => Math.round((days * 40) / 7);
