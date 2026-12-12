import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Holiday, PlannedVacation, UserProfile } from '../../types';
import { formatDate, parseDate } from '../../utils/dateUtils';
import { calculateProjectedBalance, MAX_VACATION_BALANCE } from '../../utils/balanceCalculator';
import '../ConfirmDialog/ConfirmDialog.css';
import './UpdateBalanceDialog.css';

interface UpdateBalanceDialogProps {
  isOpen: boolean;
  userProfile: UserProfile;
  plannedVacations: PlannedVacation[];
  holidays: Holiday[];
  onSave: (profile: UserProfile) => void;
  onCancel: () => void;
}

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

/** The most recent Sunday on or before `date` (balances are entered as of a Sunday). */
const lastSunday = (date: Date): Date =>
  new Date(date.getFullYear(), date.getMonth(), date.getDate() - date.getDay());

const formatLongDate = (date: Date): string =>
  date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });

const tryParse = (value: string): Date | null => {
  if (!DATE_PATTERN.test(value)) return null;
  try {
    return parseDate(value);
  } catch {
    return null;
  }
};

/**
 * Enter a fresh balance (e.g. from a paystub) without redoing setup. Shows how
 * far the forecast had drifted from the real number for that date.
 */
const UpdateBalanceDialog: React.FC<UpdateBalanceDialogProps> = ({
  isOpen,
  userProfile,
  plannedVacations,
  holidays,
  onSave,
  onCancel,
}) => {
  const [balance, setBalance] = useState('');
  const [asOf, setAsOf] = useState('');
  const [personalDayUsed, setPersonalDayUsed] = useState(false);
  const [personalDayTouched, setPersonalDayTouched] = useState(false);
  const [error, setError] = useState('');
  const balanceRef = useRef<HTMLInputElement>(null);

  const today = useMemo(() => {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    return d;
    // Recomputed each time the dialog opens
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  // Fresh form each time it opens
  useEffect(() => {
    if (!isOpen) return;
    setBalance('');
    setAsOf(formatDate(lastSunday(today)));
    setPersonalDayTouched(false);
    setError('');
    balanceRef.current?.focus();
  }, [isOpen, today]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCancel();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onCancel]);

  const asOfDate = tryParse(asOf);
  const asOfYear = asOfDate?.getFullYear() ?? today.getFullYear();

  // Whether the forecast already thinks the Personal Day was taken in that
  // year before the new date: carried over from setup, or a trip that used it
  const personalDayDefault = useMemo(() => {
    if (!asOfDate) return false;
    const oldAsOfYear = parseDate(userProfile.balanceAsOfDate).getFullYear();
    if (userProfile.personalDayUsedInStartYear && oldAsOfYear === asOfYear) return true;
    return plannedVacations.some(
      (v) => v.personalDayUsed && parseDate(v.startDate).getFullYear() === asOfYear && v.startDate < asOf
    );
  }, [asOf, asOfDate, asOfYear, userProfile, plannedVacations]);

  // Follow the default until the user changes the checkbox themselves
  useEffect(() => {
    if (!personalDayTouched) setPersonalDayUsed(personalDayDefault);
  }, [personalDayDefault, personalDayTouched]);

  // What the forecast expected on that date, to show the drift
  const forecastForDate = useMemo(() => {
    if (!asOfDate || asOfDate > today) return null;
    if (asOfDate < parseDate(userProfile.balanceAsOfDate)) return null;
    return calculateProjectedBalance(userProfile, asOfDate, plannedVacations, holidays);
  }, [asOfDate, today, userProfile, plannedVacations, holidays]);

  if (!isOpen) return null;

  const enteredBalance = balance.trim() === '' ? null : Number(balance);
  const drift =
    forecastForDate !== null && enteredBalance !== null && Number.isFinite(enteredBalance)
      ? enteredBalance - forecastForDate
      : null;
  const isFutureDate = asOfDate !== null && asOfDate > today;
  const isNotSunday = asOfDate !== null && asOfDate.getDay() !== 0;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (enteredBalance === null || !Number.isFinite(enteredBalance) || enteredBalance < 0) {
      setError('Enter your balance in hours.');
      return;
    }
    if (enteredBalance > MAX_VACATION_BALANCE) {
      setError(`Balance can't be more than the ${MAX_VACATION_BALANCE}h cap.`);
      return;
    }
    if (!asOfDate) {
      setError('Enter the date the balance is from.');
      return;
    }
    if (isFutureDate) {
      setError("The date can't be in the future.");
      return;
    }
    onSave({
      ...userProfile,
      currentBalance: enteredBalance,
      balanceAsOfDate: asOf,
      personalDayUsedInStartYear: personalDayUsed,
    });
  };

  return (
    <div className="confirm-overlay" onClick={onCancel}>
      <div
        className="confirm-dialog update-balance-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="update-balance-title"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 id="update-balance-title">Update balance</h2>
        <p className="confirm-dialog-message">
          Enter the balance from your latest paystub. Your start date, schedule and planned vacations stay as
          they are.
        </p>

        <form onSubmit={handleSubmit} className="update-balance-form" noValidate>
          <div className="update-balance-row">
            <div className="field">
              <label htmlFor="update-balance-hours">Balance</label>
              <div className="input-with-suffix">
                <input
                  ref={balanceRef}
                  id="update-balance-hours"
                  type="number"
                  inputMode="decimal"
                  min="0"
                  max={MAX_VACATION_BALANCE}
                  step="0.01"
                  placeholder={userProfile.currentBalance.toFixed(1)}
                  value={balance}
                  onChange={(e) => setBalance(e.target.value)}
                />
                <span className="input-suffix" aria-hidden="true">hours</span>
              </div>
            </div>

            <div className="field">
              <label htmlFor="update-balance-date">As of</label>
              <input
                id="update-balance-date"
                type="date"
                max={formatDate(today)}
                value={asOf}
                onChange={(e) => setAsOf(e.target.value)}
                aria-describedby="update-balance-date-help"
              />
              <small id="update-balance-date-help" className={isNotSunday ? 'warning-text' : undefined}>
                {isNotSunday ? 'Not a Sunday — weekly numbers may be slightly off' : 'Ideally a Sunday'}
              </small>
            </div>
          </div>

          <label className="checkbox-row">
            <input
              type="checkbox"
              checked={personalDayUsed}
              onChange={(e) => {
                setPersonalDayTouched(true);
                setPersonalDayUsed(e.target.checked);
              }}
            />
            <span>
              I've already used my {asOfYear} Personal Day
              <small>Taken on or before {asOfDate ? formatLongDate(asOfDate) : 'that date'}</small>
            </span>
          </label>

          {forecastForDate !== null && (
            <div className="update-balance-drift" role="status" aria-live="polite">
              <div>
                The forecast expected <strong>{forecastForDate.toFixed(1)}h</strong> on{' '}
                {asOfDate && formatLongDate(asOfDate)}.
              </div>
              {drift !== null && (
                <div className={`drift-value ${Math.abs(drift) < 0.05 ? 'match' : drift < 0 ? 'under' : 'over'}`}>
                  {Math.abs(drift) < 0.05
                    ? 'Right on — the forecast matches.'
                    : `${drift > 0 ? '+' : '−'}${Math.abs(drift).toFixed(1)}h ${
                        drift > 0 ? 'more' : 'less'
                      } than forecast${
                        // Time off taken but not in the calendar makes the real balance lower
                        drift <= -8 ? ' — any time off missing from the calendar?' : ''
                      }`}
                </div>
              )}
            </div>
          )}

          {error && (
            <div className="alert alert-error" role="alert">
              {error}
            </div>
          )}

          <div className="confirm-dialog-actions">
            <button type="button" className="btn btn-secondary" onClick={onCancel}>
              Cancel
            </button>
            <button type="submit" className="btn btn-primary">
              Save balance
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

export default UpdateBalanceDialog;
