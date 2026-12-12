// Schedule Types
export type ScheduleType = '5/40' | '9/80';

export interface WorkSchedule {
  type: ScheduleType;
}

// User Profile
export interface UserProfile {
  startDate: string; // ISO date string for serialization
  currentBalance: number; // in hours
  balanceAsOfDate: string; // ISO date string - when the current balance was taken (should be start of a week)
  workSchedule: WorkSchedule;
  personalDayUsedInStartYear?: boolean; // Whether personal day was used before/at balanceAsOfDate
}

// Accrual Information
export interface AccrualRate {
  yearsOfService: number;
  hoursPerMonth: number;
}

// Holiday Entry (from JSON configuration)
export interface HolidayEntry {
  name: string;
  date: string; // ISO date string
  type?: 'federal' | 'jpl' | 'other';
  notes?: string;
  /**
   * Filter holidays by work schedule type.
   * - 'All': Available to both 5/40 and 9/80 employees (default if not specified)
   * - '5/40-only': Only for 5/40 employees
   * - '9/80-only': Only for 9/80 employees
   */
  scheduleFilter?: 'All' | '5/40-only' | '9/80-only';
}

// Holiday Data Structure (from JSON file)
export interface HolidayData {
  version: string;
  lastUpdated: string;
  holidays: {
    [year: string]: HolidayEntry[];
  };
}

// Holiday (enriched with hours for use in application)
export interface Holiday {
  name: string;
  date: string; // ISO date string for serialization
  hours: number; // Hours for this holiday (typically 8 or 9 depending on schedule)
}

// Planned Vacation
export interface PlannedVacation {
  id: string;
  startDate: string; // ISO date string for serialization
  endDate: string; // ISO date string for serialization
  description?: string;
  personalDayUsed?: boolean; // Whether the 8-hour personal day is applied to this vacation
  // Note: hours are calculated dynamically based on work schedule and holidays
}

/**
 * Time held for a trip without fixed dates ("a week sometime in summer").
 * The forecast takes its hours at the start of the window (or the balance
 * date, if later): the earliest it could happen, so the budget is safe
 * wherever in the window it ends up.
 */
export interface PlaceholderTrip {
  id: string;
  windowStart: string; // ISO date: earliest the trip could start
  windowEnd: string; // ISO date: latest the trip could end
  days: number; // Days off in a row (calendar days), used to find dates
  hours: number; // Vacation hours held in the forecast
  description?: string;
}

/**
 * A named set of planned vacations ("what-if" plan). The active plan's
 * vacations live in the regular planned-vacations storage key, so its
 * `vacations` here is left empty while it's active.
 */
export interface VacationPlan {
  id: string;
  name: string;
  vacations: PlannedVacation[];
  /** Placeholder trips; like vacations, the active plan's live in their own key */
  placeholders?: PlaceholderTrip[];
}

export interface VacationPlansState {
  activePlanId: string;
  plans: VacationPlan[];
}

// Weekly Balance Record
export interface WeeklyBalance {
  weekStartDate: string; // ISO date string for serialization
  weekEndDate: string; // ISO date string for serialization
  startingBalance: number;
  accrued: number;
  used: number;
  endingBalance: number;
  forfeited: number; // Hours lost to the 320h cap this week (0 when under the cap)
  held: number; // Hours held for placeholder trips this week (not included in `used`)
  heldTrips: PlaceholderTrip[]; // Placeholder trips whose hours are held this week
  plannedVacations: PlannedVacation[];
  holidays: Holiday[];
  rdoDays: string[]; // ISO date strings for 9/80 schedules
}

// Annual Summary
export interface AnnualSummary {
  year: number;
  startingBalance: number;
  totalAccrued: number;
  totalUsed: number;
  endingBalance: number;
  totalPlannedVacations: number;
  totalHolidayHours: number;
}

// Day Type for Calendar Visualization
export enum DayType {
  REGULAR = 'regular',
  RDO = 'rdo',
  HOLIDAY = 'holiday',
  PLANNED_VACATION = 'planned_vacation',
  WEEKEND = 'weekend'
}

export interface CalendarDay {
  date: Date;
  types: DayType[];
  hours?: number; // Work hours for this day
  vacationHours?: number; // Vacation hours used
}

export interface CalendarDayInfo extends CalendarDay {
  balance?: number; // Only for Saturdays - ending balance of the Mon–Sun week that ends the next day
  accrualRate?: number; // Only for Saturdays - hours accrued that week
  balanceWeekStartDate?: string; // Only for Saturdays - Monday of the week the balance belongs to
  balanceWeekEndDate?: string; // Only for Saturdays - Sunday of the week the balance belongs to
  isInVacation?: boolean;
  vacationId?: string; // For clicking to edit
  vacationDescription?: string; // Shown as a label on the vacation band
  isHoliday?: boolean;
  holidayName?: string;
  isRDO?: boolean;
  isPersonalDayStart?: boolean; // If this day is the start of a vacation using the personal day
}

// Result of projecting the forecast with a candidate vacation included
export interface VacationPreview {
  canAfford: boolean; // Balance never drops below zero anywhere in the forecast
  lowestBalance: number; // Lowest weekly ending balance across the forecast
  lowestBalanceWeekEnd: string | null; // Week (Sunday) of the lowest balance; null if it's the starting balance
  balanceAfter: number; // Ending balance of the week the vacation ends in
  capHoursSaved: number; // Hours the vacation keeps from being lost to the cap in the next 2 years
}
