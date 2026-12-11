import React from 'react';
import { CalendarDayInfo } from '../../types';
import { parseDate } from '../../utils/dateUtils';
import { MAX_VACATION_BALANCE, BALANCE_WARNING_THRESHOLD, LOW_BALANCE_WARNING_THRESHOLD } from '../../utils/balanceCalculator';

interface CalendarTileProps {
  dayInfo: CalendarDayInfo | undefined;
}

const formatShort = (dateStr: string): string =>
  parseDate(dateStr).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });

const balanceTooltip = (dayInfo: CalendarDayInfo): string => {
  const parts: string[] = [];
  if (dayInfo.balanceWeekStartDate && dayInfo.balanceWeekEndDate) {
    parts.push(
      `Balance at end of week ${formatShort(dayInfo.balanceWeekStartDate)} – ${formatShort(dayInfo.balanceWeekEndDate)}`
    );
  } else {
    parts.push('Balance at end of week');
  }
  if (dayInfo.accrualRate !== undefined) {
    parts.push(`+${dayInfo.accrualRate.toFixed(2)}h accrued this week`);
  }
  return parts.join('\n');
};

const CalendarTile: React.FC<CalendarTileProps> = ({ dayInfo }) => {
  if (!dayInfo) return null;

  return (
    <div className="calendar-tile-content" title={dayInfo.holidayName}>
      {/* Day indicators */}
      <div className="day-indicators">
        {dayInfo.isPersonalDayStart && (
          <span className="indicator personal-day" title="Personal Day Applied">
            P
          </span>
        )}
        {dayInfo.isInVacation && (
          <span className="indicator vacation" title="Planned Vacation">
            V
          </span>
        )}
        {dayInfo.isHoliday && (
          <span className="indicator holiday" title={dayInfo.holidayName}>
            H
          </span>
        )}
        {dayInfo.isRDO && (
          <span className="indicator rdo" title="Regular Day Off">
            R
          </span>
        )}
      </div>

      {/* End-of-week balance, shown on Saturday (end of the row) */}
      {dayInfo.balance !== undefined && (
        <div
          className={`balance-display ${
            dayInfo.balance < 0
              ? 'negative'
              : dayInfo.balance >= MAX_VACATION_BALANCE
              ? 'at-max'
              : dayInfo.balance > BALANCE_WARNING_THRESHOLD
              ? 'warning'
              : dayInfo.balance <= LOW_BALANCE_WARNING_THRESHOLD
              ? 'low-warning'
              : 'positive'
          }`}
          title={balanceTooltip(dayInfo)}
        >
          {dayInfo.balance.toFixed(1)}h
        </div>
      )}
    </div>
  );
};

export default React.memo(CalendarTile);
