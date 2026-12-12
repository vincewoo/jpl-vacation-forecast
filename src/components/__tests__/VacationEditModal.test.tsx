// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import VacationEditModal from '../Calendar/VacationEditModal';
import { PlannedVacation, VacationPreview } from '../../types';

const trip: PlannedVacation = { id: 'trip', startDate: '2027-01-11', endDate: '2027-01-14', description: 'Ski week' };

const renderModal = (
  overrides: {
    allVacations?: PlannedVacation[];
    canAfford?: boolean;
    vacation?: PlannedVacation;
  } = {}
) => {
  const canAfford = overrides.canAfford ?? true;
  const preview: VacationPreview = {
    canAfford,
    lowestBalance: canAfford ? 80 : -12,
    lowestBalanceWeekEnd: canAfford ? null : '2027-01-18',
    balanceAfter: canAfford ? 110 : -12,
    capHoursSaved: 0,
  };
  const props = {
    vacation: overrides.vacation ?? trip,
    isOpen: true,
    workSchedule: { type: '9/80' as const },
    holidays: [],
    allVacations: overrides.allVacations ?? [trip],
    onSave: vi.fn(),
    onDelete: vi.fn(),
    onClose: vi.fn(),
    canAffordVacation: vi.fn(() => ({ canAfford, projectedBalance: preview.lowestBalance })),
    previewVacation: vi.fn(() => preview),
  };
  render(<VacationEditModal {...props} />);
  return { ...props, user: userEvent.setup() };
};

const setDate = async (user: ReturnType<typeof userEvent.setup>, label: string, value: string) => {
  const input = screen.getByLabelText(label);
  await user.clear(input);
  await user.type(input, value);
};

describe('VacationEditModal', () => {
  it('saves trimmed changes and closes', async () => {
    const { user, onSave, onClose } = renderModal();

    const description = screen.getByLabelText(/Description/);
    await user.clear(description);
    await user.type(description, '  Tahoe  ');
    await user.click(screen.getByLabelText('Use Personal Day (8h credit)'));
    await user.click(screen.getByRole('button', { name: 'Save changes' }));

    expect(onSave).toHaveBeenCalledWith('trip', {
      startDate: '2027-01-11',
      endDate: '2027-01-14',
      description: 'Tahoe',
      personalDayUsed: true,
    });
    expect(onClose).toHaveBeenCalled();
  });

  it('shows the hours and the balance after the trip, net of the Personal Day', async () => {
    const { user } = renderModal();
    expect(screen.getByText('36.0h')).toBeInTheDocument();
    expect(screen.getByText('110.0h')).toBeInTheDocument();

    await user.click(screen.getByLabelText('Use Personal Day (8h credit)'));
    expect(screen.getByText('28.0h')).toBeInTheDocument();
  });

  it('rejects dates that overlap another vacation', async () => {
    const other: PlannedVacation = { id: 'other', startDate: '2027-01-18', endDate: '2027-01-19' };
    const { user, onSave } = renderModal({ allVacations: [trip, other] });

    await setDate(user, 'End date', '2027-01-18');
    await user.click(screen.getByRole('button', { name: 'Save changes' }));

    expect(screen.getByRole('alert')).toHaveTextContent('overlap another vacation');
    expect(onSave).not.toHaveBeenCalled();
  });

  it('allows only one Personal Day per year', async () => {
    const other: PlannedVacation = {
      id: 'other',
      startDate: '2027-06-01',
      endDate: '2027-06-02',
      personalDayUsed: true,
    };
    const { user, onSave } = renderModal({ allVacations: [trip, other] });

    await user.click(screen.getByLabelText('Use Personal Day (8h credit)'));
    await user.click(screen.getByRole('button', { name: 'Save changes' }));

    expect(screen.getByRole('alert')).toHaveTextContent('Personal Day for 2027 is already applied');
    expect(onSave).not.toHaveBeenCalled();
  });

  it('warns and blocks saving when the balance would go negative', async () => {
    const { user, onSave } = renderModal({ canAfford: false });

    expect(screen.getByText(/Not enough balance — it would drop to -12\.0h/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Save changes' }));

    expect(screen.getByRole('alert')).toHaveTextContent('Cannot afford this change');
    expect(onSave).not.toHaveBeenCalled();
  });

  it('deletes and closes', async () => {
    const { user, onDelete, onClose } = renderModal();
    await user.click(screen.getByRole('button', { name: /Delete/ }));
    expect(onDelete).toHaveBeenCalledWith('trip');
    expect(onClose).toHaveBeenCalled();
  });
});
