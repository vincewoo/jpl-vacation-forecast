import {
  WeeklyBalance,
  PlannedVacation,
  Holiday,
  UserProfile,
  AnnualSummary,
  PlaceholderTrip
} from '../types';
import {
  getWeeksInRange,
  getWeekEnd,
  parseDate,
  formatDate
} from './dateUtils';
import { calculateAccrualForRange } from './accrualCalculator';
import { getRDODatesInRange, calculateVacationHoursForRange } from './workScheduleUtils';

// JPL vacation balance limits
export const MAX_VACATION_BALANCE = 320; // Maximum accrual cap in hours
export const BALANCE_WARNING_THRESHOLD = 280; // Warning threshold (approaching max) in hours
export const LOW_BALANCE_WARNING_THRESHOLD = 40; // Warning threshold (approaching zero) in hours

/**
 * Calculate weekly balances for a date range
 *
 * `clampEndDate` (optional) truncates the final week so accrual, vacation usage,
 * and the Personal Day rollover only count through that date. This lets
 * `calculateProjectedBalance` reuse this engine for mid-week targets without
 * over-accruing the rest of the week.
 *
 * `placeholders` hold hours for trips without fixed dates: each one's hours
 * come out in the week of its window start (or of the balance date, if that's
 * later; windows that ended before the balance date are ignored).
 */
