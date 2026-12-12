import React, { useMemo, useState } from 'react';
import { PlannedVacation, WorkSchedule, Holiday } from '../../types';
import { parseDate } from '../../utils/dateUtils';
import { getVacationHours } from '../../utils/workScheduleUtils';
import { PencilIcon, TrashIcon, ChevronRightIcon, DownloadIcon } from '../Icons/Icons';
import { buildVacationsIcs, downloadIcs } from '../../utils/icsExport';
import './VacationListByYear.css';

interface VacationListByYearProps {
  vacations: PlannedVacation[];
  workSchedule: WorkSchedule;
  holidays: Holiday[];
  onEdit: (vacation: PlannedVacation) => void;
  onDelete: (id: string) => void;
}

interface YearGroup {
  year: number;
  vacations: PlannedVacation[];
}

interface StatusGroup {
  status: 'upcoming' | 'past';
  years: YearGroup[];
}

const VacationListByYear: React.FC<VacationListByYearProps> = ({
  vacations,
  workSchedule,
  holidays,
  onEdit,
  onDelete,
}) => {
  // Declared before the early return below — hooks must run on every render
  const [pastCollapsed, setPastCollapsed] = useState(true);

  // Group vacations by status (upcoming/past), then by year within each
  const groupedVacations = useMemo(() => {
    if (vacations.length === 0) return [];

    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const groups: { upcoming: { [year: number]: PlannedVacation[] }, past: { [year: number]: PlannedVacation[] } } = {
      upcoming: {},
      past: {},
    };

    vacations.forEach((vacation) => {
      const year = parseDate(vacation.startDate).getFullYear();
      const endDate = parseDate(vacation.endDate);
      endDate.setHours(0, 0, 0, 0);

      const status = endDate < today ? 'past' : 'upcoming';
      if (!groups[status][year]) {
        groups[status][year] = [];
      }
      groups[status][year].push(vacation);
    });

    const result: StatusGroup[] = [];

    // Build upcoming group (soonest year first)
    const upcomingYears = Object.keys(groups.upcoming)
      .map((y) => parseInt(y, 10))
      .sort((a, b) => a - b);
    if (upcomingYears.length > 0) {
      result.push({
        status: 'upcoming',
        years: upcomingYears.map((year) => ({
          year,
          vacations: (groups.upcoming[year] || []).sort((a: PlannedVacation, b: PlannedVacation) => a.startDate.localeCompare(b.startDate)),
        })),
      });
    }

    // Build past group (most recent years first)
    const pastYears = Object.keys(groups.past)
      .map((y) => parseInt(y, 10))
      .sort((a, b) => b - a);
    if (pastYears.length > 0) {
      result.push({
        status: 'past',
        years: pastYears.map((year) => ({
          year,
          vacations: (groups.past[year] || []).sort((a: PlannedVacation, b: PlannedVacation) => a.startDate.localeCompare(b.startDate)),
        })),
      });
    }

    return result;
  }, [vacations]);

  const formatDateDisplay = (dateString: string): string => {
    const date = parseDate(dateString);
    return date.toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
    });
  };

  const getDuration = (vacation: PlannedVacation): string => {
    const start = parseDate(vacation.startDate);
    const end = parseDate(vacation.endDate);
    const days = Math.ceil((end.getTime() - start.getTime()) / (1000 * 60 * 60 * 24)) + 1;
    return days === 1 ? '1 day' : `${days} days`;
  };

  // Net cost including the Personal Day credit, matching the edit modal and
  // the balance forecast
  const getNetHours = (vacation: PlannedVacation): number => {
    const rawHours = getVacationHours(vacation, workSchedule, holidays);
    return vacation.personalDayUsed ? Math.max(0, rawHours - 8) : rawHours;
  };

  const upcomingGroup = groupedVacations.find((g) => g.status === 'upcoming');
  const pastGroup = groupedVacations.find((g) => g.status === 'past');
  const upcomingHours = upcomingGroup
    ? upcomingGroup.years.reduce((sum, y) => sum + y.vacations.reduce((s, v) => s + getNetHours(v), 0), 0)
    : 0;
  const upcomingCount = upcomingGroup
    ? upcomingGroup.years.reduce((sum, y) => sum + y.vacations.length, 0)
    : 0;
  // Upcoming trips only: past ones are usually already on the user's calendar
  const exportUpcoming = () => {
    if (!upcomingGroup) return;
    const items = upcomingGroup.years.flatMap((y) =>
      y.vacations.map((vacation) => ({ vacation, hours: getNetHours(vacation) }))
    );
    downloadIcs(buildVacationsIcs(items), 'jpl-vacations.ics');
  };

  const pastCount = pastGroup ? pastGroup.years.reduce((sum, y) => sum + y.vacations.length, 0) : 0;

  const renderRows = (vacationList: PlannedVacation[]) => (
    <ul className="vacation-rows">
      {vacationList.map((vacation) => (
        <li key={vacation.id} className="vacation-row">
          <button
            className="vacation-row-main"
            onClick={() => onEdit(vacation)}
            title="Edit vacation"
          >
            <span className="vacation-row-bar" aria-hidden="true" />
            <span className="vacation-row-text">
              <span className="vacation-dates">
                {formatDateDisplay(vacation.startDate)} – {formatDateDisplay(vacation.endDate)}
              </span>
              <span className={`vacation-description ${vacation.description ? '' : 'is-empty'}`}>
                {vacation.description || 'No description'}
              </span>
            </span>
            <span className="vacation-row-meta">
              {vacation.personalDayUsed && (
                <span className="personal-day-chip inline" title="Personal Day applied (8h credit)">PD</span>
              )}
              <span className="vacation-duration">{getDuration(vacation)}</span>
              <span className="vacation-hours">{getNetHours(vacation).toFixed(1)}h</span>
            </span>
          </button>
          <div className="vacation-actions">
            <button
              onClick={() => onEdit(vacation)}
              className="icon-btn icon-btn-sm"
              aria-label="Edit vacation"
              title="Edit"
            >
              <PencilIcon />
            </button>
            <button
              onClick={() => onDelete(vacation.id)}
              className="icon-btn icon-btn-sm danger"
              aria-label="Delete vacation"
              title="Delete"
            >
              <TrashIcon />
            </button>
          </div>
        </li>
      ))}
    </ul>
  );

  const renderYears = (years: YearGroup[]) =>
    years.map((yearGroup) => (
      <div key={yearGroup.year} className="vacation-year-group">
        <h4 className="vacation-year-header">{yearGroup.year}</h4>
        {renderRows(yearGroup.vacations)}
      </div>
    ));

  return (
    <section className="vacation-list-by-year card" aria-labelledby="planned-vacations-title">
      <header className="vacation-list-header">
        <h3 id="planned-vacations-title">Planned vacations</h3>
        {upcomingCount > 0 && (
          <>
            <span className="vacation-list-summary">
              {upcomingCount} upcoming · {upcomingHours.toFixed(1)}h
            </span>
            <button
              type="button"
              className="btn btn-ghost btn-sm export-button"
              onClick={exportUpcoming}
              title="Download upcoming vacations as a calendar file (.ics) for Outlook, Google or Apple Calendar"
            >
              <DownloadIcon />
              Export
            </button>
          </>
        )}
      </header>

      {vacations.length === 0 && (
        <p className="vacation-list-empty">
          No vacations planned yet. Click a day on the calendar to start one, or open Vince's Top Picks
          for ideas.
        </p>
      )}

      {upcomingGroup && renderYears(upcomingGroup.years)}
      {vacations.length > 0 && !upcomingGroup && (
        <p className="vacation-list-empty">No upcoming vacations.</p>
      )}

      {pastGroup && (
        <div className="vacation-past">
          <button
            className="vacation-past-toggle"
            onClick={() => setPastCollapsed(!pastCollapsed)}
            aria-expanded={!pastCollapsed}
          >
            <ChevronRightIcon className={`icon collapse-icon ${pastCollapsed ? '' : 'open'}`} />
            Past vacations ({pastCount})
          </button>
          {!pastCollapsed && <div className="past-group">{renderYears(pastGroup.years)}</div>}
        </div>
      )}
    </section>
  );
};

export default VacationListByYear;
