import React, { useEffect, useId, useRef, useState } from 'react';
import { Holiday, VacationPlan, WorkSchedule } from '../../types';
import { getVacationHours } from '../../utils/workScheduleUtils';
import { MAX_PLANS } from '../../utils/validation';
import ConfirmDialog from '../ConfirmDialog/ConfirmDialog';
import PlanNameDialog from './PlanNameDialog';
import {
  CheckIcon,
  ChevronDownIcon,
  CopyIcon,
  LayersIcon,
  PencilIcon,
  PlusIcon,
  TrashIcon,
} from '../Icons/Icons';
import './PlanSwitcher.css';

interface PlanSwitcherProps {
  plans: VacationPlan[];
  activePlanId: string;
  canCreatePlan: boolean;
  workSchedule: WorkSchedule;
  holidays: Holiday[];
  onSwitch: (id: string) => void;
  onCreate: (name: string, copyCurrent: boolean) => void;
  onRename: (id: string, name: string) => void;
  onDelete: (id: string) => void;
}

type Dialog =
  | { kind: 'create'; copyCurrent: boolean }
  | { kind: 'rename' }
  | { kind: 'delete' }
  | null;

const planSummary = (plan: VacationPlan, workSchedule: WorkSchedule, holidays: Holiday[]): string => {
  const trips = plan.vacations.length;
  if (trips === 0) return 'No trips';
  const hours = plan.vacations.reduce((sum, v) => {
    const raw = getVacationHours(v, workSchedule, holidays);
    return sum + (v.personalDayUsed ? Math.max(0, raw - 8) : raw);
  }, 0);
  return `${trips} ${trips === 1 ? 'trip' : 'trips'} · ${hours.toFixed(1)}h`;
};

/**
 * Picks the active what-if plan. Everything on the page (balances, calendar,
 * Top Picks, export) shows the active plan; the chart can compare them all.
 */
