import { ScheduleType, WeeklyBalance } from '../types';
import { formatDate, parseDate } from './dateUtils';

/** How far ahead the "use it or lose it" planner looks (matches the summary). */
export const CAP_LOOKAHEAD_MONTHS = 24;

export interface ForecastWindow {
  from: string; // YYYY-MM-DD, inclusive: weeks ending on/after this
  to: string; // YYYY-MM-DD, inclusive: weeks starting on/before this
}

/** Today through CAP_LOOKAHEAD_MONTHS ahead. */
export const getCapLookaheadWindow = (today: Date = new Date()): ForecastWindow => ({
  from: formatDate(today),
  to: formatDate(
    new Date(today.getFullYear(), today.getMonth() + CAP_LOOKAHEAD_MONTHS, today.getDate())
  ),
});

const inWindow = (week: WeeklyBalance, window: ForecastWindow): boolean =>
  week.weekEndDate >= window.from && week.weekStartDate <= window.to;

/** Total hours lost to the cap in the window. */
export const sumForfeitedHours = (weeks: WeeklyBalance[], window: ForecastWindow): number => {
  let total = 0;
  for (const week of weeks) {
    if (week.weekStartDate > window.to) break;
    if (inWindow(week, window)) total += week.forfeited;
  }
  return total;
};

export interface CapLoss {
  year: number;
  hoursLost: number;
  /** Weeks in the year that lose hours */
  lossWeeks: number;
  /** First week in the year that loses hours: vacation must be used by its end. */
  firstLossWeekStart: string;
  firstLossWeekEnd: string;
}

// The calendar shows each Mon–Sun week on its Saturday; group by that date's year
const saturdayYear = (weekEndDate: string): number => {
  const sunday = parseDate(weekEndDate);
  return new Date(sunday.getFullYear(), sunday.getMonth(), sunday.getDate() - 1).getFullYear();
};

// Ignore rounding dust from the weekly accrual math
const MIN_LOSS_HOURS = 0.05;

/**
 * Hours lost to the cap in the window, grouped by the year of each week's
 * Saturday (the day the calendar shows the week's balance on).
 *
 * Using N hours of vacation at any point before a year's first loss lowers
 * every later balance by N until the cap would have absorbed it, so taking
 * `hoursLost` before `firstLossWeekEnd` keeps exactly that year's losses —
 * and the years are independent of each other.
 */
export const findCapLosses = (weeks: WeeklyBalance[], window: ForecastWindow): CapLoss[] => {
  const byYear = new Map<number, CapLoss>();
  for (const week of weeks) {
    if (week.weekStartDate > window.to) break;
    if (!inWindow(week, window) || week.forfeited <= 0) continue;
    const year = saturdayYear(week.weekEndDate);
    const entry = byYear.get(year);
    if (entry) {
      entry.hoursLost += week.forfeited;
      entry.lossWeeks += 1;
    } else {
      byYear.set(year, {
        year,
        hoursLost: week.forfeited,
        lossWeeks: 1,
        firstLossWeekStart: week.weekStartDate,
        firstLossWeekEnd: week.weekEndDate,
      });
    }
  }
  return [...byYear.values()].filter((loss) => loss.hoursLost >= MIN_LOSS_HOURS);
};

/** Rough number of workdays of vacation that covers `hours`. */
export const hoursToWorkdays = (hours: number, scheduleType: ScheduleType): number =>
  Math.max(1, Math.ceil(hours / (scheduleType === '9/80' ? 9 : 8) - 1e-9));

/** Approximate workdays from `from` through `to` (weekdays; 9/80 loses every other Friday). */
export const workdaysBetween = (from: Date, to: Date, scheduleType: ScheduleType): number => {
  const days = Math.round((to.getTime() - from.getTime()) / 86_400_000) + 1;
  if (days <= 0) return 0;
  const weekdays = (days / 7) * 5;
  return Math.floor(scheduleType === '9/80' ? weekdays * 0.9 : weekdays);
};
