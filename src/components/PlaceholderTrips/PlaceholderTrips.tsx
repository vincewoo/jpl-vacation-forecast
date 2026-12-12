import React, { useState } from 'react';
import { PlaceholderTrip } from '../../types';
import { formatDate, parseDate } from '../../utils/dateUtils';
import { PencilIcon, PlusIcon, SearchIcon, TrashIcon } from '../Icons/Icons';
import PlaceholderTripDialog from './PlaceholderTripDialog';
import './PlaceholderTrips.css';

interface PlaceholderTripsProps {
  placeholders: PlaceholderTrip[];
  balanceAsOfDate: string;
  onAdd: (trip: Omit<PlaceholderTrip, 'id'>) => void;
  onUpdate: (id: string, trip: Omit<PlaceholderTrip, 'id'>) => void;
  onDelete: (id: string) => void;
  /** Look for dates in the trip's window (the trip finder) */
  onFindDates: (trip: PlaceholderTrip) => void;
  previewPlaceholder: React.ComponentProps<typeof PlaceholderTripDialog>['previewPlaceholder'];
}

const formatShort = (date: Date): string => date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });

const formatWindow = (trip: PlaceholderTrip): string => {
  const start = parseDate(trip.windowStart);
  const end = parseDate(trip.windowEnd);
  return start.getFullYear() === end.getFullYear()
    ? `${formatShort(start)} – ${formatShort(end)}, ${end.getFullYear()}`
    : `${formatShort(start)}, ${start.getFullYear()} – ${formatShort(end)}, ${end.getFullYear()}`;
};

/** Trips without fixed dates: their hours are held in the forecast until booked. */
const PlaceholderTrips: React.FC<PlaceholderTripsProps> = ({
  placeholders,
  balanceAsOfDate,
  onAdd,
  onUpdate,
  onDelete,
  onFindDates,
  previewPlaceholder,
}) => {
  // null: closed; 'new': adding; otherwise the trip being edited
  const [editing, setEditing] = useState<PlaceholderTrip | 'new' | null>(null);
  const todayStr = formatDate(new Date());
  const sorted = [...placeholders].sort((a, b) => a.windowStart.localeCompare(b.windowStart));

  return (
    <section className="placeholder-trips card" aria-labelledby="placeholder-trips-title">
      <header className="placeholder-trips-header">
        <div>
          <h3 id="placeholder-trips-title">Flexible trips</h3>
          {placeholders.length === 0 && (
            <p className="placeholder-trips-intro">
              Not sure of the dates yet? Hold hours for a trip sometime in a date range, and the forecast keeps
              them aside.
            </p>
          )}
        </div>
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => setEditing('new')}>
          <PlusIcon />
          Hold time
        </button>
      </header>

      {sorted.length > 0 && (
        <ul className="placeholder-rows">
          {sorted.map((trip) => {
            const passed = trip.windowEnd < todayStr;
            // Same rule as the forecast: held from the window start, or the balance date if later
            const heldFrom = trip.windowStart > balanceAsOfDate ? trip.windowStart : balanceAsOfDate;
            return (
              <li key={trip.id} className={`placeholder-row ${passed ? 'is-passed' : ''}`}>
                <span className="placeholder-row-bar" aria-hidden="true" />
                <div className="placeholder-row-text">
                  <span className="placeholder-row-name">{trip.description || 'Flexible trip'}</span>
                  <span className="placeholder-row-window">
                    {trip.days} days off sometime {formatWindow(trip)}
                  </span>
                </div>
                <span className="placeholder-row-meta">
                  {passed ? (
                    <span className="placeholder-chip passed">Window passed</span>
                  ) : (
                    <span title={`Taken out of the forecast on ${parseDate(heldFrom).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}`}>
                      {trip.hours.toFixed(trip.hours % 1 ? 1 : 0)}h held
                    </span>
                  )}
                </span>
                <div className="placeholder-actions">
                  {!passed && (
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => onFindDates(trip)}
                      aria-label={`Find dates for ${trip.description || 'flexible trip'}`}
                    >
                      <SearchIcon />
                      Find dates
                    </button>
                  )}
                  <button
                    type="button"
                    className="icon-btn icon-btn-sm"
                    onClick={() => setEditing(trip)}
                    aria-label="Edit flexible trip"
                    title="Edit"
                  >
                    <PencilIcon />
                  </button>
                  <button
                    type="button"
                    className="icon-btn icon-btn-sm danger"
                    onClick={() => onDelete(trip.id)}
                    aria-label="Delete flexible trip"
                    title="Delete"
                  >
                    <TrashIcon />
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <PlaceholderTripDialog
        isOpen={editing !== null}
        placeholder={editing === 'new' ? null : editing}
        previewPlaceholder={previewPlaceholder}
        onCancel={() => setEditing(null)}
        onSave={(trip) => {
          if (editing && editing !== 'new') onUpdate(editing.id, trip);
          else onAdd(trip);
          setEditing(null);
        }}
      />
    </section>
  );
};

export default PlaceholderTrips;
