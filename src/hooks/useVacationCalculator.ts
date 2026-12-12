import { useCallback, useMemo } from 'react';
import {
  UserProfile,
  PlannedVacation,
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
  isValidHolidayArray
} from '../utils/validation';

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
      holidays
    );
  }, [userProfile, forecastPeriod, plannedVacations, holidays]);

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

  // Project the forecast with a candidate vacation included (replacing
  // excludeVacationId when editing). Runs the same weekly engine as the
  // calendar, so the preview always matches the displayed balances.
  //
  // Affordability means the projected balance never dips below zero anywhere in
  // the forecast with the candidate vacation included — checking only the
  // candidate's end date would let it silently push a later planned vacation
  // negative.
  const previewVacation = useCallback((
    vacation: Omit<PlannedVacation, 'id'> & { id?: string },
    excludeVacationId?: string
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
      holidays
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
  }, [userProfile, plannedVacations, forecastPeriod, holidays, baselineForfeited]);

  // Validation helper - check if a vacation can be afforded
  // If excludeVacationId is provided, that vacation is excluded from the calculation
  // (useful when editing an existing vacation)
  const canAffordVacation = useCallback((
    vacation: Omit<PlannedVacation, 'id'> & { id?: string },
    excludeVacationId?: string
  ): { canAfford: boolean; projectedBalance: number; capHoursSaved: number } => {
    const { canAfford, lowestBalance, capHoursSaved } = previewVacation(vacation, excludeVacationId);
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
    holidays,
    setHolidays,
    weeklyBalances,
    annualSummaries,
    forecastPeriod,
    canAffordVacation,
    previewVacation,
  };
};
