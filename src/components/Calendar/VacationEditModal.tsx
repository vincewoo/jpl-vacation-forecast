import React, { useState, useMemo, useEffect } from 'react';
import { PlannedVacation, WorkSchedule, Holiday, VacationPreview } from '../../types';
import { calculateVacationHoursForRange } from '../../utils/workScheduleUtils';
import { parseDate } from '../../utils/dateUtils';
import { MAX_DESCRIPTION_LENGTH } from '../../utils/validation';
import { CloseIcon, TrashIcon } from '../Icons/Icons';

interface VacationEditModalProps {
  vacation: PlannedVacation | null;
  isOpen: boolean;
  workSchedule: WorkSchedule;
  holidays: Holiday[];
  allVacations: PlannedVacation[];
  onSave: (id: string, updates: Partial<PlannedVacation>) => void;
  onDelete: (id: string) => void;
  onClose: () => void;
  canAffordVacation: (vacation: Omit<PlannedVacation, 'id'> & { id?: string }, excludeVacationId?: string) => {
    canAfford: boolean;
    projectedBalance: number;
  };
  previewVacation: (vacation: Omit<PlannedVacation, 'id'> & { id?: string }, excludeVacationId?: string) => VacationPreview;
}

const VacationEditModal: React.FC<VacationEditModalProps> = ({
  vacation,
  isOpen,
  workSchedule,
  holidays,
  allVacations,
  onSave,
  onDelete,
  onClose,
  canAffordVacation,
  previewVacation,
}) => {
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [description, setDescription] = useState('');
  const [personalDayUsed, setPersonalDayUsed] = useState(false);
  const [error, setError] = useState('');

  // Initialize form fields when vacation changes
  useEffect(() => {
    if (vacation) {
      setStartDate(vacation.startDate);
      setEndDate(vacation.endDate);
      setDescription(vacation.description || '');
      setPersonalDayUsed(vacation.personalDayUsed || false);
      setError('');
    }
  }, [vacation]);

  const hours = useMemo(() => {
    if (!startDate || !endDate) return 0;
    try {
      const rawHours = calculateVacationHoursForRange(
        parseDate(startDate),
        parseDate(endDate),
        workSchedule,
        holidays
      );
      // Adjust for personal day
      if (personalDayUsed) {
        return Math.max(0, rawHours - 8);
      }
      return rawHours;
    } catch {
      return 0;
    }
  }, [startDate, endDate, workSchedule, holidays, personalDayUsed]);

  // Live projection of the balance with the edited dates, replacing the
  // original vacation. Null while the dates are incomplete or inverted.
  const projection = useMemo(() => {
    if (!vacation || !isOpen || !startDate || !endDate) return null;
    try {
      if (parseDate(endDate) < parseDate(startDate)) return null;
    } catch {
      return null;
    }
    return previewVacation({ startDate, endDate, personalDayUsed }, vacation.id);
  }, [vacation, isOpen, startDate, endDate, personalDayUsed, previewVacation]);

  const handleSave = () => {
    if (!vacation) return;

    // Validate dates
    if (!startDate || !endDate) {
      setError('Both start and end dates are required');
      return;
    }

    if (parseDate(endDate) < parseDate(startDate)) {
      setError('End date must be after start date');
      return;
    }

    if (description.length > MAX_DESCRIPTION_LENGTH) {
      setError(`Description must be ${MAX_DESCRIPTION_LENGTH} characters or less`);
      return;
    }

    // Reject date changes that overlap another vacation — overlapping vacations
    // would double-charge the shared days in the balance forecast.
    const newStart = parseDate(startDate);
    const newEnd = parseDate(endDate);
    const overlap = allVacations.find(v => {
      if (v.id === vacation.id) return false;
      return newStart <= parseDate(v.endDate) && newEnd >= parseDate(v.startDate);
    });
    if (overlap) {
      setError(
        `These dates overlap another vacation (${overlap.startDate} to ${overlap.endDate}). Adjust the dates or delete the other vacation first.`
      );
      return;
    }

    // Only one Personal Day per calendar year
    if (personalDayUsed) {
      const year = newStart.getFullYear();
      const personalDayConflict = allVacations.find(
        v =>
          v.id !== vacation.id &&
          v.personalDayUsed &&
          parseDate(v.startDate).getFullYear() === year
      );
      if (personalDayConflict) {
        setError(
          `The Personal Day for ${year} is already applied to the vacation starting ${personalDayConflict.startDate}. Only one Personal Day can be used per year.`
        );
        return;
      }
    }

    // Check affordability, excluding the current vacation from the calculation
    const { canAfford, projectedBalance } = canAffordVacation({
      startDate,
      endDate,
      personalDayUsed,
    }, vacation.id);

    if (!canAfford) {
      setError(
        `Cannot afford this change. Need ${hours}h; the projected balance would drop to ${projectedBalance.toFixed(
          2
        )}h`
      );
      return;
    }

    // Save changes
    onSave(vacation.id, {
      startDate,
      endDate,
      description: description.trim() || undefined,
      personalDayUsed,
    });

    onClose();
  };

  // Deleting shows an Undo toast, so no confirmation step is needed here
  const handleDelete = () => {
    if (!vacation) return;
    onDelete(vacation.id);
    onClose();
  };

  const handleClose = () => {
    onClose();
  };

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (isOpen && e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen || !vacation) return null;

  return (
    <div
      className="modal-overlay"
      onClick={handleClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="edit-vacation-title"
    >
      <div className="modal-content" onClick={(e) => e.stopPropagation()}>
        <button
          onClick={handleClose}
          className="icon-btn modal-close-button"
          aria-label="Close"
        >
          <CloseIcon />
        </button>
        <h2 id="edit-vacation-title">Edit vacation</h2>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            handleSave();
          }}
        >
          <div className="modal-date-row">
            <div className="field">
              <label htmlFor="edit-start-date">Start date</label>
              <input
                type="date"
                id="edit-start-date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                required
                autoFocus
              />
            </div>

            <div className="field">
              <label htmlFor="edit-end-date">End date</label>
              <input
                type="date"
                id="edit-end-date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                required
              />
            </div>
          </div>

          <div className="field">
            <label htmlFor="edit-description">Description <span className="optional">(optional)</span></label>
            <input
              type="text"
              id="edit-description"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="e.g., Summer vacation"
              maxLength={MAX_DESCRIPTION_LENGTH}
            />
            <small>
              {description.length}/{MAX_DESCRIPTION_LENGTH} characters
            </small>
          </div>

          <label className="checkbox-row">
            <input
              type="checkbox"
              checked={personalDayUsed}
              onChange={(e) => setPersonalDayUsed(e.target.checked)}
            />
            Use Personal Day (8h credit)
          </label>

          <div
            className={`hours-estimate ${projection && !projection.canAfford ? 'is-invalid' : ''}`}
            aria-live="polite"
          >
            <div className="estimate-row">
              <span>Vacation hours</span>
              <strong>{hours.toFixed(1)}h</strong>
            </div>
            {projection && (
              <div className="estimate-row">
                <span>Balance after this trip</span>
                <strong>{projection.balanceAfter.toFixed(1)}h</strong>
              </div>
            )}
            {projection && !projection.canAfford && (
              <div className="estimate-warning">
                Not enough balance — it would drop to {projection.lowestBalance.toFixed(1)}h
                {projection.lowestBalanceWeekEnd
                  ? ` (week ending ${parseDate(projection.lowestBalanceWeekEnd).toLocaleDateString('en-US', {
                      month: 'short',
                      day: 'numeric',
                      year: 'numeric',
                    })})`
                  : ''}
              </div>
            )}
          </div>

          {error && <div className="alert alert-error" role="alert">{error}</div>}

          <div className="modal-actions">
            <button
              type="button"
              onClick={handleDelete}
              className="btn btn-danger-ghost"
            >
              <TrashIcon />
              Delete
            </button>
            <div className="right-actions">
              <button
                type="button"
                onClick={handleClose}
                className="btn btn-secondary"
              >
                Cancel
              </button>
              <button type="submit" className="btn btn-primary">
                Save changes
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};

export default VacationEditModal;
