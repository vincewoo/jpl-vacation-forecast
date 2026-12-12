import React, { useState, useMemo, useCallback, useEffect, useRef } from 'react';
import Calendar from 'react-calendar';
import 'react-calendar/dist/Calendar.css';
import './Calendar.css';
import {
  WeeklyBalance,
  PlannedVacation,
  Holiday,
  UserProfile,
  DayType,
  CalendarDayInfo,
  VacationPreview,
  PlaceholderTrip,
} from '../../types';
import { formatDate, parseDate, dateToInteger } from '../../utils/dateUtils';
import { mapWeeklyBalancesToDays } from '../../utils/calendarDataMapper';
import { calculateVacationHoursForRange } from '../../utils/workScheduleUtils';
import CalendarTile from './CalendarTile';
import VacationEditModal from './VacationEditModal';
import VacationListByYear from './VacationListByYear';
import CalendarLegend from './CalendarLegend';
import { ChevronLeftIcon, ChevronRightIcon } from '../Icons/Icons';
import VacationRecommender from '../VacationRecommender/VacationRecommender';
import TripFinder from '../TripFinder/TripFinder';
import PlaceholderTrips from '../PlaceholderTrips/PlaceholderTrips';
import { TripOption } from '../../utils/tripFinder';
import { VacationRecommendation } from '../../utils/vacationRecommender';

interface CalendarViewProps {
  weeklyBalances: WeeklyBalance[];
  plannedVacations: PlannedVacation[];
  holidays: Holiday[];
  userProfile: UserProfile;
  onAddVacation: (vacation: Omit<PlannedVacation, 'id'>) => void;
  onUpdateVacation: (id: string, updates: Partial<PlannedVacation>) => void;
  onDeleteVacation: (id: string) => void;
  onRestoreVacation: (vacation: PlannedVacation) => void;
  canAffordVacation: (
    vacation: Omit<PlannedVacation, 'id'> & { id?: string },
    excludeVacationId?: string,
    excludePlaceholderId?: string
  ) => {
    canAfford: boolean;
    projectedBalance: number;
  };
  previewVacation: (vacation: Omit<PlannedVacation, 'id'> & { id?: string }, excludeVacationId?: string) => VacationPreview;
  /** Set by the balance chart: show this date's month first and flash its week. `key` changes on every request. */
  jumpTo?: CalendarJump | null;
  /** Active what-if plan; switching plans drops the Undo toast and any selection in progress */
  planId?: string;
  /** Flexible trips (held hours without dates) and the end of the forecast, for the trip finder */
  placeholders?: PlaceholderTrip[];
  forecastEnd?: Date;
  onAddPlaceholder?: (trip: Omit<PlaceholderTrip, 'id'>) => void;
  onUpdatePlaceholder?: (id: string, trip: Omit<PlaceholderTrip, 'id'>) => void;
  onDeletePlaceholder?: (id: string) => void;
  previewPlaceholder?: React.ComponentProps<typeof PlaceholderTrips>['previewPlaceholder'];
}

export interface CalendarJump {
  date: Date;
  /** Highlight the Sunday–Saturday row containing `date` */
  highlightWeek: boolean;
  key: number;
}

const prefersReducedMotion = () =>
  window.matchMedia('(prefers-reduced-motion: reduce)').matches;

const VIEW_OPTIONS: { mode: ViewMode; label: string; title: string }[] = [
  { mode: '2-month', label: '2 mo', title: 'Show 2 months' },
  { mode: '6-month', label: '6 mo', title: 'Show 6 months' },
  { mode: '12-month', label: '12 mo', title: 'Show 12 months' },
];

// How long the "Deleted … Undo" toast stays up
const UNDO_TIMEOUT_MS = 8000;

const formatShortDate = (date: Date): string =>
  date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });

const formatRange = (start: Date, end: Date): string =>
  start.getTime() === end.getTime()
    ? formatShortDate(start)
    : `${formatShortDate(start)} – ${formatShortDate(end)}`;

type SelectionMode = 'idle' | 'selecting';
type ViewMode = '2-month' | '6-month' | '12-month';

