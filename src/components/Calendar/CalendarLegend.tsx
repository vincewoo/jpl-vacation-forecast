import React from 'react';

const CalendarLegend: React.FC = () => {
  return (
    <ul className="calendar-legend" aria-label="Legend">
      <li>
        <span className="legend-swatch vacation" aria-hidden="true" />
        Vacation
      </li>
      <li>
        <span className="legend-swatch holiday" aria-hidden="true" />
        Holiday
      </li>
      <li>
        <span className="legend-swatch rdo" aria-hidden="true" />
        RDO (9/80)
      </li>
      <li>
        <span className="personal-day-chip legend-chip" aria-hidden="true">PD</span>
        Personal Day
      </li>
      <li>
        <span className="balance-display positive legend-chip" aria-hidden="true">120h</span>
        Balance at end of week (Sat)
      </li>
      <li className="legend-hint">Click a day to start a vacation, then click the last day</li>
    </ul>
  );
};

export default CalendarLegend;
