import React, { useMemo } from 'react';
import { Holiday, PlaceholderTrip, PlannedVacation, UserProfile, WeeklyBalance } from '../../types';
import { formatDate, parseDate } from '../../utils/dateUtils';
import {
  calculateProjectedBalance,
  LOW_BALANCE_WARNING_THRESHOLD,
  MAX_VACATION_BALANCE,
} from '../../utils/balanceCalculator';
import { calculateVacationHoursForRange } from '../../utils/workScheduleUtils';
import { findCapLosses, getCapLookaheadWindow, hoursToWorkdays, workdaysBetween } from '../../utils/capPlanner';
import './BalanceSummary.css';

interface BalanceSummaryProps {
  userProfile: UserProfile;
  weeklyBalances: WeeklyBalance[];
  plannedVacations: PlannedVacation[];
  holidays: Holiday[];
  placeholders?: PlaceholderTrip[];
  onUpdateBalance?: () => void;
  onShowInCalendar?: (date: Date, highlightWeek: boolean) => void;
}

// A balance entered longer ago than this gets a nudge to update it
const STALE_BALANCE_DAYS = 30;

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
  placeholders = [],
  onUpdateBalance,
  onShowInCalendar,
}) => {
  const summary = useMemo(() => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const todayStr = formatDate(today);
    const balanceAsOf = parseDate(userProfile.balanceAsOfDate);
    // Forecast starts at the balance date; before that, "today" is the starting balance
    const from = today > balanceAsOf ? today : balanceAsOf;

    const balanceToday = calculateProjectedBalance(userProfile, today, plannedVacations, holidays, placeholders);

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
      }, 0) +
      // Hours held for flexible trips, on the day the forecast takes them
      placeholders.reduce((sum, p) => {
        const windowStart = parseDate(p.windowStart);
        const heldOn = windowStart > balanceAsOf ? windowStart : balanceAsOf;
        return heldOn >= from && heldOn <= to && heldOn <= parseDate(p.windowEnd) ? sum + p.hours : sum;
      }, 0);

    const thisYear = today.getFullYear();
    const yearEnds = [thisYear, thisYear + 1].map((year) => {
      const dec31 = new Date(year, 11, 31);
      return {
        year,
        balance: calculateProjectedBalance(userProfile, dec31, plannedVacations, holidays, placeholders),
        plannedHours: plannedHoursUntil(dec31),
      };
    });

    // Lowest point and hours lost to the cap within the lookahead window
    const lookahead = getCapLookaheadWindow(today);
    let lowest = { balance: balanceToday, weekEnd: null as string | null };
    for (const week of weeklyBalances) {
      if (week.weekEndDate < todayStr) continue;
      if (week.weekStartDate > lookahead.to) break;
      if (week.endingBalance < lowest.balance) {
        lowest = { balance: week.endingBalance, weekEnd: week.weekEndDate };
      }
    }
    const capLosses = findCapLosses(weeklyBalances, lookahead);

    const daysSinceBalance = Math.round((today.getTime() - balanceAsOf.getTime()) / 86_400_000);

    return { today, balanceToday, yearEnds, lowest, capLosses, daysSinceBalance };
  }, [userProfile, weeklyBalances, plannedVacations, holidays, placeholders]);

  const { today, balanceToday, yearEnds, lowest, capLosses, daysSinceBalance } = summary;
  const balanceAsOf = parseDate(userProfile.balanceAsOfDate);
  const isStale = daysSinceBalance > STALE_BALANCE_DAYS;
  const totalLost = capLosses.reduce((sum, loss) => sum + loss.hoursLost, 0);
  const atCapNow = balanceToday >= MAX_VACATION_BALANCE;
  const todayStr = formatDate(today);

  return (
    <section className="balance-summary" aria-label="Vacation balance summary">
      <div className="summary-grid">
        <div className="summary-tile primary">
          <div className="summary-label">Balance today</div>
          <div className={`summary-value ${balanceTone(balanceToday)}`}>{formatHours(balanceToday)}</div>
          <div className={`summary-detail ${isStale ? 'stale' : ''}`}>
            {daysSinceBalance <= 0
              ? `entered for ${formatLongDate(balanceAsOf)}`
              : `from ${formatHours(userProfile.currentBalance)} on ${formatLongDate(balanceAsOf)}`}
            {isStale && ' — time to update?'}
          </div>
          {onUpdateBalance && (
            <button type="button" className="summary-action" onClick={onUpdateBalance}>
              Update balance
            </button>
          )}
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

      {capLosses.length > 0 && (
        <div className="cap-planner" role="region" aria-labelledby="cap-planner-title">
          <div className="cap-planner-head">
            <h3 id="cap-planner-title">Use it or lose it</h3>
            <p>
              {atCapNow
                ? `You're at the ${MAX_VACATION_BALANCE}h cap, so new vacation isn't being earned. `
                : ''}
              At this rate you'll lose <strong>{formatHours(totalLost)}</strong> to the {MAX_VACATION_BALANCE}h cap
              over the next 2 years.
            </p>
          </div>
          <ul className="cap-planner-list">
            {capLosses.map((loss, index) => {
              const lossWeekEnd = parseDate(loss.firstLossWeekEnd);
              const lossStartsNow = loss.firstLossWeekStart <= todayStr;
              const scheduleType = userProfile.workSchedule.type;
              const days = hoursToWorkdays(loss.hoursLost, scheduleType);
              // Too late to take it all before the deadline: say what each week at the cap costs
              const tooLate = days > workdaysBetween(today, parseDate(loss.firstLossWeekEnd), scheduleType);
              const perWeek = loss.hoursLost / loss.lossWeeks;
              // The calendar shows each week's balance on its Saturday
              const saturday = new Date(
                lossWeekEnd.getFullYear(),
                lossWeekEnd.getMonth(),
                lossWeekEnd.getDate() - 1
              );
              return (
                <li key={loss.year} className="cap-planner-item">
                  <span className="cap-planner-year">{loss.year}</span>
                  <div className="cap-planner-text">
                    <div>
                      <strong>{formatHours(loss.hoursLost)} lost</strong>{' '}
                      {lossStartsNow ? 'starting this week' : `starting the week ending ${formatLongDate(lossWeekEnd)}`}
                    </div>
                    <div className="cap-planner-advice">
                      {tooLate
                        ? `Book time off soon — each week at the cap loses about ${formatHours(perWeek)}.`
                        : `Use ${index > 0 ? 'another ' : ''}${formatHours(loss.hoursLost)} (about ${days} workday${days > 1 ? 's' : ''}) by then to keep all of it.`}
                    </div>
                  </div>
                  {onShowInCalendar && (
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => onShowInCalendar(saturday, true)}
                    >
                      Show in calendar
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
          <p className="cap-planner-footnote">
            Hours above the cap aren't earned. Top Picks marks trips that save hours.
          </p>
        </div>
      )}
    </section>
  );
};

export default BalanceSummary;
