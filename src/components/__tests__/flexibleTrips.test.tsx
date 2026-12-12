// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import { listedVacations, PROFILE, renderApp, seedStorage } from '../../test/appHelpers';

afterEach(() => {
  vi.useRealTimers();
});

type User = ReturnType<typeof renderApp>['user'];

const storedPlaceholders = () => JSON.parse(window.localStorage.getItem('jpl-vacation-placeholders') ?? '[]');
const endOf2027 = () =>
  Number(
    screen.getByText('End of 2027').parentElement!.querySelector('.summary-value')!.textContent!.replace('h', '')
  );

const holdTime = async (user: User, fields: { name?: string; from: string; to: string; days?: string; hours?: string }) => {
  await user.click(screen.getByRole('button', { name: 'Hold time' }));
  const dialog = screen.getByRole('dialog', { name: 'Hold time for a trip' });
  if (fields.name) await user.type(within(dialog).getByLabelText('Name'), fields.name);
  await user.type(within(dialog).getByLabelText('Sometime between'), fields.from);
  await user.type(within(dialog).getByLabelText('and'), fields.to);
  if (fields.days) {
    await user.clear(within(dialog).getByLabelText('Days off in a row'));
    await user.type(within(dialog).getByLabelText('Days off in a row'), fields.days);
  }
  if (fields.hours) {
    await user.clear(within(dialog).getByLabelText('Hours to hold'));
    await user.type(within(dialog).getByLabelText('Hours to hold'), fields.hours);
  }
  await user.click(within(dialog).getByRole('button', { name: 'Hold time' }));
  return dialog;
};

const SUMMER = {
  id: 'p1',
  description: 'Summer trip',
  windowStart: '2027-06-01',
  windowEnd: '2027-08-31',
  days: 9,
  hours: 51,
};

describe('flexible trips', () => {
  it('holds hours for a trip without dates, and the forecast keeps them aside', async () => {
    seedStorage();
    const { user } = renderApp();
    const before = endOf2027();

    await holdTime(user, { name: 'Summer trip', from: '2027-06-01', to: '2027-08-31' });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    const card = screen.getByRole('region', { name: 'Flexible trips' });
    expect(card).toHaveTextContent('Summer trip');
    expect(card).toHaveTextContent('7 days off sometime Jun 1 – Aug 31, 2027');
    expect(card).toHaveTextContent('40h held');
    expect(storedPlaceholders()).toEqual([
      expect.objectContaining({ description: 'Summer trip', windowStart: '2027-06-01', windowEnd: '2027-08-31', days: 7, hours: 40 }),
    ]);
    expect(endOf2027()).toBeCloseTo(before - 40, 1);
  });

  it("won't hold more than the balance can cover, or a trip longer than its window", async () => {
    seedStorage();
    const { user } = renderApp();

    const dialog = await holdTime(user, { from: '2026-12-14', to: '2026-12-18', days: '5', hours: '300' });
    expect(within(dialog).getByRole('alert')).toHaveTextContent(/Not enough balance — holding 300h would take it to -\d/);

    await user.clear(within(dialog).getByLabelText('Days off in a row'));
    await user.type(within(dialog).getByLabelText('Days off in a row'), '9');
    await user.click(within(dialog).getByRole('button', { name: 'Hold time' }));
    expect(within(dialog).getByRole('alert')).toHaveTextContent("A 9-day trip doesn't fit in a 5-day window.");
    expect(storedPlaceholders()).toEqual([]);
  });

  it('finds dates in the window and books them, freeing the held hours', async () => {
    seedStorage([], { 'jpl-vacation-placeholders': [SUMMER] });
    const { user } = renderApp();

    await user.click(screen.getByRole('button', { name: 'Find dates for Summer trip' }));
    const finder = screen.getByRole('region', { name: 'How much can I take?' });
    expect(finder).toHaveTextContent('Finding dates for Summer trip: 9 days between Tue, Jun 1, 2027 and Tue, Aug 31, 2027');
    expect(within(finder).getByLabelText('Days off in a row')).toHaveValue(9);
    expect(within(finder).getByRole('status')).toHaveTextContent(/Earliest: Tue, Jun 1, 2027/);

    // A Saturday start instead
    await user.selectOptions(within(finder).getByLabelText('Starting on'), 'saturday');
    expect(within(finder).getByRole('status')).toHaveTextContent('Sat, Jun 5, 2027 – Sun, Jun 13, 2027');

    await user.click(within(finder).getByRole('button', { name: 'Book these dates' }));
    expect(listedVacations()).toEqual(['Summer trip']);
    expect(JSON.parse(window.localStorage.getItem('jpl-vacation-planned-vacations')!)).toEqual([
      expect.objectContaining({ startDate: '2027-06-05', endDate: '2027-06-13', description: 'Summer trip' }),
    ]);
    expect(storedPlaceholders()).toEqual([]);
    expect(finder).not.toHaveTextContent('Finding dates for');
  });

  it('belongs to the plan it was made in', async () => {
    seedStorage([], { 'jpl-vacation-placeholders': [SUMMER] });
    const { user } = renderApp();

    await user.click(screen.getByRole('button', { name: /^Plan / }));
    await user.click(screen.getByRole('menuitem', { name: /New empty plan/ }));
    const dialog = screen.getByRole('dialog');
    await user.type(within(dialog).getByRole('textbox'), 'Bare{Enter}');
    expect(screen.getByRole('region', { name: 'Flexible trips' })).not.toHaveTextContent('Summer trip');

    await user.click(screen.getByRole('button', { name: /^Showing plan / }));
    await user.click(screen.getByRole('menuitemradio', { name: /My plan/ }));
    expect(screen.getByRole('region', { name: 'Flexible trips' })).toHaveTextContent('Summer trip');
  });
});

