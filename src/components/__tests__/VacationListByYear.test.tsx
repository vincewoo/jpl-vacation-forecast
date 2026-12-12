// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import VacationListByYear from '../Calendar/VacationListByYear';
import { TODAY } from '../../test/appHelpers';

const VACATIONS = [
  { id: 'past', startDate: '2026-11-02', endDate: '2026-11-03', description: 'Old trip' },
  { id: 'next', startDate: '2027-03-15', endDate: '2027-03-19', description: 'Spring trip', personalDayUsed: true },
];

const renderList = () => {
  const props = {
    vacations: VACATIONS,
    workSchedule: { type: '9/80' as const },
    holidays: [],
    onEdit: vi.fn(),
    onDelete: vi.fn(),
  };
  render(<VacationListByYear {...props} />);
  return { ...props, user: userEvent.setup() };
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(TODAY);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('VacationListByYear', () => {
  it('shows upcoming trips with net hours and hides past ones behind a toggle', async () => {
    const { user } = renderList();
    expect(screen.getByText('1 upcoming · 28.0h')).toBeInTheDocument();
    expect(screen.queryByText('Old trip')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Past vacations/ }));
    expect(screen.getByText('Old trip')).toBeInTheDocument();
  });

  it('exports only upcoming trips as an .ics file', async () => {
    const blobs: Blob[] = [];
    // jsdom has no object URLs; capture the blob instead
    URL.createObjectURL = vi.fn((blob: Blob) => {
      blobs.push(blob);
      return 'blob:test';
    });
    URL.revokeObjectURL = vi.fn();
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});

    const { user } = renderList();
    await user.click(screen.getByRole('button', { name: /Export/ }));

    expect(click).toHaveBeenCalled();
    expect(blobs).toHaveLength(1);
    const ics = await blobs[0]!.text();
    expect(ics).toContain('SUMMARY:Spring trip');
    expect(ics).toContain('DESCRIPTION:28h of vacation');
    expect(ics).not.toContain('Old trip');
  });
});
