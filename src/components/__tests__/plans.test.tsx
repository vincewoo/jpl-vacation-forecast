// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import { listedVacations, renderApp, seedStorage } from '../../test/appHelpers';

afterEach(() => {
  vi.useRealTimers();
});

const TRIPS = [
  { id: 'a', startDate: '2027-01-11', endDate: '2027-01-14', description: 'Ski week' },
  { id: 'b', startDate: '2027-03-15', endDate: '2027-03-19', description: 'Spring trip' },
];

const storedPlans = () => JSON.parse(window.localStorage.getItem('jpl-vacation-plans') ?? 'null');

const openPlanMenu = async (user: ReturnType<typeof renderApp>['user']) => {
  await user.click(screen.getByRole('button', { name: /^(Showing plan|Plan) /, expanded: false }));
  return screen.getByRole('menu', { name: 'Vacation plans' });
};

describe('what-if plans', () => {
  it('starts with one implicit plan and saves nothing until a second is made', () => {
    seedStorage(TRIPS);
    renderApp();
    expect(screen.getByRole('button', { name: 'Plan My plan' })).toBeInTheDocument();
    expect(storedPlans()).toBeNull();
  });

  it('duplicates a plan, edits the copy and switches back to the untouched original', async () => {
    seedStorage(TRIPS);
    const { user } = renderApp();

    const menu = await openPlanMenu(user);
    await user.click(within(menu).getByRole('menuitem', { name: /Duplicate this plan/ }));
    const dialog = screen.getByRole('dialog', { name: 'Duplicate plan' });
    const name = within(dialog).getByLabelText('Plan name');
    await user.clear(name);
    await user.type(name, 'Japan{Enter}');

    expect(screen.getByRole('button', { name: 'Showing plan Japan' })).toBeInTheDocument();
    expect(listedVacations()).toEqual(['Ski week', 'Spring trip']);

    // Remove a trip from the copy only
    const list = screen.getByRole('region', { name: 'Planned vacations' });
    await user.click(within(list).getAllByRole('button', { name: 'Delete vacation' })[0]!);
    expect(listedVacations()).toEqual(['Spring trip']);
    // Switching plans drops the Undo toast, so Undo can't land in the other plan
    expect(screen.getByRole('button', { name: 'Undo' })).toBeInTheDocument();

    const menu2 = await openPlanMenu(user);
    await user.click(within(menu2).getByRole('menuitemradio', { name: /My plan/ }));

    expect(listedVacations()).toEqual(['Ski week', 'Spring trip']);
    expect(screen.queryByRole('button', { name: 'Undo' })).not.toBeInTheDocument();

    const stored = storedPlans();
    expect(stored.plans.map((p: { name: string }) => p.name)).toEqual(['My plan', 'Japan']);
    // The active plan's trips live in the main key; its entry here stays empty
    expect(stored.plans[0].vacations).toEqual([]);
    expect(stored.plans[1].vacations.map((v: { id: string }) => v.id)).toEqual(['b']);
  });

  it('offers a comparison on the chart once there are two plans', async () => {
    seedStorage(TRIPS, {
      'jpl-vacation-plans': {
        activePlanId: 'default',
        plans: [
          { id: 'default', name: 'My plan', vacations: [] },
          { id: 'x', name: 'Stay home', vacations: [] },
        ],
      },
    });
    renderApp();

    const chart = await screen.findByRole('region', { name: 'Balance forecast' });
    expect(within(chart).getByRole('button', { name: 'Compare' })).toHaveAttribute('aria-pressed', 'true');
    const legend = within(chart).getByRole('list', { name: 'Plans' });
    expect(legend).toHaveTextContent('My plan');
    expect(legend).toHaveTextContent('Stay home');
  });

  it('deletes the active plan and switches to the remaining one', async () => {
    seedStorage(TRIPS, {
      'jpl-vacation-plans': {
        activePlanId: 'default',
        plans: [
          { id: 'default', name: 'My plan', vacations: [] },
          { id: 'x', name: 'Stay home', vacations: [] },
        ],
      },
    });
    const { user } = renderApp();

    const menu = await openPlanMenu(user);
    await user.click(within(menu).getByRole('menuitem', { name: /Delete this plan/ }));
    await user.click(screen.getByRole('button', { name: 'Delete plan' }));

    expect(screen.getByRole('button', { name: 'Plan Stay home' })).toBeInTheDocument();
    expect(listedVacations()).toEqual([]);
    expect(storedPlans().plans).toHaveLength(1);
  });

  it('limits the number of plans', async () => {
    seedStorage(TRIPS, {
      'jpl-vacation-plans': {
        activePlanId: 'default',
        plans: [
          { id: 'default', name: 'My plan', vacations: [] },
          { id: 'x', name: 'B', vacations: [] },
          { id: 'y', name: 'C', vacations: [] },
        ],
      },
    });
    const { user } = renderApp();

    const menu = await openPlanMenu(user);
    expect(within(menu).getByRole('menuitem', { name: /Duplicate this plan/ })).toBeDisabled();
    expect(within(menu).getByRole('menuitem', { name: /New empty plan/ })).toBeDisabled();
  });
});
