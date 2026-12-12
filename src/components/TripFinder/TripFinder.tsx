import React, { forwardRef, useEffect, useMemo, useState } from 'react';
import { Holiday, PlaceholderTrip, PlannedVacation, UserProfile, WeeklyBalance } from '../../types';
import { calculateWeeklyBalances } from '../../utils/balanceCalculator';
import { formatDate, parseDate } from '../../utils/dateUtils';
import {
  createTripChecker,
  findEarliestTrip,
  findLongestTrip,
  StartDay,
  TripOption,
} from '../../utils/tripFinder';
import { CloseIcon, PlusIcon, RulerIcon } from '../Icons/Icons';
import './TripFinder.css';

type Mode = 'longest' | 'earliest';

interface TripFinderProps {
  userProfile: UserProfile;
  holidays: Holiday[];
  plannedVacations: PlannedVacation[];
  placeholders: PlaceholderTrip[];
  weeklyBalances: WeeklyBalance[];
  forecastEnd: Date;
  /** A flexible trip being booked: search its window, without its held hours */
  booking: PlaceholderTrip | null;
  onCancelBooking: () => void;
  onAddTrip: (option: TripOption, booking: PlaceholderTrip | null) => void;
}

// How far ahead "earliest" searches, and the longest trip "longest" looks for
const SEARCH_MONTHS = 24;
const MAX_TRIP_DAYS = 60;

const addDays = (date: Date, days: number): Date =>
  new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);

const formatDay = (dateStr: string): string =>
  parseDate(dateStr).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });

const formatRange = (option: TripOption): string => `${formatDay(option.startDate)} – ${formatDay(option.endDate)}`;

const formatHours = (hours: number): string => `${hours.toFixed(hours % 1 ? 1 : 0)}h`;

