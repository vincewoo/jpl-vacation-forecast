import { WorkSchedule, Holiday, PlannedVacation } from '../types';
import { parseDate, formatDate, dateToInteger, parseDateToInteger } from './dateUtils';
import { isWeekend, isRDO, calculateVacationHoursForRange } from './workScheduleUtils';

export interface VacationRecommendation {
  id: string;
  startDate: string;
  endDate: string;
  totalDays: number;
  vacationHours: number;
  efficiency: number; // days off per vacation hour
  score: number; // composite score for ranking
  isBracketed: boolean; // whether vacation is bracketed by free days
  context: string; // Human-readable explanation
  freeDays: {
    weekends: number;
    holidays: number;
    rdos: number;
  };
}

/**
 * Shared per-run lookups. Built once per generateVacationRecommendations call
 * so the thousands of candidate evaluations do O(1) holiday lookups instead of
 * scanning the holiday array and re-formatting dates.
 */
interface RecommenderContext {
  workSchedule: WorkSchedule;
  holidayInts: Set<number>; // YYYYMMDD integers
  holidayNameByInt: Map<number, string>;
  today: Date;
}

const buildContext = (workSchedule: WorkSchedule, holidays: Holiday[]): RecommenderContext => {
  const holidayInts = new Set<number>();
  const holidayNameByInt = new Map<number, string>();
  for (const h of holidays) {
    const key = parseDateToInteger(h.date);
    holidayInts.add(key);
    holidayNameByInt.set(key, h.name);
  }
  return { workSchedule, holidayInts, holidayNameByInt, today: new Date() };
};

/**
 * Check if a day is a free day (weekend, RDO, or holiday)
 */
const isFreeDayOrHoliday = (date: Date, ctx: RecommenderContext): boolean => {
  if (isWeekend(date)) return true;
  if (isRDO(date, ctx.workSchedule)) return true;
  return ctx.holidayInts.has(dateToInteger(date));
};

/**
 * Check if a vacation is "bracketed" (starts on free day after workday, ends on free day before workday)
 */
const isBracketedVacation = (
  startDate: Date,
  endDate: Date,
  ctx: RecommenderContext
): boolean => {
  // Check if start date is a free day with a workday before it
  const dayBeforeStart = new Date(startDate);
  dayBeforeStart.setDate(dayBeforeStart.getDate() - 1);
  const startsOnFreeDayAfterWorkday = isFreeDayOrHoliday(startDate, ctx) &&
                                      !isFreeDayOrHoliday(dayBeforeStart, ctx);

  // Check if end date is a free day with a workday after it
  const dayAfterEnd = new Date(endDate);
  dayAfterEnd.setDate(dayAfterEnd.getDate() + 1);
  const endsOnFreeDayBeforeWorkday = isFreeDayOrHoliday(endDate, ctx) &&
                                     !isFreeDayOrHoliday(dayAfterEnd, ctx);

  return startsOnFreeDayAfterWorkday && endsOnFreeDayBeforeWorkday;
};

/**
 * Calculate composite score for ranking recommendations
 * Score = 50% efficiency + 25% bracketing bonus + 25% length bonus
 */
const calculateScore = (
  efficiency: number,
  isBracketed: boolean,
  totalDays: number,
  vacationHours: number
): number => {
  // Normalize efficiency to 0-100 scale
  // Cap efficiency at 5x for normalization (anything higher gets same treatment)
  // For zero-hour vacations, we already set efficiency to 999 or 10,
  // but we'll cap it here to prevent flooding the top results
  let normalizedEfficiency: number;
  if (vacationHours === 0) {
    // Zero-hour vacations get a good but not overwhelming efficiency score
    // 4+ days get 3.0 efficiency, 3 days get 1.5 efficiency for scoring purposes
    normalizedEfficiency = totalDays >= 4 ? 3.0 : 1.5;
  } else {
    normalizedEfficiency = Math.min(efficiency, 5.0);
  }
  const efficiencyScore = (normalizedEfficiency / 5.0) * 50; // 0-50 points

  // Bracketing bonus: 25 points if bracketed
  const bracketingScore = isBracketed ? 25 : 0;

  // Length bonus: normalize to 0-25 based on total days
  // Use logarithmic scale to reward longer trips but with diminishing returns
  // 3 days = ~10 points, 7 days = ~20 points, 14+ days = 25 points
  const lengthScore = Math.min((Math.log(totalDays) / Math.log(14)) * 25, 25);

  return efficiencyScore + bracketingScore + lengthScore;
};

/**
 * Count free days in a range
 */
const countFreeDays = (
  startDate: Date,
  endDate: Date,
  ctx: RecommenderContext
): { weekends: number; holidays: number; rdos: number } => {
  let weekends = 0;
  let holidayCount = 0;
  let rdos = 0;

  const date = new Date(startDate);
  while (date <= endDate) {
    if (isWeekend(date)) {
      weekends++;
    } else if (ctx.holidayInts.has(dateToInteger(date))) {
      holidayCount++;
    } else if (isRDO(date, ctx.workSchedule)) {
      rdos++;
    }
    date.setDate(date.getDate() + 1);
  }

  return { weekends, holidays: holidayCount, rdos };
};

