import { useCallback, useMemo } from 'react';
import {
  UserProfile,
  PlannedVacation,
  PlaceholderTrip,
  VacationPreview,
  Holiday,
  WeeklyBalance,
  AnnualSummary
} from '../types';
import { calculateWeeklyBalances, calculateAnnualSummary } from '../utils/balanceCalculator';
import { parseDate } from '../utils/dateUtils';
import { getCapLookaheadWindow, sumForfeitedHours } from '../utils/capPlanner';
import { useLocalStorage } from './useLocalStorage';
import {
  isValidUserProfile,
  isValidPlannedVacationArray,
  isValidHolidayArray,
  isValidPlaceholderTripArray
} from '../utils/validation';

export const PLACEHOLDERS_STORAGE_KEY = 'jpl-vacation-placeholders';

// Validator for user profile (handles null as valid initial state)
const isValidUserProfileOrNull = (data: unknown): boolean => {
  return data === null || isValidUserProfile(data);
};

export const useVacationCalculator = () => {
  const [userProfile, setUserProfile] = useLocalStorage<UserProfile | null>(
    'jpl-vacation-user-profile',
    null,
    isValidUserProfileOrNull
  );

  const [plannedVacations, setPlannedVacations] = useLocalStorage<PlannedVacation[]>(
    'jpl-vacation-planned-vacations',
    [],
    isValidPlannedVacationArray
  );

  // Placeholder trips of the active plan (other plans' live in the plans key)
  const [placeholders, setPlaceholders] = useLocalStorage<PlaceholderTrip[]>(
    PLACEHOLDERS_STORAGE_KEY,
    [],
    isValidPlaceholderTripArray
  );

  const [holidays, setHolidays] = useLocalStorage<Holiday[]>(
    'jpl-vacation-holidays',
    [],
    isValidHolidayArray
  );

  // Calculate start and end dates for the forecast period
  const forecastPeriod = useMemo(() => {
    if (!userProfile) {
      const today = new Date();
      return {
        startDate: new Date(today.getFullYear(), 0, 1),
        endDate: new Date(today.getFullYear() + 1, 11, 31)
      };
    }

    // Start from the balanceAsOfDate and forecast for 10 years
    const startDate = parseDate(userProfile.balanceAsOfDate);
    const endDate = new Date(startDate.getFullYear() + 10, 11, 31); // End of year, 10 years from start
    return { startDate, endDate };
  }, [userProfile]);

  // Calculate weekly balances
  const weeklyBalances = useMemo<WeeklyBalance[]>(() => {
    if (!userProfile) return [];

    return calculateWeeklyBalances(
      userProfile,
      forecastPeriod.startDate,
      forecastPeriod.endDate,
      plannedVacations,
      holidays,
      undefined,
      placeholders
    );
  }, [userProfile, forecastPeriod, plannedVacations, holidays, placeholders]);

  // Hours the current plan loses to the 320h cap over the planner's lookahead
  // window; previews compare against this to say how much a trip keeps
  const baselineForfeited = useMemo(
    () => sumForfeitedHours(weeklyBalances, getCapLookaheadWindow()),
    [weeklyBalances]
  );

  // Calculate annual summaries
  const annualSummaries = useMemo<AnnualSummary[]>(() => {
    if (weeklyBalances.length === 0) return [];

    const currentYear = new Date().getFullYear();
    return [
      calculateAnnualSummary(weeklyBalances, currentYear),
      calculateAnnualSummary(weeklyBalances, currentYear + 1),
    ];
  }, [weeklyBalances]);

  // CRUD operations for planned vacations
  // Functional updates so rapid successive changes (e.g. an incoming cloud-sync
  // update racing a local edit) can't overwrite each other via stale closures.
  const addPlannedVacation = (vacation: Omit<PlannedVacation, 'id'>) => {
    const newVacation: PlannedVacation = {
      ...vacation,
      id: crypto.randomUUID(),
    };
    setPlannedVacations(prev => [...prev, newVacation]);
  };

  const updatePlannedVacation = (id: string, updates: Partial<PlannedVacation>) => {
    setPlannedVacations(prev =>
      prev.map(v => (v.id === id ? { ...v, ...updates } : v))
    );
  };

  const deletePlannedVacation = (id: string) => {
    setPlannedVacations(prev => prev.filter(v => v.id !== id));
  };

  // Put back a deleted vacation with its original id (used by "Undo")
  // Swap in a whole list (switching what-if plans)
  const replacePlannedVacations = useCallback(
    (vacations: PlannedVacation[]) => setPlannedVacations(vacations),
    [setPlannedVacations]
  );

  const restorePlannedVacation = (vacation: PlannedVacation) => {
    setPlannedVacations(prev =>
      prev.some(v => v.id === vacation.id) ? prev : [...prev, vacation]
    );
  };

  const addPlaceholder = (placeholder: Omit<PlaceholderTrip, 'id'>) => {
    setPlaceholders(prev => [...prev, { ...placeholder, id: crypto.randomUUID() }]);
  };

  const updatePlaceholder = (id: string, updates: Partial<PlaceholderTrip>) => {
    setPlaceholders(prev => prev.map(p => (p.id === id ? { ...p, ...updates, id } : p)));
  };

  const deletePlaceholder = (id: string) => {
    setPlaceholders(prev => prev.filter(p => p.id !== id));
  };

  const replacePlaceholders = useCallback(
    (list: PlaceholderTrip[]) => setPlaceholders(list),
    [setPlaceholders]
  );

  // Project the forecast with a candidate vacation included (replacing
  // excludeVacationId when editing, and dropping excludePlaceholderId when the
  // candidate books a placeholder trip). Runs the same weekly engine as the
  // calendar, so the preview always matches the displayed balances.
  //
  // Affordability means the projected balance never dips below zero anywhere in
  // the forecast with the candidate vacation included — checking only the
  // candidate's end date would let it silently push a later planned vacation
  // negative.
  const previewVacation = useCallback((
    vacation: Omit<PlannedVacation, 'id'> & { id?: string },
    excludeVacationId?: string,
    excludePlaceholderId?: string
  ): VacationPreview => {
    if (!userProfile) {
      return { canAfford: false, lowestBalance: 0, lowestBalanceWeekEnd: null, balanceAfter: 0, capHoursSaved: 0 };
    }

    const filteredVacations = excludeVacationId
      ? plannedVacations.filter(v => v.id !== excludeVacationId)
      : plannedVacations;

    const weeks = calculateWeeklyBalances(
      userProfile,
      forecastPeriod.startDate,
      forecastPeriod.endDate,
      [...filteredVacations, { ...vacation, id: vacation.id || 'temp' }],
      holidays,
      undefined,
      excludePlaceholderId ? placeholders.filter(p => p.id !== excludePlaceholderId) : placeholders
    );

    let lowestBalance = userProfile.currentBalance;
    let lowestBalanceWeekEnd: string | null = null;
    let balanceAfter: number | null = null;
    for (const week of weeks) {
      if (week.endingBalance < lowestBalance) {
        lowestBalance = week.endingBalance;
        lowestBalanceWeekEnd = week.weekEndDate;
      }
      if (balanceAfter === null && week.weekEndDate >= vacation.endDate) {
        balanceAfter = week.endingBalance;
      }
    }

    // When editing, the baseline includes the trip's current dates
    const capHoursSaved = Math.max(
      0,
      baselineForfeited - sumForfeitedHours(weeks, getCapLookaheadWindow())
    );

    return {
      canAfford: lowestBalance >= 0,
      lowestBalance,
      lowestBalanceWeekEnd,
      balanceAfter: balanceAfter ?? userProfile.currentBalance,
      capHoursSaved,
    };
  }, [userProfile, plannedVacations, forecastPeriod, holidays, placeholders, baselineForfeited]);

  // Lowest balance with a placeholder trip added (or changed, when editing)
  const previewPlaceholder = useCallback((
    candidate: Omit<PlaceholderTrip, 'id'>,
    excludePlaceholderId?: string
  ): { canAfford: boolean; lowestBalance: number; lowestBalanceWeekEnd: string | null } => {
    if (!userProfile) return { canAfford: false, lowestBalance: 0, lowestBalanceWeekEnd: null };
    const weeks = calculateWeeklyBalances(
      userProfile,
      forecastPeriod.startDate,
      forecastPeriod.endDate,
      plannedVacations,
      holidays,
      undefined,
      [...placeholders.filter(p => p.id !== excludePlaceholderId), { ...candidate, id: 'temp' }]
    );
    let lowestBalance = userProfile.currentBalance;
    let lowestBalanceWeekEnd: string | null = null;
    for (const week of weeks) {
      if (week.endingBalance < lowestBalance) {
        lowestBalance = week.endingBalance;
        lowestBalanceWeekEnd = week.weekEndDate;
      }
    }
    return { canAfford: lowestBalance >= 0, lowestBalance, lowestBalanceWeekEnd };
  }, [userProfile, forecastPeriod, plannedVacations, holidays, placeholders]);

  // Validation helper - check if a vacation can be afforded
  // If excludeVacationId is provided, that vacation is excluded from the calculation
  // (useful when editing an existing vacation)
  const canAffordVacation = useCallback((
    vacation: Omit<PlannedVacation, 'id'> & { id?: string },
    excludeVacationId?: string,
    excludePlaceholderId?: string
  ): { canAfford: boolean; projectedBalance: number; capHoursSaved: number } => {
    const { canAfford, lowestBalance, capHoursSaved } = previewVacation(
      vacation,
      excludeVacationId,
      excludePlaceholderId
    );
    return { canAfford, projectedBalance: lowestBalance, capHoursSaved };
  }, [previewVacation]);

  return {
    userProfile,
    setUserProfile,
    plannedVacations,
    addPlannedVacation,
    updatePlannedVacation,
    deletePlannedVacation,
    restorePlannedVacation,
    replacePlannedVacations,
    placeholders,
    addPlaceholder,
    updatePlaceholder,
    deletePlaceholder,
    replacePlaceholders,
    holidays,
    setHolidays,
    weeklyBalances,
    annualSummaries,
    forecastPeriod,
    canAffordVacation,
    previewVacation,
    previewPlaceholder,
  };
};