// Check if a date should be hidden (before the 1st, or beyond the Saturday that
// ends the week containing the month's last day)
const shouldHideTile = (date: Date, activeStartDate: Date): boolean => {
  const displayMonth = activeStartDate.getMonth();
  const displayYear = activeStartDate.getFullYear();

  if (date < new Date(displayYear, displayMonth, 1)) {
    return true;
  }

  const lastDayOfMonth = new Date(displayYear, displayMonth + 1, 0);
  const lastDay = lastDayOfMonth.getDay();
  const daysUntilSaturday = lastDay === 6 ? 0 : (6 - lastDay + 7) % 7;
  const lastSaturdayOfWeek = new Date(displayYear, displayMonth, lastDayOfMonth.getDate() + daysUntilSaturday);

  return date > lastSaturdayOfWeek;
};

// Check if a date is from the next month
const isNextMonthDay = (date: Date, activeStartDate: Date): boolean => {
  const lastDayOfMonth = new Date(activeStartDate.getFullYear(), activeStartDate.getMonth() + 1, 0);
  return date > lastDayOfMonth;
};

const addDays = (date: Date, days: number): Date =>
  new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);

// A band (vacation or selection) starts a new visual segment at the start of
// each grid row (Sunday) and on the 1st, since earlier tiles are hidden
const isRowStart = (date: Date): boolean => date.getDay() === 0 || date.getDate() === 1;
const isRowEnd = (date: Date): boolean => date.getDay() === 6;

/** Where a tile sits within its vacation's band, for rounded ends and the label */
const vacationEdges = (
  date: Date,
  dayDataMap: Map<number, CalendarDayInfo>
): { start: boolean; end: boolean } => {
  const id = dayDataMap.get(dateToInteger(date))?.vacationId;
  if (!id) return { start: false, end: false };
  const prevId = dayDataMap.get(dateToInteger(addDays(date, -1)))?.vacationId;
  const nextId = dayDataMap.get(dateToInteger(addDays(date, 1)))?.vacationId;
  return {
    start: prevId !== id || isRowStart(date),
    end: nextId !== id || isRowEnd(date),
  };
};

interface MonthCalendarProps {
  monthDate: Date;
  dayDataMap: Map<number, CalendarDayInfo>;
  // Selection state as timestamps, already clipped to this month's visible
  // range by the parent (null when the selection doesn't touch this month).
  // Keeping these primitive lets React.memo skip re-rendering the other
  // months on every hover while a selection is in progress.
  selStartTs: number | null;
  selEndTs: number | null;
  isSelecting: boolean;
  /** Week to flash after a jump from the chart (Sunday and Saturday timestamps) */
  hlStartTs: number | null;
  hlEndTs: number | null;
  onDayClick: (date: Date) => void;
  onDayHover: (date: Date) => void;
}