/**
 * Generate context string explaining why this is a good vacation
 */
const generateContext = (
  startDate: Date,
  endDate: Date,
  freeDays: { weekends: number; holidays: number; rdos: number },
  ctx: RecommenderContext
): string => {
  const parts: string[] = [];

  // Check for holidays at boundaries
  const dayBefore = new Date(startDate);
  dayBefore.setDate(dayBefore.getDate() - 1);
  const dayAfter = new Date(endDate);
  dayAfter.setDate(dayAfter.getDate() + 1);

  const holidayBefore = ctx.holidayNameByInt.get(dateToInteger(dayBefore)) ?? null;
  const holidayAfter = ctx.holidayNameByInt.get(dateToInteger(dayAfter)) ?? null;
  const holidayOnStart = ctx.holidayNameByInt.get(dateToInteger(startDate)) ?? null;
  const holidayOnEnd = ctx.holidayNameByInt.get(dateToInteger(endDate)) ?? null;

  if (holidayBefore) {
    parts.push(`${holidayBefore} on ${formatDate(dayBefore)}`);
  }
  if (holidayAfter) {
    parts.push(`${holidayAfter} on ${formatDate(dayAfter)}`);
  }
  if (holidayOnStart && !holidayBefore) {
    parts.push(`starts on ${holidayOnStart}`);
  }
  if (holidayOnEnd && !holidayAfter) {
    parts.push(`ends on ${holidayOnEnd}`);
  }

  if (freeDays.weekends > 0) {
    parts.push(`includes ${freeDays.weekends} weekend day${freeDays.weekends > 1 ? 's' : ''}`);
  }
  if (freeDays.holidays > 0) {
    parts.push(`${freeDays.holidays} holiday${freeDays.holidays > 1 ? 's' : ''}`);
  }
  if (freeDays.rdos > 0) {
    parts.push(`${freeDays.rdos} RDO${freeDays.rdos > 1 ? 's' : ''}`);
  }

  return parts.length > 0
    ? parts.join(', ')
    : 'Extends weekend';
};

/**
 * Evaluate one candidate date range. Returns null if it doesn't meet the
 * minimum efficiency threshold.
 */
const buildRecommendation = (
  id: string,
  startDate: Date,
  endDate: Date,
  totalDays: number,
  ctx: RecommenderContext,
  minEfficiency: number
): VacationRecommendation | null => {
  const vacationHours = calculateVacationHoursForRange(
    startDate,
    endDate,
    ctx.workSchedule,
    [],
    undefined,
    ctx.holidayInts
  );

  // Calculate efficiency
  let efficiency: number;
  if (vacationHours === 0) {
    // All free days - infinitely efficient!
    // Only boost efficiency for 4+ day periods (e.g., long holiday weekends)
    // 3-day weekends are nice but shouldn't outrank efficient work-day vacations
    if (totalDays >= 4) {
      efficiency = 999;
    } else {
      // Short free periods get a good but not infinite efficiency
      efficiency = 10;
    }
  } else {
    // Calculate efficiency as: total days off / equivalent work days
    // Use standard work day hours (9 for 9/80, 8 for 5/40)
    // This properly accounts for non-RDO Fridays (8hrs) counting as 0.89 days on 9/80
    const standardHoursPerDay = ctx.workSchedule.type === '9/80' ? 9 : 8;
    const equivalentWorkDays = vacationHours / standardHoursPerDay;
    efficiency = totalDays / equivalentWorkDays;
  }

  if (efficiency < minEfficiency) return null;

  const freeDays = countFreeDays(startDate, endDate, ctx);
  const context = generateContext(startDate, endDate, freeDays, ctx);
  const isBracketed = isBracketedVacation(startDate, endDate, ctx);
  const score = calculateScore(efficiency, isBracketed, totalDays, vacationHours);

  return {
    id,
    startDate: formatDate(startDate),
    endDate: formatDate(endDate),
    totalDays,
    vacationHours,
    efficiency,
    score,
    isBracketed,
    context,
    freeDays
  };
};

/**
 * Find vacation opportunities around a specific anchor date (holiday, RDO, etc.)
 */
