import React from 'react';
import { CalendarDayInfo } from '../../types';
import { parseDate } from '../../utils/dateUtils';
import { MAX_VACATION_BALANCE, BALANCE_WARNING_THRESHOLD, LOW_BALANCE_WARNING_THRESHOLD } from '../../utils/balanceCalculator';

interface CalendarTileProps {
  dayInfo: CalendarDayInfo | undefined;
  /** Show the vacation's description on this tile (first visible day of its band) */
  showVacationLabel: boolean;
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

const balanceTone = (balance: number): string =>
  balance < 0
    ? 'negative'
    : balance >= MAX_VACATION_BALANCE
    ? 'at-max'
    : balance > BALANCE_WARNING_THRESHOLD
    ? 'warning'
    : balance <= LOW_BALANCE_WARNING_THRESHOLD
    ? 'low-warning'
    : 'positive';

const CalendarTile: React.FC<CalendarTileProps> = ({ dayInfo, showVacationLabel }) => {
  if (!dayInfo) return null;

  // One label per tile, most specific first
  let label: { text: string; className: string; title?: string } | null = null;
  if (dayInfo.isHoliday && dayInfo.holidayName) {
    label = { text: dayInfo.holidayName, className: 'holiday-label', title: dayInfo.holidayName };
  } else if (dayInfo.isInVacation && showVacationLabel) {
    label = {
      text: dayInfo.vacationDescription || 'Vacation',
      className: 'vacation-label',
      title: dayInfo.vacationDescription,
    };
  } else if (dayInfo.isRDO) {
    label = { text: 'RDO', className: 'rdo-label', title: 'Regular Day Off' };
  }

  return (
    <div className="calendar-tile-content">
      {dayInfo.isPersonalDayStart && (
        <span className="personal-day-chip" title="Personal Day applied (8h credit)">
          PD
        </span>
      )}

      {label && (
        <span className={`tile-label ${label.className}`} title={label.title}>
          {label.text}
        </span>
      )}

      {/* End-of-week balance, shown on Saturday (end of the row) */}
      {dayInfo.balance !== undefined && (
        <span className={`balance-display ${balanceTone(dayInfo.balance)}`} title={balanceTooltip(dayInfo)}>
          {dayInfo.balance.toFixed(1)}h
        </span>
      )}
    </div>
  );
};

export default React.memo(CalendarTile);