export const calculateWeeklyBalances = (
  userProfile: UserProfile,
  startDate: Date,
  endDate: Date,
  plannedVacations: PlannedVacation[],
  holidays: Holiday[],
  clampEndDate?: Date,
  placeholders: PlaceholderTrip[] = []
): WeeklyBalance[] => {
  const weeks = getWeeksInRange(startDate, endDate);
  const balances: WeeklyBalance[] = [];
  let runningBalance = userProfile.currentBalance;
  const profileStartDate = parseDate(userProfile.startDate);
  const balanceAsOfDate = parseDate(userProfile.balanceAsOfDate);
  const balanceAsOfTs = balanceAsOfDate.getTime();

  // Pre-calculate holiday set for fast lookup in calculateVacationHoursForRange
  const holidayDatesSet = new Set(holidays.map(h => h.date));

  // Optimization: Pre-process holidays with timestamps to avoid repeated parsing in loop
  const processedHolidays = holidays.map(h => ({
    original: h,
    timestamp: parseDate(h.date).getTime()
  }));

  // Optimization: Pre-process vacations with timestamps to avoid repeated parsing in loop
  // remainingDeduction spreads the 8-hour Personal Day credit across however many
  // weeks it takes to consume it, so none of it is lost when a vacation starts on
  // a free day (weekend/RDO) and the first week has fewer than 8 vacation hours.
  const processedVacations = plannedVacations.map(v => ({
    original: v,
    start: parseDate(v.startDate),
    end: parseDate(v.endDate),
    startTimestamp: parseDate(v.startDate).getTime(),
    endTimestamp: parseDate(v.endDate).getTime(),
    startYear: parseDate(v.startDate).getFullYear(),
    remainingDeduction: v.personalDayUsed ? 8 : 0
  }));

  // When each placeholder's hours are held: its window start, or the balance date if later
  const processedPlaceholders = placeholders
    .map(p => {
      const windowStart = parseDate(p.windowStart);
      const chargeDate = windowStart < balanceAsOfDate ? balanceAsOfDate : windowStart;
      return { original: p, chargeTs: chargeDate.getTime(), windowEndTs: parseDate(p.windowEnd).getTime() };
    })
    .filter(p => p.chargeTs <= p.windowEndTs);

  // Identify years where the personal day was used
  const yearsWithPersonalDay = new Set(
    processedVacations
      .filter(v => v.original.personalDayUsed)
      .map(v => v.startYear)
  );

  // Add the start year if user indicated they used personal day before balance date
  if (userProfile.personalDayUsedInStartYear) {
    const balanceYear = parseDate(userProfile.balanceAsOfDate).getFullYear();
    yearsWithPersonalDay.add(balanceYear);
  }

  for (const weekStart of weeks) {
    const weekEnd = getWeekEnd(weekStart);
    const weekStartTs = weekStart.getTime();
    const weekEndTs = weekEnd.getTime();

    // Truncate the final week when a clamp date is provided (projection mode)
    const effectiveWeekEnd = clampEndDate && clampEndDate < weekEnd ? clampEndDate : weekEnd;

    // Calculate accrual for this week, but only if the week starts on or after the balanceAsOfDate
    // The balanceAsOfDate represents the starting balance at the beginning of that date
    let accrued = weekStart >= balanceAsOfDate
      ? calculateAccrualForRange(profileStartDate, weekStart, effectiveWeekEnd)
      : 0;

    // Year-end rollover of an unused Personal Day: credit 8 hours in the week
    // containing Dec 31. Only credit rollovers that happen on or after the
    // balanceAsOfDate — earlier ones are already reflected in currentBalance.
    const yearStart = weekStart.getFullYear();
    const dec31 = new Date(yearStart, 11, 31);
    if (
      dec31 >= weekStart &&
      dec31 <= effectiveWeekEnd &&
      dec31 >= balanceAsOfDate &&
      !yearsWithPersonalDay.has(yearStart)
    ) {
      accrued += 8;
    }

    // Find vacations in this week using numeric comparisons
    // Overlap logic: (StartA <= EndB) and (EndA >= StartB)
    const weekVacations = processedVacations.filter(vacation => {
      return (vacation.startTimestamp <= weekEndTs) && (vacation.endTimestamp >= weekStartTs);
    });

    // Find holidays in this week using numeric comparisons
    const weekHolidays = processedHolidays.filter(holiday =>
      holiday.timestamp >= weekStartTs && holiday.timestamp <= weekEndTs
    ).map(h => h.original);

    // Calculate RDO days for 9/80 schedules
    const rdoDays = userProfile.workSchedule.type === '9/80'
      ? getRDODatesInRange(weekStart, weekEnd)
      : [];

    // Calculate total hours used this week (dynamically calculated from vacation dates)
    const used = weekVacations.reduce((sum, v) => {
      const vacStart = v.start;
      const vacEnd = v.end;

      // Intersect the vacation with the current week, clipped to on/after the
      // balanceAsOfDate — days before it are already reflected in currentBalance.
      let effectiveStart = vacStart > weekStart ? vacStart : weekStart;
      if (effectiveStart.getTime() < balanceAsOfTs) {
        effectiveStart = balanceAsOfDate;
      }
      const effectiveEnd = vacEnd < effectiveWeekEnd ? vacEnd : effectiveWeekEnd;
      if (effectiveStart > effectiveEnd) return sum;

      const vacationHours = calculateVacationHoursForRange(
        effectiveStart,
        effectiveEnd,
        userProfile.workSchedule,
        holidays,
        holidayDatesSet
      );

      // Consume the vacation's Personal Day credit against this week's hours.
      // Weeks are processed chronologically, so this deducts 8 hours total per
      // vacation, starting with the first week that has vacation hours.
      const deduction = Math.min(v.remainingDeduction, vacationHours);
      v.remainingDeduction -= deduction;

      return sum + (vacationHours - deduction);
    }, 0);

    // Placeholder trips held this week (only through the clamp date)
    const effectiveWeekEndTs = effectiveWeekEnd.getTime();
    const heldTrips = processedPlaceholders
      .filter(p => p.chargeTs >= weekStartTs && p.chargeTs <= effectiveWeekEndTs)
      .map(p => p.original);
    const held = heldTrips.reduce((sum, p) => sum + p.hours, 0);

    // Calculate ending balance and cap at maximum
    const startingBalance = runningBalance;
    const uncappedEndingBalance = startingBalance + accrued - used - held;
    const endingBalance = Math.min(uncappedEndingBalance, MAX_VACATION_BALANCE);
    // Hours that would have been earned this week but don't fit under the cap
    const forfeited = Math.max(0, uncappedEndingBalance - MAX_VACATION_BALANCE);

    balances.push({
      weekStartDate: formatDate(weekStart),
      weekEndDate: formatDate(weekEnd),
      startingBalance,
      accrued,
      used,
      endingBalance,
      forfeited,
      held,
      heldTrips,
      plannedVacations: weekVacations.map(v => v.original),
      holidays: weekHolidays,
      rdoDays: rdoDays.map(formatDate),
    });

    runningBalance = endingBalance;
  }

  return balances;
};

