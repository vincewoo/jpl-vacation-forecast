import { describe, expect, it } from 'vitest';
import { buildVacationsIcs, escapeIcsText, foldIcsLine } from '../icsExport';

const NOW = new Date(Date.UTC(2026, 11, 12, 18, 30, 5));

describe('buildVacationsIcs', () => {
  const ics = buildVacationsIcs(
    [
      {
        vacation: { id: 'abc', startDate: '2027-03-15', endDate: '2027-03-19', description: 'Spring trip', personalDayUsed: true },
        hours: 28,
      },
      { vacation: { id: 'def', startDate: '2027-12-31', endDate: '2027-12-31' }, hours: 8.5 },
    ],
    NOW
  );
  const lines = ics.split('\r\n');

  it('wraps events in a VCALENDAR with CRLF line endings', () => {
    expect(lines[0]).toBe('BEGIN:VCALENDAR');
    expect(ics.endsWith('END:VCALENDAR\r\n')).toBe(true);
    expect(ics.replace(/\r\n/g, '')).not.toMatch(/\n/);
    expect(lines.filter((l) => l === 'BEGIN:VEVENT')).toHaveLength(2);
  });

  it('writes all-day events with an exclusive end date', () => {
    expect(lines).toContain('DTSTART;VALUE=DATE:20270315');
    expect(lines).toContain('DTEND;VALUE=DATE:20270320');
  });

  it('rolls the end date over a year boundary', () => {
    expect(lines).toContain('DTSTART;VALUE=DATE:20271231');
    expect(lines).toContain('DTEND;VALUE=DATE:20280101');
  });

  it('uses stable UIDs, a UTC DTSTAMP and a default summary', () => {
    expect(lines).toContain('UID:abc@jpl-vacation-forecast');
    expect(lines).toContain('DTSTAMP:20261212T183005Z');
    expect(lines).toContain('SUMMARY:Spring trip');
    expect(lines).toContain('SUMMARY:Vacation');
  });

  it('describes hours and the Personal Day', () => {
    expect(lines).toContain('DESCRIPTION:28h of vacation\\nPersonal Day applied (8h credit)');
    expect(lines).toContain('DESCRIPTION:8.5h of vacation');
  });
});

describe('escapeIcsText', () => {
  it('escapes special characters', () => {
    expect(escapeIcsText('a,b;c\\d\ne')).toBe('a\\,b\\;c\\\\d\\ne');
  });
});

describe('foldIcsLine', () => {
  it('leaves short lines alone', () => {
    expect(foldIcsLine('SUMMARY:Short')).toBe('SUMMARY:Short');
  });

  it('folds long lines at 75 octets without splitting characters', () => {
    const line = 'SUMMARY:' + 'é'.repeat(60);
    const folded = foldIcsLine(line);
    const encoder = new TextEncoder();
    for (const part of folded.split('\r\n')) {
      expect(encoder.encode(part).length).toBeLessThanOrEqual(75);
    }
    expect(folded.replace(/\r\n /g, '')).toBe(line);
  });
});
