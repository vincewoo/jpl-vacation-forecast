// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import { PROFILE, renderApp, seedStorage } from '../../test/appHelpers';

afterEach(() => {
  vi.useRealTimers();
});

const storedProfile = () => JSON.parse(window.localStorage.getItem('jpl-vacation-user-profile') ?? 'null');

describe('update balance', () => {
  it('shows the drift from the forecast and saves the new balance without touching the rest', async () => {
    const trips = [{ id: 'a', startDate: '2027-01-11', endDate: '2027-01-14', description: 'Ski week' }];
    seedStorage(trips);
    const { user } = renderApp();

    await user.click(screen.getByRole('button', { name: 'Update balance' }));
    const dialog = screen.getByRole('dialog', { name: 'Update balance' });
    // Defaults to the last Sunday before "today" (Sat Dec 12, 2026)
    expect(within(dialog).getByLabelText('As of')).toHaveValue('2026-12-06');

    await user.type(within(dialog).getByLabelText('Balance'), '140');
    const status = within(dialog).getByRole('status');
    expect(status).toHaveTextContent(/The forecast expected 145\.\dh on Dec 6, 2026/);
    expect(status).toHaveTextContent(/−5\.\dh less than forecast/);

    await user.click(within(dialog).getByRole('button', { name: 'Save balance' }));
    expect(screen.queryByRole('dialog', { name: 'Update balance' })).not.toBeInTheDocument();

    expect(storedProfile()).toEqual({
      ...PROFILE,
      currentBalance: 140,
      balanceAsOfDate: '2026-12-06',
      personalDayUsedInStartYear: false,
    });
    expect(JSON.parse(window.localStorage.getItem('jpl-vacation-planned-vacations')!)).toEqual(trips);
    expect(screen.getByText('from 140.0h on Dec 6, 2026')).toBeInTheDocument();
  });

  it('is also in the header menu, and rejects a balance over the cap', async () => {
    seedStorage();
    const { user } = renderApp();

    await user.click(screen.getByRole('button', { name: 'More options' }));
    await user.click(screen.getByRole('menuitem', { name: /Update balance/ }));
    const dialog = screen.getByRole('dialog', { name: 'Update balance' });

    await user.type(within(dialog).getByLabelText('Balance'), '400');
    await user.click(within(dialog).getByRole('button', { name: 'Save balance' }));
    expect(within(dialog).getByRole('alert')).toHaveTextContent("can't be more than the 320h cap");
    expect(storedProfile().currentBalance).toBe(PROFILE.currentBalance);

    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog', { name: 'Update balance' })).not.toBeInTheDocument();
  });

  it('nudges when the balance is more than a month old', () => {
    seedStorage([], {
      'jpl-vacation-user-profile': { ...PROFILE, balanceAsOfDate: '2026-10-04' },
    });
    renderApp();
    expect(screen.getByText(/on Oct 4, 2026 — time to update\?/)).toBeInTheDocument();
  });
});

describe('use it or lose it planner', () => {
  it('stays hidden when the forecast never hits the cap', async () => {
    seedStorage([{ id: 'a', startDate: '2027-07-12', endDate: '2027-07-16', description: 'Summer' }], {
      'jpl-vacation-user-profile': { ...PROFILE, currentBalance: 5 },
    });
    const { user } = renderApp();
    expect(screen.queryByRole('region', { name: 'Use it or lose it' })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Show vacation recommendations' }));
    expect(await screen.findAllByRole('button', { name: /Add/ })).not.toHaveLength(0);
    expect(screen.queryByText(/Saves \d+h from the cap|otherwise lose/)).not.toBeInTheDocument();
  });

  it('gives a deadline for each year that loses hours', async () => {
    seedStorage([], { 'jpl-vacation-user-profile': { ...PROFILE, currentBalance: 200 } });
    const { user } = renderApp();

    const planner = screen.getByRole('region', { name: 'Use it or lose it' });
    expect(planner).toHaveTextContent(/you'll lose \d+\.\dh to the 320h cap over the next 2 years/);
    const items = within(planner).getAllByRole('listitem');
    expect(items.map((li) => li.querySelector('.cap-planner-year')?.textContent)).toEqual(['2027', '2028']);
    expect(items[0]).toHaveTextContent(
      /\d+\.\dh lost starting the week ending \w{3} \d+, 2027Use \d+\.\dh \(about \d+ workdays?\) by then to keep all of it/
    );
    // Later years come on top of the earlier ones
    expect(items[1]).toHaveTextContent(/Use another \d+\.\dh/);

    await user.click(within(items[0]!).getByRole('button', { name: 'Show in calendar' }));
    expect(document.querySelectorAll('.jump-week').length).toBeGreaterThan(0);
  });

  it('says what each week costs when it is too late to save it all', async () => {
    seedStorage([], { 'jpl-vacation-user-profile': { ...PROFILE, currentBalance: 300 } });
    const { user } = renderApp();

    const planner = screen.getByRole('region', { name: 'Use it or lose it' });
    const items = within(planner).getAllByRole('listitem');
    // The Dec 31 Personal Day rollover week is shown on its Saturday, Jan 2 2027
    expect(items[0]).toHaveTextContent(/^2027.*lost starting the week ending Jan 3, 2027/);
    expect(items[0]).toHaveTextContent(/Book time off soon — each week at the cap loses about 2\.\dh/);

    // Every pick only uses hours the cap would take: one note, not a tag on each
    await user.click(screen.getByRole('button', { name: 'Show vacation recommendations' }));
    expect(await screen.findByText(/each pick uses hours you'd otherwise lose/)).toBeInTheDocument();
    expect(screen.queryByText(/Saves \d+h from the cap/)).not.toBeInTheDocument();
  });
});
