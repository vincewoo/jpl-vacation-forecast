import { PlannedVacation } from '../types';
import { parseDate } from './dateUtils';

/**
 * iCalendar (RFC 5545) export of planned vacations as all-day events.
 *
 * Each event's UID is derived from the vacation's id, so importing the file
 * again updates the same events in Google Calendar / Outlook / Apple Calendar
 * instead of creating duplicates.
 */

export interface IcsVacation {
  vacation: PlannedVacation;
  /** Net vacation hours (after any Personal Day credit) */
  hours: number;
}

const UID_DOMAIN = 'jpl-vacation-forecast';

/** YYYYMMDD from local date components (see CLAUDE.md: never UTC for dates) */
const icsDate = (date: Date): string =>
  `${date.getFullYear()}${String(date.getMonth() + 1).padStart(2, '0')}${String(date.getDate()).padStart(2, '0')}`;

/**
 * DTSTAMP is a moment in time, not a calendar date, and RFC 5545 requires it
 * in UTC ("...Z"), so this is the one place a UTC conversion is correct.
 */
const icsTimestamp = (date: Date): string =>
  date.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');

/** Escape TEXT values: backslash, semicolon, comma and newlines */
export const escapeIcsText = (text: string): string =>
  text
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r?\n/g, '\\n');

/** Fold lines longer than 75 octets (UTF-8) with CRLF + space */
export const foldIcsLine = (line: string): string => {
  const encoder = new TextEncoder();
  if (encoder.encode(line).length <= 75) return line;
  const parts: string[] = [];
  let current = '';
  let currentBytes = 0;
  for (const char of line) {
    const bytes = encoder.encode(char).length;
    // Continuation lines start with a space, which counts toward the 75
    const limit = parts.length === 0 ? 75 : 74;
    if (currentBytes + bytes > limit) {
      parts.push(current);
      current = '';
      currentBytes = 0;
    }
    current += char;
    currentBytes += bytes;
  }
  parts.push(current);
  return parts.join('\r\n ');
};

const formatHours = (hours: number): string =>
  Number.isInteger(hours) ? `${hours}` : hours.toFixed(1);

export const buildVacationsIcs = (items: IcsVacation[], now: Date = new Date()): string => {
  const stamp = icsTimestamp(now);
  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//JPL Vacation Forecast//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'X-WR-CALNAME:Planned vacations',
  ];

  for (const { vacation, hours } of items) {
    const start = parseDate(vacation.startDate);
    const end = parseDate(vacation.endDate);
    // All-day DTEND is exclusive: the day after the last day off
    const endExclusive = new Date(end.getFullYear(), end.getMonth(), end.getDate() + 1);

    const details = [`${formatHours(hours)}h of vacation`];
    if (vacation.personalDayUsed) details.push('Personal Day applied (8h credit)');

    lines.push(
      'BEGIN:VEVENT',
      `UID:${vacation.id}@${UID_DOMAIN}`,
      `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${icsDate(start)}`,
      `DTEND;VALUE=DATE:${icsDate(endExclusive)}`,
      `SUMMARY:${escapeIcsText(vacation.description?.trim() || 'Vacation')}`,
      `DESCRIPTION:${escapeIcsText(details.join('\n'))}`,
      // Show as busy / out of office rather than free
      'TRANSP:OPAQUE',
      'X-MICROSOFT-CDO-BUSYSTATUS:OOF',
      'X-MICROSOFT-CDO-ALLDAYEVENT:TRUE',
      'END:VEVENT'
    );
  }

  lines.push('END:VCALENDAR');
  return lines.map(foldIcsLine).join('\r\n') + '\r\n';
};

/** Save the calendar as a file in the browser */
export const downloadIcs = (ics: string, filename: string): void => {
  const blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  // Give the browser a moment to start the download before revoking
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};