/** "How much can I take?": the longest trip from a date, or the earliest date for an N-day trip. */
const TripFinder = forwardRef<HTMLElement, TripFinderProps>(function TripFinder(
  {
    userProfile,
    holidays,
    plannedVacations,
    placeholders,
    weeklyBalances,
    forecastEnd,
    booking,
    onCancelBooking,
    onAddTrip,
  },
  ref
) {
  // Searches start today, or at the balance date if that's later
  const firstDay = useMemo(() => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const asOf = parseDate(userProfile.balanceAsOfDate);
    return asOf > today ? asOf : today;
  }, [userProfile.balanceAsOfDate]);
  const firstDayStr = formatDate(firstDay);

  const [mode, setMode] = useState<Mode>('longest');
  // Default start: the next Monday
  const [startDate, setStartDate] = useState(() =>
    formatDate(addDays(firstDay, ((8 - firstDay.getDay()) % 7) || 7))
  );
  const [days, setDays] = useState('7');
  const [startDay, setStartDay] = useState<StartDay>('any');
  const [notBefore, setNotBefore] = useState(firstDayStr);

  // Booking a flexible trip: search its window for its length
  useEffect(() => {
    if (!booking) return;
    setMode('earliest');
    setDays(String(booking.days));
    setStartDay('any');
    setNotBefore(booking.windowStart > firstDayStr ? booking.windowStart : firstDayStr);
  }, [booking, firstDayStr]);

  // The forecast the trip is added to; when booking, without the trip's held hours
  const baseline = useMemo(() => {
    if (!booking) return weeklyBalances;
    return calculateWeeklyBalances(
      userProfile,
      parseDate(userProfile.balanceAsOfDate),
      forecastEnd,
      plannedVacations,
      holidays,
      undefined,
      placeholders.filter((p) => p.id !== booking.id)
    );
  }, [booking, weeklyBalances, userProfile, forecastEnd, plannedVacations, holidays, placeholders]);

  const check = useMemo(
    () => createTripChecker(baseline, userProfile.currentBalance, userProfile.workSchedule, holidays),
    [baseline, userProfile.currentBalance, userProfile.workSchedule, holidays]
  );

  // If the plan already dips below zero, no trip fits until that's fixed
  const planLowest = useMemo(() => {
    let lowest = { balance: userProfile.currentBalance, weekEnd: null as string | null };
    for (const w of baseline) {
      if (w.endingBalance < lowest.balance) lowest = { balance: w.endingBalance, weekEnd: w.weekEndDate };
    }
    return lowest;
  }, [baseline, userProfile.currentBalance]);
  const planIsNegative = planLowest.balance < 0;

  const searchEnd = useMemo(() => {
    const twoYears = new Date(firstDay.getFullYear(), firstDay.getMonth() + SEARCH_MONTHS, firstDay.getDate());
    return twoYears < forecastEnd ? twoYears : forecastEnd;
  }, [firstDay, forecastEnd]);

  const longest = useMemo(() => {
    if (mode !== 'longest' || !/^\d{4}-\d{2}-\d{2}$/.test(startDate) || startDate < firstDayStr) return null;
    return findLongestTrip(check, parseDate(startDate), {
      vacations: plannedVacations,
      workSchedule: userProfile.workSchedule,
      holidays,
      forecastEnd,
      maxDays: MAX_TRIP_DAYS,
    });
  }, [mode, startDate, firstDayStr, check, plannedVacations, userProfile.workSchedule, holidays, forecastEnd]);

  const dayCount = Number(days);
  const validDays = Number.isInteger(dayCount) && dayCount >= 1 && dayCount <= MAX_TRIP_DAYS;
  const earliestFrom = /^\d{4}-\d{2}-\d{2}$/.test(notBefore) && notBefore > firstDayStr ? parseDate(notBefore) : firstDay;
  const latestEnd = booking ? parseDate(booking.windowEnd) : searchEnd;

  const earliest = useMemo(() => {
    if (mode !== 'earliest' || !validDays) return null;
    return findEarliestTrip(check, {
      days: dayCount,
      from: earliestFrom,
      latestEnd,
      vacations: plannedVacations,
      startDay,
    });
    // earliestFrom/latestEnd are derived from the strings below
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, validDays, dayCount, check, notBefore, firstDayStr, booking, searchEnd, plannedVacations, startDay]);

  const renderOption = (option: TripOption, headline: React.ReactNode, extra?: React.ReactNode) => (
    <div className="trip-result" role="status" aria-live="polite">
      <div className="trip-result-text">
        <div className="trip-result-headline">{headline}</div>
        <div className="trip-result-dates">{formatRange(option)}</div>
        <div className="trip-result-meta">
          Uses {formatHours(option.hours)} · balance after {option.balanceAfter.toFixed(1)}h
          {option.lowestFromTrip < option.balanceAfter - 0.05 &&
            ` · lowest later ${option.lowestFromTrip.toFixed(1)}h`}
        </div>
        {extra}
      </div>
      <button type="button" className="btn btn-primary btn-sm" onClick={() => onAddTrip(option, booking)}>
        <PlusIcon />
        {booking ? 'Book these dates' : 'Add to calendar'}
      </button>
    </div>
  );

  const renderLongest = () => {
    if (!longest) return null;
    if (longest.kind === 'overlap') {
      return (
        <p className="trip-message" role="status">
          That day is already part of {longest.vacation.description ? `“${longest.vacation.description}”` : 'a planned vacation'}.
        </p>
      );
    }
    if (longest.kind === 'cannot-afford') {
      return (
        <p className="trip-message" role="status">
          Not even one day fits from {formatDay(startDate)} — the balance would go below zero. Try a later date.
        </p>
      );
    }
    const { option, limitedBy } = longest;
    const reason =
      limitedBy === 'balance'
        ? 'One more workday would take your balance below zero.'
        : limitedBy === 'next-vacation'
          ? 'Ends right before your next planned vacation.'
          : limitedBy === 'max-length'
            ? `Showing up to ${MAX_TRIP_DAYS} days — you could go longer.`
            : 'Ends where the forecast does.';
    return renderOption(
      option,
      <>
        Up to <strong>{option.days} days off</strong>
      </>,
      <div className="trip-result-reason">{reason}</div>
    );
  };

  const renderEarliest = () => {
    if (!validDays) {
      return <p className="trip-message">Enter 1 to {MAX_TRIP_DAYS} days.</p>;
    }
    if (!earliest) {
      return (
        <p className="trip-message" role="status">
          No {dayCount}-day trip fits {booking ? 'in this window' : `before ${formatDay(formatDate(latestEnd))}`} — the
          balance or other vacations get in the way.
          {booking && ' Try fewer days, or keep holding the time and check back later.'}
        </p>
      );
    }
    const goesToday = earliest.startDate === firstDayStr;
    return renderOption(
      earliest,
      goesToday ? (
        <>
          You can go <strong>right away</strong>
        </>
      ) : (
        <>
          Earliest: <strong>{formatDay(earliest.startDate)}</strong>
        </>
      ),
      <button
        type="button"
        className="trip-later-link"
        onClick={() => setNotBefore(formatDate(addDays(parseDate(earliest.startDate), 1)))}
      >
        Show later dates
      </button>
    );
  };

  return (
    <section ref={ref} className="trip-finder card" aria-labelledby="trip-finder-title">
      <header className="trip-finder-header">
        <span className="trip-finder-icon" aria-hidden="true">
          <RulerIcon />
        </span>
        <div>
          <h2 id="trip-finder-title">How much can I take?</h2>
          <p>Checked against your whole forecast, including the trips you've already planned.</p>
        </div>
      </header>

      {booking ? (
        <div className="trip-booking">
          <span>
            Finding dates for <strong>{booking.description || 'your flexible trip'}</strong>: {booking.days} days
            between {formatDay(booking.windowStart)} and {formatDay(booking.windowEnd)}. Its held hours are freed when
            you book.
          </span>
          <button type="button" className="icon-btn icon-btn-sm" onClick={onCancelBooking} aria-label="Stop finding dates">
            <CloseIcon />
          </button>
        </div>
      ) : (
        <div className="segmented trip-mode" role="group" aria-label="What to find">
          <button type="button" aria-pressed={mode === 'longest'} onClick={() => setMode('longest')}>
            Longest trip from a date
          </button>
          <button type="button" aria-pressed={mode === 'earliest'} onClick={() => setMode('earliest')}>
            Earliest date for a trip
          </button>
        </div>
      )}

      {planIsNegative ? (
        <p className="trip-message warning" role="status">
          Your plan already goes below zero
          {planLowest.weekEnd ? ` (${planLowest.balance.toFixed(1)}h the week ending ${formatDay(planLowest.weekEnd)})` : ''}.
          Shorten or move a trip first.
        </p>
      ) : mode === 'longest' ? (
        <>
          <div className="trip-fields">
            <div className="field">
              <label htmlFor="trip-start">Leaving on</label>
              <input
                id="trip-start"
                type="date"
                min={firstDayStr}
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
              />
            </div>
          </div>
          {renderLongest()}
        </>
      ) : (
        <>
          <div className="trip-fields">
            <div className="field">
              <label htmlFor="trip-days">Days off in a row</label>
              <input
                id="trip-days"
                type="number"
                inputMode="numeric"
                min={1}
                max={MAX_TRIP_DAYS}
                value={days}
                onChange={(e) => setDays(e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="trip-start-day">Starting on</label>
              <select id="trip-start-day" value={startDay} onChange={(e) => setStartDay(e.target.value as StartDay)}>
                <option value="any">Any day</option>
                <option value="saturday">A Saturday</option>
                <option value="monday">A Monday</option>
              </select>
            </div>
            <div className="field">
              <label htmlFor="trip-not-before">No earlier than</label>
              <input
                id="trip-not-before"
                type="date"
                min={firstDayStr}
                max={booking?.windowEnd}
                value={notBefore}
                onChange={(e) => setNotBefore(e.target.value)}
              />
            </div>
          </div>
          {renderEarliest()}
        </>
      )}
    </section>
  );
});

export default TripFinder;