const PlanSwitcher: React.FC<PlanSwitcherProps> = ({
  plans,
  activePlanId,
  canCreatePlan,
  workSchedule,
  holidays,
  onSwitch,
  onCreate,
  onRename,
  onDelete,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [dialog, setDialog] = useState<Dialog>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const labelId = useId();
  const nameId = useId();

  const activeIndex = Math.max(0, plans.findIndex((p) => p.id === activePlanId));
  const activePlan = plans[activeIndex]!;
  const hasAlternatives = plans.length > 1;

  useEffect(() => {
    if (!isOpen) return;
    menuRef.current?.querySelector<HTMLButtonElement>('[role^="menuitem"]:not(:disabled)')?.focus();
    const handlePointerDown = (e: PointerEvent) => {
      if (!containerRef.current?.contains(e.target as Node)) setIsOpen(false);
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsOpen(false);
        triggerRef.current?.focus();
      }
      // Arrow keys move between menu items
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        const items = Array.from(
          menuRef.current?.querySelectorAll<HTMLButtonElement>('[role^="menuitem"]:not(:disabled)') ?? []
        );
        const current = items.indexOf(document.activeElement as HTMLButtonElement);
        const next = (current + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
        items[next]?.focus();
      }
    };
    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen]);

  const choose = (action: () => void) => () => {
    setIsOpen(false);
    action();
  };

  const closeDialog = () => setDialog(null);

  return (
    <div className="plan-switcher" ref={containerRef}>
      <span className="plan-switcher-label" id={labelId}>
        <LayersIcon />
        {hasAlternatives ? 'Showing plan' : 'Plan'}
      </span>
      <button
        ref={triggerRef}
        type="button"
        className="plan-switcher-trigger"
        aria-haspopup="menu"
        aria-expanded={isOpen}
        // Read as "Showing plan Japan", not just "Japan"
        aria-labelledby={`${labelId} ${nameId}`}
        onClick={() => setIsOpen((open) => !open)}
      >
        {hasAlternatives && <span className={`plan-dot slot-${activeIndex + 1}`} aria-hidden="true" />}
        <span className="plan-switcher-name" id={nameId}>
          {activePlan.name}
        </span>
        <ChevronDownIcon />
      </button>
      {!hasAlternatives && (
        <span className="plan-switcher-hint">Try a what-if plan without losing this one</span>
      )}

      {isOpen && (
        <div className="plan-menu" role="menu" ref={menuRef} aria-label="Vacation plans">
          <div className="plan-menu-section" role="group" aria-label="Switch plan">
            {plans.map((plan, index) => (
              <button
                key={plan.id}
                type="button"
                role="menuitemradio"
                aria-checked={plan.id === activePlanId}
                className="plan-menu-item"
                onClick={choose(() => onSwitch(plan.id))}
              >
                <span className={`plan-dot slot-${index + 1}`} aria-hidden="true" />
                <span className="plan-menu-text">
                  {plan.name}
                  <small>{planSummary(plan, workSchedule, holidays)}</small>
                </span>
                {plan.id === activePlanId && <CheckIcon className="icon plan-menu-check" />}
              </button>
            ))}
          </div>
          <div className="plan-menu-section" role="group" aria-label="Plan actions">
            <button
              type="button"
              role="menuitem"
              className="plan-menu-item"
              disabled={!canCreatePlan}
              onClick={choose(() => setDialog({ kind: 'create', copyCurrent: true }))}
            >
              <CopyIcon />
              <span className="plan-menu-text">
                Duplicate this plan
                <small>
                  {canCreatePlan ? 'Start a what-if from these trips' : `Up to ${MAX_PLANS} plans`}
                </small>
              </span>
            </button>
            <button
              type="button"
              role="menuitem"
              className="plan-menu-item"
              disabled={!canCreatePlan}
              onClick={choose(() => setDialog({ kind: 'create', copyCurrent: false }))}
            >
              <PlusIcon />
              <span className="plan-menu-text">New empty plan</span>
            </button>
            <button
              type="button"
              role="menuitem"
              className="plan-menu-item"
              onClick={choose(() => setDialog({ kind: 'rename' }))}
            >
              <PencilIcon />
              <span className="plan-menu-text">Rename this plan…</span>
            </button>
            {hasAlternatives && (
              <button
                type="button"
                role="menuitem"
                className="plan-menu-item danger"
                onClick={choose(() => setDialog({ kind: 'delete' }))}
              >
                <TrashIcon />
                <span className="plan-menu-text">Delete this plan…</span>
              </button>
            )}
          </div>
        </div>
      )}

      {dialog?.kind === 'create' && (
        <PlanNameDialog
          title={dialog.copyCurrent ? 'Duplicate plan' : 'New empty plan'}
          description={
            dialog.copyCurrent
              ? `Starts with the same trips as "${activePlan.name}". Changes to the copy don't affect the original.`
              : `Starts with no trips. "${activePlan.name}" is kept as it is.`
          }
          initialName={dialog.copyCurrent ? `${activePlan.name} (copy)` : `Plan ${plans.length + 1}`}
          confirmLabel="Create plan"
          onConfirm={(name) => {
            onCreate(name, dialog.copyCurrent);
            closeDialog();
          }}
          onCancel={closeDialog}
        />
      )}

      {dialog?.kind === 'rename' && (
        <PlanNameDialog
          title="Rename plan"
          initialName={activePlan.name}
          confirmLabel="Rename"
          onConfirm={(name) => {
            onRename(activePlan.id, name);
            closeDialog();
          }}
          onCancel={closeDialog}
        />
      )}

      <ConfirmDialog
        isOpen={dialog?.kind === 'delete'}
        title={`Delete "${activePlan.name}"?`}
        message={
          <>
            {activePlan.vacations.length === 0
              ? 'This plan has no trips.'
              : `Its ${activePlan.vacations.length === 1 ? 'trip' : `${activePlan.vacations.length} trips`} will be removed.`}{' '}
            You'll switch to "{plans.find((p) => p.id !== activePlanId)?.name}".
          </>
        }
        confirmLabel="Delete plan"
        destructive
        onConfirm={() => {
          onDelete(activePlan.id);
          closeDialog();
        }}
        onCancel={closeDialog}
      />
    </div>
  );
};

export default PlanSwitcher;
