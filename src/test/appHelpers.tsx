import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { vi } from 'vitest';
import App from '../App';
import { PlannedVacation, UserProfile } from '../types';

/** "Today" for every app-level test, so dates and balances are stable */
export const TODAY = new Date(2026, 11, 12, 10, 0, 0);

export const PROFILE: UserProfile = {
  startDate: '2019-03-04',
  currentBalance: 142.5,
  balanceAsOfDate: '2026-11-29',
  workSchedule: { type: '9/80' },
};

export const seedStorage = (vacations: PlannedVacation[] = [], extra: Record<string, unknown> = {}) => {
  window.localStorage.setItem('jpl-vacation-user-profile', JSON.stringify(PROFILE));
  window.localStorage.setItem('jpl-vacation-planned-vacations', JSON.stringify(vacations));
  for (const [key, value] of Object.entries(extra)) {
    window.localStorage.setItem(key, JSON.stringify(value));
  }
};

/** Render the whole app on the dashboard with a fixed date */
export const renderApp = () => {
  // Fake only Date: timers stay real so React and user-event behave normally
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(TODAY);
  const user = userEvent.setup();
  const utils = render(<App />);
  return { user, ...utils };
};

/**
 * The calendar tile button for a day, e.g. "January 11, 2027". Neighbouring
 * months repeat some days, so pick the first one that isn't hidden.
 */
export const getDayTile = (label: string): HTMLElement => {
  const tiles = screen
    .getAllByLabelText(label)
    .map((abbr) => abbr.closest('button'))
    .filter(
      (button): button is HTMLButtonElement =>
        !!button && !button.classList.contains('react-calendar__tile--hidden')
    );
  const tile = tiles[0];
  if (!tile) throw new Error(`No visible tile for ${label}`);
  return tile;
};

/** The tile's content, which tracks hover during a selection (as the real pointer would reach it) */
export const getDayHoverTarget = (label: string): HTMLElement => {
  const target = getDayTile(label).querySelector<HTMLElement>('.calendar-tile-wrapper');
  if (!target) throw new Error(`No hover target for ${label}`);
  return target;
};

/** Descriptions in the "Planned vacations" list, in display order */
export const listedVacations = (): string[] => {
  const list = screen.getByRole('region', { name: 'Planned vacations' });
  return within(list)
    .queryAllByText((_, el) => !!el?.classList.contains('vacation-description'))
    .map((el) => el.textContent ?? '');
};
