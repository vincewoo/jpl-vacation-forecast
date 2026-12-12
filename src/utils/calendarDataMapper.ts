import {
  WeeklyBalance,
  PlannedVacation,
  Holiday,
  WorkSchedule,
  CalendarDayInfo,
  DayType
} from '../types';
import {
  parseDate,
  dateToInteger,
  parseDateToInteger
} from './dateUtils';
import { isWeekend, isRDO, getWorkHoursForDay, getVacationHours } from './workScheduleUtils';

/**
 * Maps weekly balances, vacations, and holidays to calendar day information
 * for rendering in the calendar view
 */
export const mapWeeklyBalancesToDays = (
  weeklyBalances: WeeklyBalance[],
  plannedVacations: PlannedVacation[],
  holidays: Holiday[],
  workSchedule: WorkSchedule,
  startDate: Date,
  endDate: Date
): Map<number, CalendarDayInfo> => {
  const dayMap = new Map<number, CalendarDayInfo>();

  // Optimize lookups
  // Use integer keys for O(1) lookups without string allocation
  const holidayMap = new Map<number, Holiday>();
  holidays.forEach(h => holidayMap.set(parseDateToInteger(h.date), h));

  // Weeks run Monday–Sunday, but the calendar grid is Sunday-first. Every
  // workday of a week (Mon–Fri) falls in the grid row that starts the day
  // before, so the week's balance is final by Saturday: show it on the
  // Saturday tile, at the end of the row it belongs to. Key by the Saturday
  // (week end minus one day).
  const weeklyBalanceMap = new Map<number, WeeklyBalance>();
  weeklyBalances.forEach(wb => {
    const saturday = parseDate(wb.weekEndDate);
    saturday.setDate(saturday.getDate() - 1);
    weeklyBalanceMap.set(dateToInteger(saturday), wb);
  });

  // Optimize vacation ranges
  // Store start/end as timestamps for fast comparison
  const processedVacations = plannedVacations.map(v => {
    const start = parseDate(v.startDate);

    // Pre-calculate total hours for the vacation once
    const totalHours = getVacationHours(v, workSchedule, holidays);

    return {
      original: v,
      start: start.getTime(),
      end: parseDate(v.endDate).getTime(),
      startDateKey: dateToInteger(start), // Pre-calculate for isPersonalDayStart check
      totalHours
    };
  });

  // Iterate through dates without creating intermediate array
  // Optimization: Use a while loop instead of getDatesInRange to avoid allocating
  // a large array of Date objects, reducing garbage collection pressure.
  const currentDate = new Date(startDate);

  while (currentDate <= endDate) {
    // Create new Date instance for the map value
    const date = new Date(currentDate);
    // Use integer key for map
    const dateKey = dateToInteger(date);
    const dateTime = date.getTime();
    const types: DayType[] = [];

    // Check if weekend
    if (isWeekend(date)) {
      types.push(DayType.WEEKEND);
    }

    // Check if RDO
    const isRDODay = isRDO(date, workSchedule);
    if (isRDODay) {
      types.push(DayType.RDO);
    }

    // Check if holiday
    const holiday = holidayMap.get(dateKey);
    if (holiday) {
      types.push(DayType.HOLIDAY);
    }

    // Check if in vacation
    const vacation = processedVacations.find(v => {
      return dateTime >= v.start && dateTime <= v.end;
    });

    if (vacation) {
      types.push(DayType.PLANNED_VACATION);
    }

    // Get balance and accrual rate on Saturday (end of the grid row; see above)
    let balance: number | undefined;
    let accrualRate: number | undefined;
    let balanceWeekStartDate: string | undefined;
    let balanceWeekEndDate: string | undefined;
    if (date.getDay() === 6) { // Saturday
      const weekBalance = weeklyBalanceMap.get(dateKey);
      balance = weekBalance?.endingBalance;
      accrualRate = weekBalance?.accrued;
      balanceWeekStartDate = weekBalance?.weekStartDate;
      balanceWeekEndDate = weekBalance?.weekEndDate;
    }

    dayMap.set(dateKey, {
      date,
      types,
      hours: getWorkHoursForDay(date, workSchedule),
      vacationHours: vacation ? vacation.totalHours : undefined,
      balance,
      accrualRate,
      balanceWeekStartDate,
      balanceWeekEndDate,
      isInVacation: !!vacation,
      vacationId: vacation?.original.id,
      vacationDescription: vacation?.original.description,
      isHoliday: !!holiday,
      holidayName: holiday?.name,
      isRDO: isRDODay,
      isPersonalDayStart: vacation?.original.personalDayUsed && vacation.startDateKey === dateKey,
    });

    // Move to next day
    currentDate.setDate(currentDate.getDate() + 1);
  }

  return dayMap;
};
