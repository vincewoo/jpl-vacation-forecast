import { useCallback, useMemo } from 'react';
import {
  Holiday,
  PlaceholderTrip,
  PlannedVacation,
  UserProfile,
  VacationPlan,
  VacationPlansState,
  WeeklyBalance,
} from '../types';
import { calculateWeeklyBalances } from '../utils/balanceCalculator';
import { isValidPlansStateOrNull, MAX_PLANS, MAX_PLAN_NAME_LENGTH } from '../utils/validation';
import { useLocalStorage } from './useLocalStorage';

export const PLANS_STORAGE_KEY = 'jpl-vacation-plans';
const DEFAULT_PLAN_ID = 'default';
const DEFAULT_PLAN_NAME = 'My plan';

/** Before anyone creates a second plan, there's one implicit, unsaved plan */
const implicitState = (): VacationPlansState => ({
  activePlanId: DEFAULT_PLAN_ID,
  plans: [{ id: DEFAULT_PLAN_ID, name: DEFAULT_PLAN_NAME, vacations: [] }],
});

export interface PlanForecast {
  id: string;
  name: string;
  /** Position in the plan list; picks the plan's color so it never changes on switch */
  slot: number;
  isActive: boolean;
  weeklyBalances: WeeklyBalance[];
}

interface UseVacationPlansArgs {
  plannedVacations: PlannedVacation[];
  replacePlannedVacations: (vacations: PlannedVacation[]) => void;
  placeholders: PlaceholderTrip[];
  replacePlaceholders: (placeholders: PlaceholderTrip[]) => void;
  userProfile: UserProfile | null;
  holidays: Holiday[];
  forecastPeriod: { startDate: Date; endDate: Date };
  weeklyBalances: WeeklyBalance[];
}

export const cleanPlanName = (name: string): string =>
  name.trim().replace(/\s+/g, ' ').slice(0, MAX_PLAN_NAME_LENGTH);

/**
 * What-if plans. The active plan's vacations are the regular planned
 * vacations (same storage key as before plans existed), so everything else in
 * the app keeps working on "the current plan". The other plans' vacations are
 * kept in PLANS_STORAGE_KEY and swapped in on switch.
 */
export const useVacationPlans = ({
  plannedVacations,
  replacePlannedVacations,
  placeholders,
  replacePlaceholders,
  userProfile,
  holidays,
  forecastPeriod,
  weeklyBalances,
}: UseVacationPlansArgs) => {
  const [storedState, setStoredState] = useLocalStorage<VacationPlansState | null>(
    PLANS_STORAGE_KEY,
    null,
    isValidPlansStateOrNull
  );
  const state = storedState ?? implicitState();

  // Plans with the active one's vacations and placeholders filled in from the live lists
  const plans: VacationPlan[] = useMemo(
    () =>
      state.plans.map((plan) =>
        plan.id === state.activePlanId ? { ...plan, vacations: plannedVacations, placeholders } : plan
      ),
    [state, plannedVacations, placeholders]
  );
  const activePlan = plans.find((p) => p.id === state.activePlanId) ?? plans[0]!;

  /** Store the live vacations into the active plan, and make `targetId` active */
  const switchPlan = useCallback(
    (targetId: string) => {
      if (targetId === state.activePlanId) return;
      const target = state.plans.find((p) => p.id === targetId);
      if (!target) return;
      setStoredState({
        activePlanId: targetId,
        plans: state.plans.map((p) => {
          if (p.id === state.activePlanId) return { ...p, vacations: plannedVacations, placeholders };
          if (p.id === targetId) return { ...p, vacations: [], placeholders: [] };
          return p;
        }),
      });
      replacePlannedVacations(target.vacations);
      replacePlaceholders(target.placeholders ?? []);
    },
    [state, plannedVacations, placeholders, setStoredState, replacePlannedVacations, replacePlaceholders]
  );

  /** Add a plan (a copy of the current one, or empty) and switch to it */
  const createPlan = useCallback(
    (name: string, copyCurrent: boolean) => {
      if (state.plans.length >= MAX_PLANS) return;
      const newPlan: VacationPlan = {
        id: crypto.randomUUID(),
        name: cleanPlanName(name) || `Plan ${state.plans.length + 1}`,
        vacations: [],
        placeholders: [],
      };
      setStoredState({
        activePlanId: newPlan.id,
        plans: [
          ...state.plans.map((p) =>
            p.id === state.activePlanId ? { ...p, vacations: plannedVacations, placeholders } : p
          ),
          newPlan,
        ],
      });
      // A copy keeps the vacation ids, so exported calendar events stay the same events
      replacePlannedVacations(copyCurrent ? plannedVacations.map((v) => ({ ...v })) : []);
      replacePlaceholders(copyCurrent ? placeholders.map((p) => ({ ...p })) : []);
    },
    [state, plannedVacations, placeholders, setStoredState, replacePlannedVacations, replacePlaceholders]
  );

  const renamePlan = useCallback(
    (id: string, name: string) => {
      const clean = cleanPlanName(name);
      if (!clean) return;
      setStoredState({
        ...state,
        plans: state.plans.map((p) => (p.id === id ? { ...p, name: clean } : p)),
      });
    },
    [state, setStoredState]
  );

  /** Delete a plan; deleting the active plan switches to the first remaining one */
  const deletePlan = useCallback(
    (id: string) => {
      if (state.plans.length <= 1) return;
      const remaining = state.plans.filter((p) => p.id !== id);
      if (id !== state.activePlanId) {
        setStoredState({ ...state, plans: remaining });
        return;
      }
      const next = remaining[0]!;
      setStoredState({
        activePlanId: next.id,
        plans: remaining.map((p) => (p.id === next.id ? { ...p, vacations: [], placeholders: [] } : p)),
      });
      replacePlannedVacations(next.vacations);
      replacePlaceholders(next.placeholders ?? []);
    },
    [state, setStoredState, replacePlannedVacations, replacePlaceholders]
  );

  // Balance forecast for every plan, for the chart's comparison view
  const planForecasts: PlanForecast[] = useMemo(() => {
    if (!userProfile || plans.length < 2) return [];
    return plans.map((plan, slot) => ({
      id: plan.id,
      name: plan.name,
      slot,
      isActive: plan.id === activePlan.id,
      weeklyBalances:
        plan.id === activePlan.id
          ? weeklyBalances
          : calculateWeeklyBalances(
              userProfile,
              forecastPeriod.startDate,
              forecastPeriod.endDate,
              plan.vacations,
              holidays,
              undefined,
              plan.placeholders ?? []
            ),
    }));
  }, [plans, activePlan.id, userProfile, forecastPeriod, holidays, weeklyBalances]);

  return {
    plans,
    activePlan,
    canCreatePlan: plans.length < MAX_PLANS,
    switchPlan,
    createPlan,
    renamePlan,
    deletePlan,
    planForecasts,
  };
};
