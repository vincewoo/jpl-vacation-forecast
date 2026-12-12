// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import BalanceChart from '../BalanceChart/BalanceChart';
import { calculateWeeklyBalances } from '../../utils/balanceCalculator';
import { PROFILE, TODAY } from '../../test/appHelpers';
import type { PlanForecast } from '../../hooks/useVacationPlans';

const forecast = (vacations: { id: string; startDate: string; endDate: string }[]) =>
  calculateWeeklyBalances(PROFILE, new Date(2026, 10, 29), new Date(2029, 11, 31), vacations, []);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(TODAY);
});

afterEach(() => {
  vi.useRealTimers();
});

describe('BalanceChart table view', () => {
  it('lists month-end balances and hours used, and links months to the calendar', async () => {
    const user = userEvent.setup();
    const onShowInCalendar = vi.fn();
    render(
      <BalanceChart
        userProfile={PROFILE}
        weeklyBalances={forecast([{ id: 'a', startDate: '2027-03-15', endDate: '2027-03-19' }])}
        onShowInCalendar={onShowInCalendar}
      />
    );

    await user.click(screen.getByRole('button', { name: 'Table' }));
    const table = screen.getByRole('table');
    const march = within(table).getByRole('row', { name: /March 2027/ });
    // Mon–Fri with an RDO Friday on 9/80: 4 × 9h
    expect(march).toHaveTextContent('36.0h');

    await user.click(within(march).getByRole('button', { name: 'March 2027' }));
    expect(onShowInCalendar).toHaveBeenCalledWith(new Date(2027, 2, 1), false);
  });

  it('switches the range', async () => {
    const user = userEvent.setup();
    render(<BalanceChart userProfile={PROFILE} weeklyBalances={forecast([])} />);
    await user.click(screen.getByRole('button', { name: 'Table' }));
    const rowsFor = () => screen.getAllByRole('row').length - 1; // minus the header

    const twoYears = rowsFor();
    await user.click(screen.getByRole('button', { name: '1 yr' }));
    expect(rowsFor()).toBeLessThan(twoYears);
  });

  it('compares plans in the table with one column per plan', async () => {
    const user = userEvent.setup();
    const plans: PlanForecast[] = [
      { id: 'a', name: 'My plan', slot: 0, isActive: true, weeklyBalances: forecast([]) },
      {
        id: 'b',
        name: 'Long trip',
        slot: 1,
        isActive: false,
        weeklyBalances: forecast([{ id: 'x', startDate: '2027-01-04', endDate: '2027-01-29' }]),
      },
    ];
    render(<BalanceChart userProfile={PROFILE} weeklyBalances={plans[0]!.weeklyBalances} planForecasts={plans} />);

    await user.click(screen.getByRole('button', { name: 'Table' }));
    const headers = screen.getAllByRole('columnheader').map((th) => th.textContent);
    expect(headers).toEqual(['Month', 'My plan', 'Long trip']);

    // The long trip leaves "Long trip" lower at the end of January
    const january = screen.getByRole('row', { name: /January 2027/ });
    const [mine, longTrip] = within(january)
      .getAllByRole('cell')
      .map((td) => parseFloat(td.textContent ?? ''));
    expect(longTrip).toBeLessThan(mine!);

    // "This plan" goes back to the single-plan table
    await user.click(screen.getByRole('button', { name: 'This plan' }));
    expect(screen.getAllByRole('columnheader').map((th) => th.textContent)).toEqual([
      'Month',
      'Hours used',
      'Balance at month end',
    ]);
  });
});
