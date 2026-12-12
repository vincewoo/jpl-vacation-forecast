import React, { useMemo } from 'react';
import { Holiday, PlannedVacation, UserProfile, WeeklyBalance } from '../../types';
import { formatDate, parseDate } from '../../utils/dateUtils';
import {
  calculateProjectedBalance,
  LOW_BALANCE_WARNING_THRESHOLD,
  MAX_VACATION_BALANCE,
} from '../../utils/balanceCalculator';
import { calculateVacationHoursForRange } from '../../utils/workScheduleUtils';
import './BalanceSummary.css';

interface BalanceSummaryProps {
  userProfile: UserProfile;
  weeklyBalances: WeeklyBalance[];
  plannedVacations: PlannedVacation[];
  holidays: Holiday[];
}

// How far ahead to look for the lowest balance and the 320h cap
const LOOKAHEAD_MONTHS = 24;

const formatHours = (hours: number): string => `${hours.toFixed(1)}h`;

const formatLongDate = (date: Date): string =>
  date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });

const balanceTone = (balance: number): string => {
  if (balance < 0) return 'negative';
  if (balance >= MAX_VACATION_BALANCE) return 'at-max';
  if (balance <= LOW_BALANCE_WARNING_THRESHOLD) return 'low';
  return '';
};

const BalanceSummary: React.FC<BalanceSummaryProps> = ({
  userProfile,
  weeklyBalances,
  plannedVacations,
  holidays,
}) => {
  const summary = useMemo(() => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const todayStr = formatDate(today);
    const balanceAsOf = parseDate(userProfile.balanceAsOfDate);
    // Forecast starts at the balance date; before that, "today" is the starting balance
    const from = today > balanceAsOf ? today : balanceAsOf;

    const balanceToday = calculateProjectedBalance(userProfile, today, plannedVacations, holidays);

    // Net vacation hours scheduled between `from` and `to` (inclusive)
    const plannedHoursUntil = (to: Date): number =>
      plannedVacations.reduce((sum, v) => {
        const vStart = parseDate(v.startDate);
        const vEnd = parseDate(v.endDate);
        const start = vStart > from ? vStart : from;
        const end = vEnd < to ? vEnd : to;
        if (start > end) return sum;
        let hours = calculateVacationHoursForRange(start, end, userProfile.workSchedule, holidays);
        // The Personal Day credit applies from the vacation's first days
        if (v.personalDayUsed && vStart >= from) hours = Math.max(0, hours - 8);
        return sum + hours;
      }, 0);

    const thisYear = today.getFullYear();
    const yearEnds = [thisYear, thisYear + 1].map((year) => {
      const dec31 = new Date(year, 11, 31);
      return {
        year,
        balance: calculateProjectedBalance(userProfile, dec31, plannedVacations, holidays),
        plannedHours: plannedHoursUntil(dec31),
      };
    });

    // Lowest point and first time at the cap within the lookahead window
    const horizon = formatDate(
      new Date(today.getFullYear(), today.getMonth() + LOOKAHEAD_MONTHS, today.getDate())
    );
    let lowest = { balance: balanceToday, weekEnd: null as string | null };
    let capWeekEnd: string | null = null;
    for (const week of weeklyBalances) {
      if (week.weekEndDate < todayStr) continue;
      if (week.weekStartDate > horizon) break;
      if (week.endingBalance < lowest.balance) {
        lowest = { balance: week.endingBalance, weekEnd: week.weekEndDate };
      }
      if (capWeekEnd === null && week.endingBalance >= MAX_VACATION_BALANCE) {
        capWeekEnd = week.weekEndDate;
      }
    }

    return { today, balanceToday, yearEnds, lowest, capWeekEnd };
  }, [userProfile, weeklyBalances, plannedVacations, holidays]);

  const { today, balanceToday, yearEnds, lowest, capWeekEnd } = summary;

  return (
    <section className="balance-summary" aria-label="Vacation balance summary">
      <div className="summary-grid">
        <div className="summary-tile primary">
          <div className="summary-label">Balance today</div>
          <div className={`summary-value ${balanceTone(balanceToday)}`}>{formatHours(balanceToday)}</div>
          <div className="summary-detail">as of {formatLongDate(today)}</div>
        </div>

        {yearEnds.map(({ year, balance, plannedHours }) => (
          <div className="summary-tile" key={year}>
            <div className="summary-label">End of {year}</div>
            <div className={`summary-value ${balanceTone(balance)}`}>{formatHours(balance)}</div>
            <div className="summary-detail">
              {plannedHours > 0
                ? `after ${formatHours(plannedHours)} of planned time off`
                : 'no time off planned before then'}
            </div>
          </div>
        ))}

        <div className="summary-tile">
          <div className="summary-label">Lowest point · next 2 years</div>
          <div className={`summary-value ${balanceTone(lowest.balance)}`}>{formatHours(lowest.balance)}</div>
          <div className="summary-detail">
            {lowest.weekEnd
              ? `week ending ${formatLongDate(parseDate(lowest.weekEnd))}`
              : 'today — your balance only grows from here'}
          </div>
        </div>
      </div>

      {capWeekEnd && (
        <div className="summary-notice" role="status">
          <strong>Heads up:</strong>{' '}
          {balanceToday >= MAX_VACATION_BALANCE
            ? `You're at the ${MAX_VACATION_BALANCE}h cap — you aren't earning any more vacation until you use some.`
            : `You'll reach the ${MAX_VACATION_BALANCE}h cap the week ending ${formatLongDate(
                parseDate(capWeekEnd)
              )}. Hours above the cap aren't earned, so plan time off before then.`}
        </div>
      )}
    </section>
  );
};

export default BalanceSummary;