describe('how much can I take?', () => {
  it('shows the longest trip from a date and adds it', async () => {
    seedStorage([{ id: 'a', startDate: '2027-01-11', endDate: '2027-01-14', description: 'Ski week' }], {
      'jpl-vacation-user-profile': { ...PROFILE, currentBalance: 300 },
    });
    const { user } = renderApp();
    const finder = screen.getByRole('region', { name: 'How much can I take?' });

    // Defaults to the next Monday; the Ski week stops a long trip
    expect(within(finder).getByLabelText('Leaving on')).toHaveValue('2026-12-14');
    expect(within(finder).getByRole('status')).toHaveTextContent('Up to 28 days off');
    expect(within(finder).getByRole('status')).toHaveTextContent('Mon, Dec 14, 2026 – Sun, Jan 10, 2027');
    expect(within(finder).getByRole('status')).toHaveTextContent('Ends right before your next planned vacation.');

    // Starting inside a vacation
    await user.clear(within(finder).getByLabelText('Leaving on'));
    await user.type(within(finder).getByLabelText('Leaving on'), '2027-01-12');
    expect(within(finder).getByRole('status')).toHaveTextContent('That day is already part of “Ski week”.');

    await user.clear(within(finder).getByLabelText('Leaving on'));
    await user.type(within(finder).getByLabelText('Leaving on'), '2027-02-01');
    const status = within(finder).getByRole('status');
    expect(status).toHaveTextContent(/Up to \d+ days off/);
    await user.click(within(finder).getByRole('button', { name: 'Add to calendar' }));
    expect(listedVacations()).toHaveLength(2);
  });

  it('says when the balance is the limit, and finds the earliest date for a trip', async () => {
    seedStorage([], { 'jpl-vacation-user-profile': { ...PROFILE, currentBalance: 10 } });
    const { user } = renderApp();
    const finder = screen.getByRole('region', { name: 'How much can I take?' });
    expect(within(finder).getByRole('status')).toHaveTextContent('One more workday would take your balance below zero.');

    await user.click(within(finder).getByRole('button', { name: 'Earliest date for a trip' }));
    await user.clear(within(finder).getByLabelText('Days off in a row'));
    await user.type(within(finder).getByLabelText('Days off in a row'), '14');
    const status = within(finder).getByRole('status');
    expect(status).toHaveTextContent(/Earliest: \w{3}, \w{3} \d+, 2027/);
    const first = status.textContent;

    await user.click(within(finder).getByRole('button', { name: 'Show later dates' }));
    expect(within(finder).getByRole('status').textContent).not.toEqual(first);
  });

  it('says so when the plan already goes below zero', () => {
    seedStorage([{ id: 'a', startDate: '2027-01-04', endDate: '2027-02-26' }]);
    renderApp();
    expect(screen.getByRole('region', { name: 'How much can I take?' })).toHaveTextContent(
      /Your plan already goes below zero \(-\d+\.\dh the week ending/
    );
  });
});
