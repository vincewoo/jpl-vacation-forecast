import { UserProfile, PlannedVacation, Holiday, ScheduleType, VacationPlansState, PlaceholderTrip } from '../types';

export const MAX_DESCRIPTION_LENGTH = 500;
export const MAX_VACATION_BALANCE = 2000;
export const MAX_ID_LENGTH = 100;
export const MAX_DATE_LENGTH = 10;
export const MAX_NAME_LENGTH = 100;

type UnknownRecord = Record<string, unknown>;

/** Narrow an unknown value to a plain object whose fields can be inspected */
const isRecord = (data: unknown): data is UnknownRecord =>
  !!data && typeof data === 'object' && !Array.isArray(data);

const isShortString = (value: unknown, maxLength: number): value is string =>
  typeof value === 'string' && value.length <= maxLength;

/**
 * Type guard for UserProfile
 */
export const isValidUserProfile = (data: unknown): data is UserProfile => {
  if (!isRecord(data)) return false;

  // Check required fields
  if (!isShortString(data.startDate, MAX_DATE_LENGTH)) return false;
  if (typeof data.currentBalance !== 'number' || data.currentBalance > MAX_VACATION_BALANCE) return false;
  if (!isShortString(data.balanceAsOfDate, MAX_DATE_LENGTH)) return false;

  // Check workSchedule
  if (!isRecord(data.workSchedule)) return false;
  const validScheduleTypes: unknown[] = ['5/40', '9/80'] satisfies ScheduleType[];
  if (!validScheduleTypes.includes(data.workSchedule.type)) return false;

  // Optional fields check
  if (data.personalDayUsedInStartYear !== undefined && typeof data.personalDayUsedInStartYear !== 'boolean') return false;

  return true;
};

/**
 * Type guard for PlannedVacation
 */
export const isValidPlannedVacation = (data: unknown): data is PlannedVacation => {
  if (!isRecord(data)) return false;

  if (!isShortString(data.id, MAX_ID_LENGTH)) return false;
  if (!isShortString(data.startDate, MAX_DATE_LENGTH)) return false;
  if (!isShortString(data.endDate, MAX_DATE_LENGTH)) return false;

  // Logical check
  if (data.startDate > data.endDate) return false;

  // Optional fields
  if (data.description !== undefined && !isShortString(data.description, MAX_DESCRIPTION_LENGTH)) return false;
  if (data.personalDayUsed !== undefined && typeof data.personalDayUsed !== 'boolean') return false;

  return true;
};

/**
 * Type guard for PlannedVacation array
 */
export const isValidPlannedVacationArray = (data: unknown): data is PlannedVacation[] => {
  if (!Array.isArray(data)) return false;
  return data.every(isValidPlannedVacation);
};

export const MAX_PLACEHOLDER_DAYS = 90;
export const MAX_PLACEHOLDER_HOURS = 320;

/** Type guard for PlaceholderTrip */
export const isValidPlaceholderTrip = (data: unknown): data is PlaceholderTrip => {
  if (!isRecord(data)) return false;
  if (!isShortString(data.id, MAX_ID_LENGTH)) return false;
  if (!isShortString(data.windowStart, MAX_DATE_LENGTH)) return false;
  if (!isShortString(data.windowEnd, MAX_DATE_LENGTH)) return false;
  if (data.windowStart > data.windowEnd) return false;
  if (typeof data.days !== 'number' || !Number.isInteger(data.days) || data.days < 1 || data.days > MAX_PLACEHOLDER_DAYS) {
    return false;
  }
  if (typeof data.hours !== 'number' || !Number.isFinite(data.hours) || data.hours < 0 || data.hours > MAX_PLACEHOLDER_HOURS) {
    return false;
  }
  if (data.description !== undefined && !isShortString(data.description, MAX_DESCRIPTION_LENGTH)) return false;
  return true;
};

export const isValidPlaceholderTripArray = (data: unknown): data is PlaceholderTrip[] =>
  Array.isArray(data) && data.every(isValidPlaceholderTrip);

/**
 * Type guard for Holiday
 */
export const isValidHoliday = (data: unknown): data is Holiday => {
  if (!isRecord(data)) return false;

  if (!isShortString(data.name, MAX_NAME_LENGTH)) return false;
  if (!isShortString(data.date, MAX_DATE_LENGTH)) return false;
  if (typeof data.hours !== 'number' || data.hours < 0 || data.hours > 24) return false;

  return true;
};

/**
 * Type guard for Holiday array
 */
export const isValidHolidayArray = (data: unknown): data is Holiday[] => {
  if (!Array.isArray(data)) return false;
  return data.every(isValidHoliday);
};

export const MAX_PLANS = 3;
export const MAX_PLAN_NAME_LENGTH = 40;

/**
 * Type guard for the what-if plans state
 */
export const isValidPlansState = (data: unknown): data is VacationPlansState => {
  if (!isRecord(data)) return false;
  if (!isShortString(data.activePlanId, MAX_ID_LENGTH)) return false;
  const plans = data.plans;
  if (!Array.isArray(plans) || plans.length === 0 || plans.length > MAX_PLANS) return false;
  const validPlans = plans.every(
    (plan: unknown) =>
      isRecord(plan) &&
      isShortString(plan.id, MAX_ID_LENGTH) &&
      isShortString(plan.name, MAX_PLAN_NAME_LENGTH) &&
      isValidPlannedVacationArray(plan.vacations) &&
      (plan.placeholders === undefined || isValidPlaceholderTripArray(plan.placeholders))
  );
  return validPlans && plans.some((plan: UnknownRecord) => plan.id === data.activePlanId);
};

/** Null means "no plans saved yet" (a single implicit plan) */
export const isValidPlansStateOrNull = (data: unknown): boolean =>
  data === null || isValidPlansState(data);