/**
 * Calculate annual summary
 */
export const calculateAnnualSummary = (
  weeklyBalances: WeeklyBalance[],
  year: number
): AnnualSummary => {
  const yearBalances = weeklyBalances.filter(
    wb => parseDate(wb.weekStartDate).getFullYear() === year
  );

  if (yearBalances.length === 0) {
    return {
      year,
      startingBalance: 0,
      totalAccrued: 0,
      totalUsed: 0,
      endingBalance: 0,
      totalPlannedVacations: 0,
      totalHolidayHours: 0,
    };
  }

  const startingBalance = yearBalances[0]?.startingBalance ?? 0;
  const totalAccrued = yearBalances.reduce((sum, wb) => sum + wb.accrued, 0);
  const totalUsed = yearBalances.reduce((sum, wb) => sum + wb.used, 0);
  const endingBalance = yearBalances[yearBalances.length - 1]?.endingBalance ?? 0;

  const allVacations = new Set(
    yearBalances.flatMap(wb => wb.plannedVacations.map(pv => pv.id))
  );

  const totalHolidayHours = yearBalances.reduce(
    (sum, wb) => sum + wb.holidays.reduce((hSum, h) => hSum + h.hours, 0),
    0
  );

  return {
    year,
    startingBalance,
    totalAccrued,
    totalUsed,
    endingBalance,
    totalPlannedVacations: allVacations.size,
    totalHolidayHours,
  };
};

/**
 * Calculate projected balance at a future date
 * Useful for validation (checking if vacation can be afforded)
 *
 * Runs on the same weekly engine as the calendar so the projection agrees with
 * the displayed balances: the 320-hour cap, the Personal Day rollover, and
 * vacations in progress at the target date are all accounted for.
 */
export const calculateProjectedBalance = (
  userProfile: UserProfile,
  targetDate: Date,
  plannedVacations: PlannedVacation[],
  holidays: Holiday[] = [],
  placeholders: PlaceholderTrip[] = []
): number => {
  const balanceAsOfDate = parseDate(userProfile.balanceAsOfDate);

  if (targetDate < balanceAsOfDate) {
    return userProfile.currentBalance;
  }

  const balances = calculateWeeklyBalances(
    userProfile,
    balanceAsOfDate,
    targetDate,
    plannedVacations,
    holidays,
    targetDate,
    placeholders
  );

  return balances.length > 0
    ? balances[balances.length - 1]!.endingBalance
    : userProfile.currentBalance;
};

/**
 * Find the lowest projected weekly balance across a forecast window.
 * Used by affordability checks: a new vacation is only affordable if the
 * balance never dips below zero at any later point — not just at the
 * vacation's own end date (a later planned vacation could otherwise be
 * silently pushed negative).
 */
export const calculateMinimumProjectedBalance = (
  userProfile: UserProfile,
  startDate: Date,
  endDate: Date,
  plannedVacations: PlannedVacation[],
  holidays: Holiday[]
): number => {
  const balances = calculateWeeklyBalances(
    userProfile,
    startDate,
    endDate,
    plannedVacations,
    holidays
  );

  let minBalance = userProfile.currentBalance;
  for (const week of balances) {
    if (week.endingBalance < minBalance) {
      minBalance = week.endingBalance;
    }
  }
  return minBalance;
};