const MonthCalendar = React.memo<MonthCalendarProps>(({
  monthDate,
  dayDataMap,
  selStartTs,
  selEndTs,
  isSelecting,
  hlStartTs,
  hlEndTs,
  onDayClick,
  onDayHover,
}) => {
  const getTileClassName = useCallback(
    ({ date, view, activeStartDate }: { date: Date; view: string; activeStartDate: Date }) => {
      if (view !== 'month') return '';

      const classes: string[] = [];

      // Hide tiles outside the month's last week
      if (shouldHideTile(date, activeStartDate)) {
        classes.push('react-calendar__tile--hidden');
        return classes.join(' ');
      }

      // Mark tiles from the next month with a different style
      if (isNextMonthDay(date, activeStartDate)) {
        classes.push('react-calendar__tile--next-month');
      }

      const dayInfo = dayDataMap.get(dateToInteger(date));

      if (dayInfo?.isInVacation) {
        classes.push('react-calendar__tile--vacation');
        const edges = vacationEdges(date, dayDataMap);
        if (edges.start) classes.push('vacation-start');
        if (edges.end) classes.push('vacation-end');
      }
      if (dayInfo?.isHoliday) classes.push('react-calendar__tile--holiday');
      if (dayInfo?.isRDO) classes.push('react-calendar__tile--rdo');
      if (dayInfo?.types.includes(DayType.WEEKEND))
        classes.push('react-calendar__tile--weekend');

      // Selection states
      if (selStartTs !== null && selEndTs !== null) {
        const dateTime = date.getTime();

        if (dateTime >= selStartTs && dateTime <= selEndTs) {
          classes.push('react-calendar__tile--in-selection');
          if (dateTime === selStartTs || isRowStart(date)) classes.push('selection-band-start');
          if (dateTime === selEndTs || isRowEnd(date)) classes.push('selection-band-end');
        }
        if (dateTime === selStartTs) {
          classes.push('react-calendar__tile--selection-start');
        }
        if (dateTime === selEndTs) {
          classes.push('react-calendar__tile--selection-end');
        }
      }

      if (hlStartTs !== null && hlEndTs !== null) {
        const t = date.getTime();
        if (t >= hlStartTs && t <= hlEndTs) {
          classes.push('jump-week');
          if (t === hlStartTs) classes.push('jump-week-start');
          if (t === hlEndTs) classes.push('jump-week-end');
        }
      }

      return classes.join(' ');
    },
    [dayDataMap, selStartTs, selEndTs, hlStartTs, hlEndTs]
  );

  const renderTileContent = useCallback(
    ({ date, view }: { date: Date; view: string }) => {
      if (view !== 'month') return null;

      const dayInfo = dayDataMap.get(dateToInteger(date));
      const showVacationLabel = !!dayInfo?.isInVacation && vacationEdges(date, dayDataMap).start;

      return (
        <div
          className="calendar-tile-wrapper"
          onMouseEnter={() => {
            if (isSelecting) {
              onDayHover(date);
            }
          }}
        >
          <CalendarTile dayInfo={dayInfo} showVacationLabel={showVacationLabel} />
        </div>
      );
    },
    [dayDataMap, isSelecting, onDayHover]
  );

  return (
    <Calendar
      showDoubleView={false}
      showNeighboringMonth={true}
      selectRange={false}
      tileContent={renderTileContent}
      tileClassName={getTileClassName}
      onClickDay={onDayClick}
      minDetail="month"
      maxDetail="month"
      locale="en-US"
      activeStartDate={monthDate}
      showNavigation={false}
    />
  );
});
MonthCalendar.displayName = 'MonthCalendar';