const findOpportunitiesAroundDate = (
  anchorDate: Date,
  ctx: RecommenderContext,
  minEfficiency: number = 1.0
): VacationRecommendation[] => {
  const recommendations: VacationRecommendation[] = [];
  const anchorKey = formatDate(anchorDate);

  // Try different vacation lengths: 1-14 days (supports up to ~2.5 week vacations)
  const maxWorkDays = 14;

  // Try extending before the anchor
  for (let daysBefore = 1; daysBefore <= maxWorkDays; daysBefore++) {
    const startDate = new Date(anchorDate);
    startDate.setDate(startDate.getDate() - daysBefore);

    // Skip if start date is in the past
    if (startDate < ctx.today) continue;

    const rec = buildRecommendation(
      `before-${anchorKey}-${daysBefore}`,
      startDate,
      anchorDate,
      daysBefore + 1,
      ctx,
      minEfficiency
    );
    if (rec) recommendations.push(rec);
  }

  // Try extending after the anchor
  for (let daysAfter = 1; daysAfter <= maxWorkDays; daysAfter++) {
    const endDate = new Date(anchorDate);
    endDate.setDate(endDate.getDate() + daysAfter);

    const rec = buildRecommendation(
      `after-${anchorKey}-${daysAfter}`,
      anchorDate,
      endDate,
      daysAfter + 1,
      ctx,
      minEfficiency
    );
    if (rec) recommendations.push(rec);
  }

  // Try wrapping around the anchor (before and after)
  // Allow up to 9 days on each side for ~2.5 week vacations (9 + 9 + 1 = 19 days max)
  for (let daysBefore = 1; daysBefore <= 9; daysBefore++) {
    const startDate = new Date(anchorDate);
    startDate.setDate(startDate.getDate() - daysBefore);

    // Skip if start date is in the past
    if (startDate < ctx.today) continue;

    for (let daysAfter = 1; daysAfter <= 9; daysAfter++) {
      const endDate = new Date(anchorDate);
      endDate.setDate(endDate.getDate() + daysAfter);

      const rec = buildRecommendation(
        `around-${anchorKey}-${daysBefore}-${daysAfter}`,
        startDate,
        endDate,
        daysBefore + daysAfter + 1,
        ctx,
        minEfficiency
      );
      if (rec) recommendations.push(rec);
    }
  }

  return recommendations;
};

/**
 * Find all RDO Fridays in a date range
 */
const findRDOsInRange = (
  startDate: Date,
  endDate: Date,
  workSchedule: WorkSchedule
): Date[] => {
  if (workSchedule.type !== '9/80') {
    return [];
  }

  const rdos: Date[] = [];
  const currentDate = new Date(startDate);

  while (currentDate <= endDate) {
    if (currentDate.getDay() === 5 && isRDO(currentDate, workSchedule)) {
      rdos.push(new Date(currentDate));
    }
    currentDate.setDate(currentDate.getDate() + 1);
  }

  return rdos;
};

/**
 * Generate vacation recommendations for a given time period
 *
 * @param workSchedule User's work schedule
 * @param holidays List of holidays
 * @param startDate Start of period to search (defaults to today)
 * @param endDate End of period to search (defaults to 1 year from now)
 * @param existingVacations Already planned vacations to avoid
 * @param maxRecommendations Maximum number of recommendations to return
 * @returns Top vacation recommendations sorted by composite score
 */
export const generateVacationRecommendations = (
  workSchedule: WorkSchedule,
  holidays: Holiday[],
  startDate: Date = new Date(),
  endDate: Date = new Date(new Date().setFullYear(new Date().getFullYear() + 1)),
  existingVacations: PlannedVacation[] = [],
  maxRecommendations: number = 10
): VacationRecommendation[] => {
  const ctx = buildContext(workSchedule, holidays);
  const allRecommendations: VacationRecommendation[] = [];

  // Find all anchor dates (holidays and RDOs)
  const anchorDates: Date[] = [];

  // Add holidays
  for (const holiday of holidays) {
    const holidayDate = parseDate(holiday.date);
    if (holidayDate >= startDate && holidayDate <= endDate) {
      anchorDates.push(holidayDate);
    }
  }

  // Add RDOs
  const rdos = findRDOsInRange(startDate, endDate, workSchedule);
  anchorDates.push(...rdos);

  // Add weekends (look for long weekends)
  const currentDate = new Date(startDate);
  while (currentDate <= endDate) {
    const day = currentDate.getDay();
    if (day === 5 || day === 1) { // Fridays and Mondays
      anchorDates.push(new Date(currentDate));
    }
    currentDate.setDate(currentDate.getDate() + 1);
  }

  // Find opportunities around each anchor
  for (const anchor of anchorDates) {
    const opportunities = findOpportunitiesAroundDate(
      anchor,
      ctx,
      1.5 // Minimum efficiency threshold: 1.5x value (e.g., 9 days off for 6 work days = 1.5x)
    );
    allRecommendations.push(...opportunities);
  }

  // Remove duplicates (same date range) - keep the one with highest score
  const uniqueRecommendations = new Map<string, VacationRecommendation>();
  for (const rec of allRecommendations) {
    const key = `${rec.startDate}-${rec.endDate}`;
    const existing = uniqueRecommendations.get(key);
    if (!existing || rec.score > existing.score) {
      uniqueRecommendations.set(key, rec);
    }
  }

  // Filter out recommendations that overlap with existing vacations
  const existingRanges = existingVacations.map(v => ({
    start: parseDate(v.startDate),
    end: parseDate(v.endDate)
  }));

  const nonOverlapping = Array.from(uniqueRecommendations.values()).filter(rec => {
    const recStart = parseDate(rec.startDate);
    const recEnd = parseDate(rec.endDate);

    return !existingRanges.some(existing => {
      // Check if ranges overlap
      return recStart <= existing.end && recEnd >= existing.start;
    });
  });

  // Sort by composite score (higher is better)
  const sorted = nonOverlapping.sort((a, b) => b.score - a.score);

  // Return top N
  return sorted.slice(0, maxRecommendations);
};
