import React, { useState } from 'react';
import { UserProfile, ScheduleType } from '../../types';
import { parseDate } from '../../utils/dateUtils';
import { MAX_VACATION_BALANCE } from '../../utils/balanceCalculator';
import { ArrowLeftIcon } from '../Icons/Icons';
import './UserInputForm.css';

interface UserInputFormProps {
  onSubmit: (profile: UserProfile) => void;
  onBack?: () => void;
}

const UserInputForm: React.FC<UserInputFormProps> = ({ onSubmit, onBack }) => {
  const [startDate, setStartDate] = useState('');
  const [currentBalance, setCurrentBalance] = useState('');
  const [balanceAsOfDate, setBalanceAsOfDate] = useState('');
  const [scheduleType, setScheduleType] = useState<ScheduleType>('5/40');
  const [personalDayUsedInStartYear, setPersonalDayUsedInStartYear] = useState(false);
  const [error, setError] = useState('');

  // Check if selected balanceAsOfDate is a Sunday
  const isSunday = (dateStr: string) => {
    if (!dateStr) return true;
    try {
      const date = parseDate(dateStr);
      return date.getDay() === 0;
    } catch {
      return true; // Ignore parse errors for UI warning
    }
  };

  const showSundayWarning = balanceAsOfDate && !isSunday(balanceAsOfDate);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    const balance = parseFloat(currentBalance);
    if (balance > MAX_VACATION_BALANCE) {
      setError(`Balance cannot exceed ${MAX_VACATION_BALANCE} hours`);
      return;
    }

    const profile: UserProfile = {
      startDate,
      currentBalance: balance,
      balanceAsOfDate,
      workSchedule: {
        type: scheduleType,
      },
      personalDayUsedInStartYear,
    };

    onSubmit(profile);
  };

  return (
    <div className="user-input-form-container">
      {onBack && (
        <button onClick={onBack} className="btn btn-ghost back-button" type="button">
          <ArrowLeftIcon />
          Back
        </button>
      )}

      <div className="setup-card card">
        <div className="setup-header">
          <h2>Set up your profile</h2>
          <p>Stored on your device. You can redo this any time from the ⋮ menu.</p>
        </div>

        <form onSubmit={handleSubmit} className="user-input-form">
          <div className="field">
            <label htmlFor="startDate">JPL start date</label>
            <input
              type="date"
              id="startDate"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              required
              autoFocus
              aria-describedby="startDate-help"
            />
            <small id="startDate-help">Sets your accrual rate (it goes up after 4 and 9 years)</small>
          </div>

          <div className="form-row">
            <div className="field">
              <label htmlFor="currentBalance">Current balance</label>
              <div className="input-with-suffix">
                <input
                  type="number"
                  id="currentBalance"
                  value={currentBalance}
                  onChange={(e) => setCurrentBalance(e.target.value)}
                  min="0"
                  max={MAX_VACATION_BALANCE}
                  step="0.01"
                  required
                  placeholder="0"
                  aria-describedby="currentBalance-help"
                />
                <span className="input-suffix" aria-hidden="true">hours</span>
              </div>
              <small id="currentBalance-help">Include carryover (max {MAX_VACATION_BALANCE}h)</small>
            </div>

            <div className="field">
              <label htmlFor="balanceAsOfDate">Balance as of</label>
              <input
                type="date"
                id="balanceAsOfDate"
                value={balanceAsOfDate}
                onChange={(e) => setBalanceAsOfDate(e.target.value)}
                required
                aria-invalid={showSundayWarning ? 'true' : 'false'}
                aria-describedby={showSundayWarning ? 'sunday-warning' : 'balanceAsOfDate-help'}
              />
              {showSundayWarning ? (
                <small id="sunday-warning" className="warning-text" role="alert">
                  Not a Sunday — weekly numbers may be slightly off
                </small>
              ) : (
                <small id="balanceAsOfDate-help">Ideally a Sunday (start of a week)</small>
              )}
            </div>
          </div>

          <fieldset className="field schedule-fieldset">
            <legend>Work schedule</legend>
            <div className="schedule-options">
              <label className={`schedule-option ${scheduleType === '5/40' ? 'selected' : ''}`}>
                <input
                  type="radio"
                  name="scheduleType"
                  value="5/40"
                  checked={scheduleType === '5/40'}
                  onChange={() => setScheduleType('5/40')}
                />
                <span>
                  <strong>5/40</strong>
                  <small>Five 8-hour days a week</small>
                </span>
              </label>
              <label className={`schedule-option ${scheduleType === '9/80' ? 'selected' : ''}`}>
                <input
                  type="radio"
                  name="scheduleType"
                  value="9/80"
                  checked={scheduleType === '9/80'}
                  onChange={() => setScheduleType('9/80')}
                />
                <span>
                  <strong>9/80</strong>
                  <small>9-hour days, every other Friday off</small>
                </span>
              </label>
            </div>
          </fieldset>

          <label className="checkbox-row personal-day-row">
            <input
              type="checkbox"
              checked={personalDayUsedInStartYear}
              onChange={(e) => setPersonalDayUsedInStartYear(e.target.checked)}
              aria-describedby="personalDay-help"
            />
            <span>
              I already used my Personal Day this year
              <small id="personalDay-help">
                Check this if you took it before {balanceAsOfDate || 'your balance date'}
              </small>
            </span>
          </label>

          {error && <div className="alert alert-error" role="alert">{error}</div>}

          <button type="submit" className="btn btn-primary btn-lg btn-block">
            Start forecasting
          </button>
        </form>
      </div>
    </div>
  );
};

export default UserInputForm;
