// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import { getDayHoverTarget, getDayTile, listedVacations, renderApp, seedStorage } from '../../test/appHelpers';

afterEach(() => {
  vi.useRealTimers();
});

/** The selection / undo toast (the page has other status regions too) */
const toast = () => {
  const el = document.querySelector<HTMLElement>('.toast-stack .toast');
  if (!el) throw new Error('No toast');
  return el;
};

const storedVacations = () =>
  JSON.parse(window.localStorage.getItem('jpl-vacation-planned-vacations') ?? '[]');

describe('calendar selection', () => {
  it('creates a vacation with two clicks and previews it while hovering', async () => {
    seedStorage();
    const { user } = renderApp();

    // December 2026 – January 2027 are on screen
    await user.click(getDayTile('January 11, 2027'));
    // The first click previews a one-day trip right away
    expect(toast()).toHaveTextContent('1 day off · 9.0h of vacation');

    await user.hover(getDayHoverTarget('January 14, 2027'));
    // Mon–Thu on a 9/80 schedule: 4 × 9h
    expect(toast()).toHaveTextContent('4 days off · 36.0h of vacation');
    expect(toast()).toHaveTextContent(/Balance after: \d+\.\dh/);

    await user.click(getDayTile('January 14, 2027'));

    expect(storedVacations()).toMatchObject([{ startDate: '2027-01-11', endDate: '2027-01-14' }]);
    expect(listedVacations()).toEqual(['No description']);
    expect(screen.queryByText('Click the last day of your vacation')).not.toBeInTheDocument();
  });

  it('accepts the end date first and normalizes the range', async () => {
    seedStorage();
    const { user } = renderApp();

    await user.click(getDayTile('January 22, 2027'));
    await user.click(getDayTile('January 19, 2027'));

    expect(storedVacations()).toMatchObject([{ startDate: '2027-01-19', endDate: '2027-01-22' }]);
  });

  it('cancels a selection with Escape', async () => {
    seedStorage();
    const { user } = renderApp();

    await user.click(getDayTile('January 11, 2027'));
    await user.keyboard('{Escape}');

    expect(screen.queryByText('Click the last day of your vacation')).not.toBeInTheDocument();
    expect(storedVacations()).toEqual([]);
  });

  it('refuses a selection that overlaps an existing vacation', async () => {
    seedStorage([{ id: 'a', startDate: '2027-01-13', endDate: '2027-01-15', description: 'Ski' }]);
    const { user } = renderApp();

    await user.click(getDayTile('January 11, 2027'));
    await user.hover(getDayHoverTarget('January 14, 2027'));
    expect(toast()).toHaveTextContent('Overlaps your vacation');

    await user.click(getDayTile('January 14, 2027'));
    expect(storedVacations()).toHaveLength(1);
  });
});

describe('deleting and editing', () => {
  it('deletes from the list and restores the same vacation with Undo', async () => {
    seedStorage([{ id: 'trip-1', startDate: '2027-01-11', endDate: '2027-01-14', description: 'Ski week' }]);
    const { user } = renderApp();

    const list = screen.getByRole('region', { name: 'Planned vacations' });
    await user.click(within(list).getByRole('button', { name: 'Delete vacation' }));

    expect(storedVacations()).toEqual([]);
    expect(toast()).toHaveTextContent('Deleted “Ski week”');

    await user.click(screen.getByRole('button', { name: 'Undo' }));

    expect(storedVacations()).toMatchObject([{ id: 'trip-1', description: 'Ski week' }]);
    expect(listedVacations()).toEqual(['Ski week']);
  });

  it('edits a vacation from the calendar', async () => {
    seedStorage([{ id: 'trip-1', startDate: '2027-01-11', endDate: '2027-01-14', description: 'Ski week' }]);
    const { user } = renderApp();

    await user.click(getDayTile('January 12, 2027'));
    const dialog = await screen.findByRole('dialog', { name: 'Edit vacation' });

    const description = within(dialog).getByLabelText(/Description/);
    await user.clear(description);
    await user.type(description, 'Tahoe');
    await user.click(within(dialog).getByRole('button', { name: 'Save changes' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(storedVacations()).toMatchObject([{ id: 'trip-1', description: 'Tahoe' }]);
  });
});