const CalendarView: React.FC<CalendarViewProps> = ({
  weeklyBalances,
  plannedVacations,
  holidays,
  userProfile,
  onAddVacation,
  onUpdateVacation,
  onDeleteVacation,
  onRestoreVacation,
  canAffordVacation,
  previewVacation,
  jumpTo,
  planId,
  placeholders = [],
  forecastEnd,
  onAddPlaceholder,
  onUpdatePlaceholder,
  onDeletePlaceholder,
  previewPlaceholder,
}) => {
  const [selectionMode, setSelectionMode] = useState<SelectionMode>('idle');
  const [startDate, setStartDate] = useState<Date | null>(null);
  const [hoverDate, setHoverDate] = useState<Date | null>(null);
  const [editingVacation, setEditingVacation] = useState<PlannedVacation | null>(
    null
  );
  const [showEditModal, setShowEditModal] = useState(false);
  const [error, setError] = useState('');
  const [recentlyDeleted, setRecentlyDeleted] = useState<PlannedVacation | null>(null);
  const [viewMode, setViewMode] = useState<ViewMode>(() => {
    const savedViewMode = localStorage.getItem('jpl-vacation-calendar-view-mode');
    return (savedViewMode as ViewMode) || '2-month';
  });
  const [activeStartDate, setActiveStartDate] = useState<Date>(new Date());
  const [transitionDirection, setTransitionDirection] = useState<'forward' | 'backward' | null>(null);

  // Calculate date range based on available weekly balances
  const dateRange = useMemo(() => {
    if (weeklyBalances.length === 0) {
      const today = new Date();
      return {
        start: new Date(today.getFullYear(), today.getMonth() - 1, 1),
        end: new Date(today.getFullYear(), today.getMonth() + 3, 0),
      };
    }

    // Use the full range of available balance data
    const firstWeek = weeklyBalances[0]!;
    const lastWeek = weeklyBalances[weeklyBalances.length - 1]!;

    return {
      start: parseDate(firstWeek.weekStartDate),
      end: parseDate(lastWeek.weekEndDate),
    };
  }, [weeklyBalances]);

  // Map data to calendar days
  const dayDataMap = useMemo(
    () =>
      mapWeeklyBalancesToDays(
        weeklyBalances,
        plannedVacations,
        holidays,
        userProfile.workSchedule,
        dateRange.start,
        dateRange.end
      ),
    [
      weeklyBalances,
      plannedVacations,
      holidays,
      userProfile.workSchedule,
      dateRange,
    ]
  );

  // Get selection range for preview
  const selectionRange = useMemo(() => {
    if (selectionMode === 'selecting' && startDate && hoverDate) {
      return {
        start: startDate < hoverDate ? startDate : hoverDate,
        end: startDate < hoverDate ? hoverDate : startDate,
      };
    }
    return null;
  }, [selectionMode, startDate, hoverDate]);

  // Live cost and balance preview for the range being selected
  const selectionPreview = useMemo(() => {
    if (!selectionRange) return null;
    const { start, end } = selectionRange;
    const days = Math.round((end.getTime() - start.getTime()) / 86400000) + 1;
    const hours = calculateVacationHoursForRange(start, end, userProfile.workSchedule, holidays);
    const overlap = plannedVacations.find(
      (v) => start <= parseDate(v.endDate) && end >= parseDate(v.startDate)
    );
    if (overlap) {
      return { start, end, days, hours, overlap, projection: null };
    }
    const projection = previewVacation({
      startDate: formatDate(start),
      endDate: formatDate(end),
    });
    return { start, end, days, hours, overlap: null, projection };
  }, [selectionRange, userProfile.workSchedule, holidays, plannedVacations, previewVacation]);

  // Delete with an Undo toast instead of a confirmation prompt
  const handleDeleteVacation = useCallback((id: string) => {
    const vacation = plannedVacations.find((v) => v.id === id);
    onDeleteVacation(id);
    if (vacation) setRecentlyDeleted(vacation);
  }, [plannedVacations, onDeleteVacation]);

  const handleUndoDelete = () => {
    if (recentlyDeleted) onRestoreVacation(recentlyDeleted);
    setRecentlyDeleted(null);
  };

  useEffect(() => {
    if (!recentlyDeleted) return;
    const timer = setTimeout(() => setRecentlyDeleted(null), UNDO_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [recentlyDeleted]);

  // Handle day click
  const handleDayClick = (date: Date) => {
    const dateKey = dateToInteger(date);
    const dayInfo = dayDataMap.get(dateKey);

    // Case 1: Second click while selecting -> Complete the range
    // This takes priority over edit so a selection can end on a date that
    // happens to fall inside an existing vacation.
    if (selectionMode === 'selecting' && startDate) {
      const [start, end] =
        date < startDate ? [date, startDate] : [startDate, date];

      // Reject ranges that overlap an existing vacation so we don't silently
      // create duplicates. The user can cancel and edit the existing one instead.
      const overlap = plannedVacations.find((v) => {
        const vStart = parseDate(v.startDate);
        const vEnd = parseDate(v.endDate);
        return start <= vEnd && end >= vStart;
      });

      if (overlap) {
        // Cancel first: cancelSelection() clears the error state, so setting
        // the message after keeps it visible (both calls batch into one render)
        cancelSelection();
        setError(
          `Selected range overlaps an existing vacation (${overlap.startDate} to ${overlap.endDate}). Edit or delete it first.`
        );
        return;
      }

      // Validate affordability
      const { canAfford, projectedBalance } = canAffordVacation({
        startDate: formatDate(start),
        endDate: formatDate(end),
      });

      if (!canAfford) {
        const hours = calculateVacationHoursForRange(
          start,
          end,
          userProfile.workSchedule,
          holidays
        );
        cancelSelection();
        setError(
          `Insufficient balance. Need ${hours}h; the projected balance would drop to ${projectedBalance.toFixed(
            2
          )}h`
        );
        return;
      }

      // Create vacation
      onAddVacation({
        startDate: formatDate(start),
        endDate: formatDate(end),
      });

      // Reset selection
      cancelSelection();
      return;
    }

    // Case 2: Idle click on existing vacation -> Edit
    if (dayInfo?.isInVacation && dayInfo.vacationId) {
      const vacation = plannedVacations.find((v) => v.id === dayInfo.vacationId);
      if (vacation) {
        setEditingVacation(vacation);
        setShowEditModal(true);
        return;
      }
    }

    // Case 3: Idle click on a free date -> Start new selection
    setSelectionMode('selecting');
    setStartDate(date);
    // Seed the hover so the preview shows a one-day range right away
    setHoverDate(date);
    setError('');
  };

  // Stable callbacks for the memoized MonthCalendar components. handleDayClick
  // closes over changing state, so it's routed through a ref to keep the
  // callback identity stable across renders.
  const handleDayClickRef = useRef(handleDayClick);
  handleDayClickRef.current = handleDayClick;
  const onDayClick = useCallback((date: Date) => {
    handleDayClickRef.current(date);
  }, []);

  const onDayHover = useCallback((date: Date) => {
    setHoverDate((prev) =>
      prev && prev.getTime() === date.getTime() ? prev : date
    );
  }, []);

  const cancelSelection = () => {
    setSelectionMode('idle');
    setStartDate(null);
    setHoverDate(null);
    setError('');
  };

  // Handle keyboard shortcuts
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // Ignore if user is typing in an input or textarea
      const target = e.target as HTMLElement;
      if (
        target.tagName === 'INPUT' ||
        target.tagName === 'TEXTAREA' ||
        target.isContentEditable
      ) {
        return;
      }

      if (e.key === 'Escape') {
        cancelSelection();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        setTransitionDirection('backward');
        setActiveStartDate(
          (prev) => new Date(prev.getFullYear(), prev.getMonth() - 1, 1)
        );
        setTimeout(() => setTransitionDirection(null), 600);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        setTransitionDirection('forward');
        setActiveStartDate(
          (prev) => new Date(prev.getFullYear(), prev.getMonth() + 1, 1)
        );
        setTimeout(() => setTransitionDirection(null), 600);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  // Booking a flexible trip in the trip finder (by id, so edits show up)
  const [bookingId, setBookingId] = useState<string | null>(null);
  const booking = bookingId ? placeholders.find((p) => p.id === bookingId) ?? null : null;
  const tripFinderRef = useRef<HTMLElement>(null);

  // An Undo or a half-made selection belongs to the plan it started in
  useEffect(() => {
    setBookingId(null);
    setRecentlyDeleted(null);
    setSelectionMode('idle');
    setStartDate(null);
    setHoverDate(null);
    setError('');
  }, [planId]);

  // Jump requested from the balance chart: show that month first, scroll the
  // calendar into view and briefly outline the week
  const calendarCardRef = useRef<HTMLDivElement>(null);
  const [highlightWeek, setHighlightWeek] = useState<{ start: number; end: number } | null>(null);
  useEffect(() => {
    if (!jumpTo) return;
    const { date, highlightWeek: flash } = jumpTo;
    setActiveStartDate(new Date(date.getFullYear(), date.getMonth(), 1));
    calendarCardRef.current?.scrollIntoView({
      behavior: prefersReducedMotion() ? 'auto' : 'smooth',
      block: 'start',
    });
    if (!flash) {
      setHighlightWeek(null);
      return;
    }
    const sunday = new Date(date.getFullYear(), date.getMonth(), date.getDate() - date.getDay());
    const saturday = new Date(sunday.getFullYear(), sunday.getMonth(), sunday.getDate() + 6);
    // Clear first so clicking the same week again restarts the animation
    setHighlightWeek(null);
    const show = requestAnimationFrame(() =>
      setHighlightWeek({ start: sunday.getTime(), end: saturday.getTime() })
    );
    const hide = setTimeout(() => setHighlightWeek(null), 3000);
    return () => {
      cancelAnimationFrame(show);
      clearTimeout(hide);
    };
  }, [jumpTo]);

  // Jump to today function
  const jumpToToday = () => {
    setActiveStartDate(new Date());
  };

  // Check if we're currently viewing today's month
  const isViewingCurrentMonth = useMemo(() => {
    const today = new Date();
    const viewMonth = activeStartDate.getMonth();
    const viewYear = activeStartDate.getFullYear();
    return viewMonth === today.getMonth() && viewYear === today.getFullYear();
  }, [activeStartDate]);

  // Handle view mode changes
  const handleViewModeChange = (mode: ViewMode) => {
    setViewMode(mode);
    localStorage.setItem('jpl-vacation-calendar-view-mode', mode);
  };

  // Handle recommendation selection
  const handleSelectRecommendation = (recommendation: VacationRecommendation) => {
    // Validate affordability
    const { canAfford, projectedBalance } = canAffordVacation({
      startDate: recommendation.startDate,
      endDate: recommendation.endDate,
    });

    if (!canAfford) {
      setError(
        `Insufficient balance. Need ${recommendation.vacationHours}h; the projected balance would drop to ${projectedBalance.toFixed(2)}h`
      );
      return;
    }

    // Add the vacation
    onAddVacation({
      startDate: recommendation.startDate,
      endDate: recommendation.endDate,
      description: `Recommended: ${recommendation.context}`,
    });

    // Jump to the vacation date on the calendar
    setActiveStartDate(parseDate(recommendation.startDate));
  };

  const handleFindDates = (trip: PlaceholderTrip) => {
    setBookingId(trip.id);
    tripFinderRef.current?.scrollIntoView({
      behavior: prefersReducedMotion() ? 'auto' : 'smooth',
      block: 'start',
    });
  };

  // Add a trip from the trip finder; booking a flexible trip replaces it
  const handleAddTrip = (option: TripOption, bookingTrip: PlaceholderTrip | null) => {
    const { canAfford, projectedBalance } = canAffordVacation(
      { startDate: option.startDate, endDate: option.endDate },
      undefined,
      bookingTrip?.id
    );
    if (!canAfford) {
      setError(`Insufficient balance. The projected balance would drop to ${projectedBalance.toFixed(2)}h`);
      return;
    }
    onAddVacation({
      startDate: option.startDate,
      endDate: option.endDate,
      ...(bookingTrip?.description ? { description: bookingTrip.description } : {}),
    });
    if (bookingTrip) {
      onDeletePlaceholder?.(bookingTrip.id);
      setBookingId(null);
    }
    setActiveStartDate(parseDate(option.startDate));
    calendarCardRef.current?.scrollIntoView({
      behavior: prefersReducedMotion() ? 'auto' : 'smooth',
      block: 'start',
    });
  };

  const monthCount = viewMode === '12-month' ? 12 : viewMode === '6-month' ? 6 : 2;

  // Step the visible months by one, with a short slide animation
  const goToMonth = (delta: number) => {
    setTransitionDirection(delta < 0 ? 'backward' : 'forward');
    setActiveStartDate(
      (prev) => new Date(prev.getFullYear(), prev.getMonth() + delta, 1)
    );
    setTimeout(() => setTransitionDirection(null), 600);
  };

  // Generate array of months for multi-month views
  const generateMonthDates = useMemo(() => {
    const dates: Date[] = [];
    const baseDate = new Date(activeStartDate);

    for (let i = 0; i < monthCount; i++) {
      const date = new Date(baseDate.getFullYear(), baseDate.getMonth() + i, 1);
      dates.push(date);
    }

    return dates;
  }, [activeStartDate, monthCount]);

  // "December 2026 – January 2027"; the short form ("Dec 2026 – Jan 2027") is
  // used for 6/12-month views and on narrow screens
  const rangeLabels = useMemo(() => {
    const first = generateMonthDates[0]!;
    const last = generateMonthDates[generateMonthDates.length - 1]!;
    const build = (month: 'long' | 'short') => {
      const fmt = (d: Date, withYear: boolean) =>
        d.toLocaleDateString('en-US', withYear ? { month, year: 'numeric' } : { month });
      return first.getFullYear() === last.getFullYear()
        ? `${fmt(first, false)} – ${fmt(last, true)}`
        : `${fmt(first, true)} – ${fmt(last, true)}`;
    };
    const short = build('short');
    return { long: monthCount > 2 ? short : build('long'), short };
  }, [generateMonthDates, monthCount]);

  // Clip selection state to each month so MonthCalendar's memo can skip months
  // the selection doesn't touch. Calendars show up to a week of the previous
  // month and up to two weeks of the next, so pad the visible range accordingly.
  const monthSelectionProps = (monthDate: Date) => {
    const visibleStart = new Date(monthDate.getFullYear(), monthDate.getMonth(), 1 - 7).getTime();
    const visibleEnd = new Date(monthDate.getFullYear(), monthDate.getMonth() + 1, 14).getTime();

    const selStartTs = selectionRange ? selectionRange.start.getTime() : null;
    const selEndTs = selectionRange ? selectionRange.end.getTime() : null;
    const selectionTouchesMonth =
      selStartTs !== null && selEndTs !== null &&
      selStartTs <= visibleEnd && selEndTs >= visibleStart;

    return {
      selStartTs: selectionTouchesMonth ? selStartTs : null,
      selEndTs: selectionTouchesMonth ? selEndTs : null,
    };
  };

  return (
    <div className="calendar-view">
      <div className="calendar-card card" ref={calendarCardRef}>
        <div className="calendar-toolbar">
          <div className="calendar-toolbar-nav">
            <div className="nav-buttons">
              <button
                onClick={() => goToMonth(-1)}
                className="icon-btn"
                title="Previous month (←)"
                aria-label="Previous month"
              >
                <ChevronLeftIcon />
              </button>
              <button
                onClick={() => goToMonth(1)}
                className="icon-btn"
                title="Next month (→)"
                aria-label="Next month"
              >
                <ChevronRightIcon />
              </button>
            </div>
            <h2 className="calendar-range-label" aria-live="polite">
              <span className="range-long">{rangeLabels.long}</span>
              <span className="range-short" aria-hidden="true">{rangeLabels.short}</span>
            </h2>
            <button
              onClick={jumpToToday}
              className="btn btn-secondary btn-sm"
              disabled={isViewingCurrentMonth}
              title={isViewingCurrentMonth ? 'Already showing the current month' : 'Jump to the current month'}
            >
              Today
            </button>
          </div>
          <div className="segmented" role="group" aria-label="Months shown">
            {VIEW_OPTIONS.map(({ mode, label, title }) => (
              <button
                key={mode}
                onClick={() => handleViewModeChange(mode)}
                aria-pressed={viewMode === mode}
                title={title}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <CalendarLegend />

        <div
          className={`month-grid month-grid--${monthCount} ${transitionDirection ? `slide-${transitionDirection}` : ''}`}
        >
          {generateMonthDates.map((monthDate) => (
            <div key={monthDate.getTime()} className="month-card">
              <div className="month-card-header">
                {monthDate.toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}
              </div>
              <MonthCalendar
                monthDate={monthDate}
                dayDataMap={dayDataMap}
                isSelecting={selectionMode === 'selecting'}
                onDayClick={onDayClick}
                onDayHover={onDayHover}
                {...monthSelectionProps(monthDate)}
                hlStartTs={highlightWeek?.start ?? null}
                hlEndTs={highlightWeek?.end ?? null}
              />
            </div>
          ))}
        </div>
      </div>

      {forecastEnd && (
        <TripFinder
          ref={tripFinderRef}
          userProfile={userProfile}
          holidays={holidays}
          plannedVacations={plannedVacations}
          placeholders={placeholders}
          weeklyBalances={weeklyBalances}
          forecastEnd={forecastEnd}
          booking={booking}
          onCancelBooking={() => setBookingId(null)}
          onAddTrip={handleAddTrip}
        />
      )}

      <VacationRecommender
        userProfile={userProfile}
        holidays={holidays}
        plannedVacations={plannedVacations}
        onSelectRecommendation={handleSelectRecommendation}
        canAffordVacation={canAffordVacation}
      />

      <VacationEditModal
        vacation={editingVacation}
        isOpen={showEditModal}
        workSchedule={userProfile.workSchedule}
        holidays={holidays}
        allVacations={plannedVacations}
        onSave={onUpdateVacation}
        onDelete={handleDeleteVacation}
        onClose={() => {
          setShowEditModal(false);
          setEditingVacation(null);
        }}
        canAffordVacation={canAffordVacation}
        previewVacation={previewVacation}
      />

      {onAddPlaceholder && onUpdatePlaceholder && onDeletePlaceholder && previewPlaceholder && (
        <PlaceholderTrips
          placeholders={placeholders}
          balanceAsOfDate={userProfile.balanceAsOfDate}
          onAdd={onAddPlaceholder}
          onUpdate={onUpdatePlaceholder}
          onDelete={(id) => {
            if (id === bookingId) setBookingId(null);
            onDeletePlaceholder(id);
          }}
          onFindDates={handleFindDates}
          previewPlaceholder={previewPlaceholder}
        />
      )}

      <VacationListByYear
        vacations={plannedVacations}
        workSchedule={userProfile.workSchedule}
        holidays={holidays}
        onEdit={(vacation) => {
          setEditingVacation(vacation);
          setShowEditModal(true);
        }}
        onDelete={handleDeleteVacation}
      />

      {/* Floating status area: fixed to the bottom of the viewport so it never
          shifts the calendar and stays visible in the 6/12-month views */}
      <div className="toast-stack">
        {selectionMode === 'selecting' && (
          <div
            className={`toast selection-toast ${
              selectionPreview && (selectionPreview.overlap || !selectionPreview.projection?.canAfford)
                ? 'is-invalid'
                : ''
            }`}
            role="status"
            aria-live="polite"
          >
            <div className="toast-body">
              {selectionPreview ? (
                <>
                  <div className="toast-title">
                    {formatRange(selectionPreview.start, selectionPreview.end)}
                    <span className="toast-meta">
                      {selectionPreview.days} {selectionPreview.days === 1 ? 'day' : 'days'} off ·{' '}
                      {selectionPreview.hours.toFixed(1)}h of vacation
                    </span>
                  </div>
                  <div className="toast-detail">
                    {selectionPreview.overlap
                      ? `Overlaps your vacation ${formatRange(
                          parseDate(selectionPreview.overlap.startDate),
                          parseDate(selectionPreview.overlap.endDate)
                        )}`
                      : selectionPreview.projection && !selectionPreview.projection.canAfford
                      ? `Not enough balance — it would drop to ${selectionPreview.projection.lowestBalance.toFixed(1)}h${
                          selectionPreview.projection.lowestBalanceWeekEnd
                            ? ` (week ending ${formatShortDate(parseDate(selectionPreview.projection.lowestBalanceWeekEnd))})`
                            : ''
                        }`
                      : selectionPreview.projection
                      ? `Balance after: ${selectionPreview.projection.balanceAfter.toFixed(1)}h${
                          selectionPreview.projection.capHoursSaved >= 0.5
                            ? ` · saves ${Math.round(selectionPreview.projection.capHoursSaved)}h from the cap`
                            : ''
                        } · click the last day to add`
                      : null}
                  </div>
                </>
              ) : (
                <div className="toast-title">Click the last day of your vacation</div>
              )}
            </div>
            <button onClick={cancelSelection} className="toast-action">
              Cancel <kbd>Esc</kbd>
            </button>
          </div>
        )}

        {error && (
          <div className="toast error-toast" role="alert">
            <div className="toast-body">{error}</div>
            <button onClick={() => setError('')} className="toast-close" aria-label="Dismiss">
              ×
            </button>
          </div>
        )}

        {recentlyDeleted && (
          <div className="toast undo-toast" role="status">
            <div className="toast-body">
              Deleted {recentlyDeleted.description ? `“${recentlyDeleted.description}” ` : 'vacation '}
              ({formatRange(parseDate(recentlyDeleted.startDate), parseDate(recentlyDeleted.endDate))})
            </div>
            <button onClick={handleUndoDelete} className="toast-action">
              Undo
            </button>
          </div>
        )}
      </div>
    </div>
  );
};

export default CalendarView;
