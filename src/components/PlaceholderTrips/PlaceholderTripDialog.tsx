import React, { useEffect, useRef, useState } from 'react';
import { PlaceholderTrip } from '../../types';
import { formatDate, parseDate } from '../../utils/dateUtils';
import { MAX_PLACEHOLDER_DAYS, MAX_PLACEHOLDER_HOURS } from '../../utils/validation';
import { defaultHoursForDays } from '../../utils/tripFinder';
import '../ConfirmDialog/ConfirmDialog.css';
import './PlaceholderTrips.css';

interface PlaceholderTripDialogProps {
  /** The trip being edited; null adds a new one */
  placeholder: PlaceholderTrip | null;
  isOpen: boolean;
  previewPlaceholder: (
    candidate: Omit<PlaceholderTrip, 'id'>,
    excludePlaceholderId?: string
  ) => { canAfford: boolean; lowestBalance: number; lowestBalanceWeekEnd: string | null };
  onSave: (trip: Omit<PlaceholderTrip, 'id'>) => void;
  onCancel: () => void;
}

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const DAY_MS = 86_400_000;

const formatLongDate = (date: Date): string =>
  date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });

const PlaceholderTripDialog: React.FC<PlaceholderTripDialogProps> = ({
  placeholder,
  isOpen,
  previewPlaceholder,
  onSave,
  onCancel,
}) => {
  const [description, setDescription] = useState('');
  const [windowStart, setWindowStart] = useState('');
  const [windowEnd, setWindowEnd] = useState('');
  const [days, setDays] = useState('7');
  const [hours, setHours] = useState('40');
  const [hoursEdited, setHoursEdited] = useState(false);
  const [error, setError] = useState('');
  const firstFieldRef = useRef<HTMLInputElement>(null);

  // Fresh form each time it opens
  useEffect(() => {
    if (!isOpen) return;
    setDescription(placeholder?.description ?? '');
    setWindowStart(placeholder?.windowStart ?? '');
    setWindowEnd(placeholder?.windowEnd ?? '');
    setDays(String(placeholder?.days ?? 7));
    setHours(String(placeholder?.hours ?? defaultHoursForDays(7)));
    // An existing trip keeps its hours unless the user changes them
    setHoursEdited(!!placeholder && placeholder.hours !== defaultHoursForDays(placeholder.days));
    setError('');
    firstFieldRef.current?.focus();
  }, [isOpen, placeholder]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCancel();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onCancel]);

  if (!isOpen) return null;

  const onDaysChange = (value: string) => {
    setDays(value);
    const n = Number(value);
    if (!hoursEdited && Number.isInteger(n) && n > 0) setHours(String(defaultHoursForDays(n)));
  };

  const validStart = DATE_PATTERN.test(windowStart) ? parseDate(windowStart) : null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const dayCount = Number(days);
    const hourCount = Number(hours);
    if (!DATE_PATTERN.test(windowStart) || !DATE_PATTERN.test(windowEnd)) {
      setError('Enter the earliest start and the latest end for the trip.');
      return;
    }
    if (windowStart > windowEnd) {
      setError('The window has to end after it starts.');
      return;
    }
    if (!Number.isInteger(dayCount) || dayCount < 1 || dayCount > MAX_PLACEHOLDER_DAYS) {
      setError(`Days off has to be a whole number from 1 to ${MAX_PLACEHOLDER_DAYS}.`);
      return;
    }
    const windowDays = Math.round((parseDate(windowEnd).getTime() - parseDate(windowStart).getTime()) / DAY_MS) + 1;
    if (dayCount > windowDays) {
      setError(`A ${dayCount}-day trip doesn't fit in a ${windowDays}-day window.`);
      return;
    }
    if (hours.trim() === '' || !Number.isFinite(hourCount) || hourCount < 0 || hourCount > MAX_PLACEHOLDER_HOURS) {
      setError(`Hours to hold has to be between 0 and ${MAX_PLACEHOLDER_HOURS}.`);
      return;
    }

    const trip: Omit<PlaceholderTrip, 'id'> = {
      windowStart,
      windowEnd,
      days: dayCount,
      hours: hourCount,
      ...(description.trim() ? { description: description.trim() } : {}),
    };
    const preview = previewPlaceholder(trip, placeholder?.id);
    if (!preview.canAfford) {
      setError(
        `Not enough balance — holding ${hourCount}h would take it to ${preview.lowestBalance.toFixed(1)}h${
          preview.lowestBalanceWeekEnd ? ` (week ending ${formatLongDate(parseDate(preview.lowestBalanceWeekEnd))})` : ''
        }.`
      );
      return;
    }
    onSave(trip);
  };

  const title = placeholder ? 'Edit flexible trip' : 'Hold time for a trip';

  return (
    <div className="confirm-overlay" onClick={onCancel}>
      <div
        className="confirm-dialog placeholder-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="placeholder-dialog-title"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 id="placeholder-dialog-title">{title}</h2>
        <p className="confirm-dialog-message">
          Not sure of the dates yet? The forecast sets the hours aside from the start of the window, the
          earliest the trip could happen.
        </p>

        <form onSubmit={handleSubmit} className="placeholder-form" noValidate>
          <div className="field">
            <label htmlFor="placeholder-description">Name</label>
            <input
              ref={firstFieldRef}
              id="placeholder-description"
              type="text"
              maxLength={100}
              placeholder="e.g. Summer trip"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>

          <div className="placeholder-form-row">
            <div className="field">
              <label htmlFor="placeholder-window-start">Sometime between</label>
              <input
                id="placeholder-window-start"
                type="date"
                value={windowStart}
                min={formatDate(new Date())}
                onChange={(e) => setWindowStart(e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="placeholder-window-end">and</label>
              <input
                id="placeholder-window-end"
                type="date"
                value={windowEnd}
                min={windowStart || undefined}
                onChange={(e) => setWindowEnd(e.target.value)}
              />
            </div>
          </div>

          <div className="placeholder-form-row">
            <div className="field">
              <label htmlFor="placeholder-days">Days off in a row</label>
              <input
                id="placeholder-days"
                type="number"
                inputMode="numeric"
                min={1}
                max={MAX_PLACEHOLDER_DAYS}
                step={1}
                value={days}
                onChange={(e) => onDaysChange(e.target.value)}
              />
              <small>Counting weekends</small>
            </div>
            <div className="field">
              <label htmlFor="placeholder-hours">Hours to hold</label>
              <input
                id="placeholder-hours"
                type="number"
                inputMode="decimal"
                min={0}
                max={MAX_PLACEHOLDER_HOURS}
                step="any"
                value={hours}
                onChange={(e) => {
                  setHoursEdited(true);
                  setHours(e.target.value);
                }}
              />
              <small>About 40h per week off</small>
            </div>
          </div>

          {validStart && (
            <p className="placeholder-form-note">
              Held from {formatLongDate(validStart)} until you pick dates.
            </p>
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
              {placeholder ? 'Save' : 'Hold time'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

export default PlaceholderTripDialog;
