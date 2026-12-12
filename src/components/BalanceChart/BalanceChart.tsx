import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  Area,
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceArea,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  TooltipProps,
  XAxis,
  YAxis,
} from 'recharts';
import { UserProfile, WeeklyBalance } from '../../types';
import { formatDate, parseDate } from '../../utils/dateUtils';
import { MAX_VACATION_BALANCE } from '../../utils/balanceCalculator';
import type { PlanForecast } from '../../hooks/useVacationPlans';
import './BalanceChart.css';

interface BalanceChartProps {
  userProfile: UserProfile;
  weeklyBalances: WeeklyBalance[];
  /** Move the calendar to `date`; `highlightWeek` flashes the week containing it */
  onShowInCalendar?: (date: Date, highlightWeek: boolean) => void;
  /** Every what-if plan's forecast (empty with a single plan); enables "Compare" */
  planForecasts?: PlanForecast[];
}

/** One compared plan, as drawn: its data key in ChartPoint.plans and its color */
interface ChartPlan {
  slot: number;
  name: string;
  isActive: boolean;
  color: string;
}

type RangeYears = 1 | 2 | 5;
const RANGE_OPTIONS: { years: RangeYears; label: string }[] = [
  { years: 1, label: '1 yr' },
  { years: 2, label: '2 yr' },
  { years: 5, label: '5 yr' },
];

interface ChartPoint {
  /** Saturday of the week (local midnight), as a timestamp — matches the calendar's balance tile */
  x: number;
  balance: number;
  accrued: number;
  used: number;
  /** Hours held for placeholder trips, and their names */
  held: number;
  heldTrips: string[];
  weekStart: string;
  weekEnd: string;
  trips: string[];
  /** Balance of each compared plan by slot (compare mode only) */
  plans: Record<number, number>;
}

interface MonthRow {
  key: string;
  monthStart: Date;
  label: string;
  used: number;
  balance: number;
  plans: Record<number, number>;
}

// Show the cap line (and scale up to it) once the forecast gets this close
const CAP_VISIBLE_FROM = MAX_VACATION_BALANCE * 0.75;

const addDays = (date: Date, days: number): Date => {
  const d = new Date(date);
  d.setDate(d.getDate() + days);
  return d;
};

const shortDate = (date: Date): string =>
  date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });

const monthTick = (ts: number): string => {
  const d = new Date(ts);
  const month = d.toLocaleDateString('en-US', { month: 'short' });
  return d.getMonth() === 0 ? `${month} ’${String(d.getFullYear()).slice(2)}` : month;
};

/** Reads chart colors from the design tokens and re-reads them when the theme class changes. */
const useChartColors = () => {
  const read = () => {
    const css = getComputedStyle(document.documentElement);
    const v = (name: string) => css.getPropertyValue(name).trim();
    return {
      line: v('--primary'),
      negative: v('--error'),
      surface: v('--bg-secondary'),
      grid: v('--border-primary'),
      axis: v('--text-secondary'),
      reference: v('--text-secondary'),
      trip: v('--calendar-vacation-bg'),
      series: [v('--series-1'), v('--series-2'), v('--series-3')],
    };
  };
  const [colors, setColors] = useState(read);
  useEffect(() => {
    const observer = new MutationObserver(() => setColors(read()));
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    return () => observer.disconnect();
  }, []);
  return colors;
};

// On touch screens the first tap shows the tooltip; tapping the same week again jumps
const isCoarsePointer = () => window.matchMedia('(pointer: coarse)').matches;

const ChartTooltip: React.FC<
  TooltipProps<number, string> & { clickable?: boolean; comparePlans?: ChartPlan[] }
> = ({ active, payload, clickable, comparePlans }) => {
  if (!active || !payload || payload.length === 0) return null;
  const point = payload[0]?.payload as ChartPoint | undefined;
  if (!point) return null;
  const start = parseDate(point.weekStart);
  const end = addDays(parseDate(point.weekEnd), -1);
  return (
    <div className="balance-chart-tooltip">
      <div className="tooltip-week">
        Week of {shortDate(start)} – {shortDate(end)}, {end.getFullYear()}
      </div>
      {comparePlans ? (
        <ul className="tooltip-plans">
          {comparePlans.map((plan) => {
            const balance = point.plans[plan.slot];
            return (
              <li key={plan.slot}>
                <span className="tooltip-line-key" style={{ background: plan.color }} aria-hidden="true" />
                <span className="tooltip-plan-name">
                  {plan.name}
                  {plan.isActive && <small> (showing)</small>}
                </span>
                <span className={balance !== undefined && balance < 0 ? 'negative' : undefined}>
                  {balance !== undefined ? `${balance.toFixed(1)}h` : '—'}
                </span>
              </li>
            );
          })}
        </ul>
      ) : (
        <>
          <div className={`tooltip-balance${point.balance < 0 ? ' negative' : ''}`}>
            {point.balance.toFixed(1)}h
          </div>
          <div className="tooltip-row">
            <span>Earned</span>
            <span>+{point.accrued.toFixed(1)}h</span>
          </div>
          {point.used > 0 && (
            <div className="tooltip-row">
              <span>Used</span>
              <span>−{point.used.toFixed(1)}h</span>
            </div>
          )}
          {point.held > 0 && (
            <div className="tooltip-row">
              <span>Held for {point.heldTrips.join(', ')}</span>
              <span>−{point.held.toFixed(1)}h</span>
            </div>
          )}
        </>
      )}
      {point.trips.length > 0 && (
        <div className="tooltip-trips">
          <span className="tooltip-trip-swatch" aria-hidden="true" />
          {point.trips.join(', ')}
        </div>
      )}
      {!comparePlans && point.balance >= MAX_VACATION_BALANCE && (
        <div className="tooltip-note">At the {MAX_VACATION_BALANCE}h cap — not earning</div>
      )}
      {clickable && (
        <div className="tooltip-hint">
          {isCoarsePointer() ? 'Tap again' : 'Click'} to show this week in the calendar
        </div>
      )}
    </div>
  );
};

const NARROW_QUERY = '(max-width: 768px)';

const useIsNarrow = (): boolean => {
  const [narrow, setNarrow] = useState(() => window.matchMedia(NARROW_QUERY).matches);
  useEffect(() => {
    const mq = window.matchMedia(NARROW_QUERY);
    const onChange = () => setNarrow(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);
  return narrow;
};

const BalanceChart: React.FC<BalanceChartProps> = ({
  userProfile,
  weeklyBalances,
  onShowInCalendar,
  planForecasts = [],
}) => {
  const [rangeYears, setRangeYears] = useState<RangeYears>(2);
  const [view, setView] = useState<'chart' | 'table'>('chart');
  const [compareChoice, setCompareChoice] = useState(true);
  const comparing = compareChoice && planForecasts.length > 1;
  const colors = useChartColors();
  const isNarrow = useIsNarrow();
  const lastTapX = useRef<number | null>(null);
  const gradientId = useId().replace(/:/g, '');

  const data = useMemo(() => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const asOf = parseDate(userProfile.balanceAsOfDate);
    const from = formatDate(today > asOf ? today : asOf);
    const horizonDate = new Date(today.getFullYear() + rangeYears, today.getMonth(), today.getDate());
    const horizon = formatDate(horizonDate);

    // Every plan's balance by week, keyed by the week's end date (all plans
    // share the same forecast weeks)
    const planWeeks = comparing
      ? planForecasts.map((plan) => ({
          slot: plan.slot,
          byWeek: new Map(plan.weeklyBalances.map((w) => [w.weekEndDate, w.endingBalance])),
        }))
      : [];

    const points: ChartPoint[] = [];
    for (const week of weeklyBalances) {
      if (week.weekEndDate <= from) continue;
      if (week.weekStartDate > horizon) break;
      points.push({
        x: addDays(parseDate(week.weekEndDate), -1).getTime(),
        balance: Math.round(week.endingBalance * 10) / 10,
        accrued: week.accrued,
        used: week.used,
        held: week.held,
        heldTrips: week.heldTrips.map((p) => p.description || 'Flexible trip'),
        weekStart: week.weekStartDate,
        weekEnd: week.weekEndDate,
        trips: Array.from(
          new Set(week.plannedVacations.filter(() => week.used > 0).map((v) => v.description || 'Vacation'))
        ),
        plans: Object.fromEntries(
          planWeeks.flatMap(({ slot, byWeek }) => {
            const balance = byWeek.get(week.weekEndDate);
            return balance === undefined ? [] : [[slot, Math.round(balance * 10) / 10]];
          })
        ),
      });
    }

    // Shade each run of consecutive weeks that use vacation hours
    const halfWeek = 3.5 * 86400000;
    const tripAreas: { x1: number; x2: number }[] = [];
    let run: { x1: number; x2: number } | null = null;
    for (const p of points) {
      if (p.used > 0) {
        if (run) run.x2 = p.x + halfWeek;
        else run = { x1: p.x - halfWeek, x2: p.x + halfWeek };
      } else if (run) {
        tripAreas.push(run);
        run = null;
      }
    }
    if (run) tripAreas.push(run);

    // Month-end table rows
    const months: MonthRow[] = [];
    for (const p of points) {
      const d = new Date(p.x);
      const key = `${d.getFullYear()}-${d.getMonth()}`;
      let row = months[months.length - 1];
      if (!row || row.key !== key) {
        row = {
          key,
          monthStart: new Date(d.getFullYear(), d.getMonth(), 1),
          label: d.toLocaleDateString('en-US', { month: 'long', year: 'numeric' }),
          used: 0,
          balance: p.balance,
          plans: {},
        };
        months.push(row);
      }
      row.used += p.used;
      row.balance = p.balance;
      row.plans = p.plans;
    }

    // Month ticks: every month for 1 yr, every quarter for 2 yr, every 6 months for 5 yr
    // (twice as far apart on phones so the January/year labels always fit)
    const step = (rangeYears === 1 ? 1 : rangeYears === 2 ? 3 : 6) * (isNarrow ? 2 : 1);
    const ticks: number[] = [];
    const firstPoint = points[0];
    const lastPoint = points[points.length - 1];
    if (firstPoint && lastPoint) {
      const first = new Date(firstPoint.x);
      let tick = new Date(first.getFullYear(), first.getMonth() + 1, 1);
      // Align to January so ticks land on the same months every year
      while (tick.getMonth() % step !== 0) tick = new Date(tick.getFullYear(), tick.getMonth() + 1, 1);
      while (tick.getTime() <= lastPoint.x) {
        ticks.push(tick.getTime());
        tick = new Date(tick.getFullYear(), tick.getMonth() + step, 1);
      }
    }

    const balances = points.flatMap((p) => [p.balance, ...Object.values(p.plans)]);
    const min = balances.length ? Math.min(...balances) : 0;
    const max = balances.length ? Math.max(...balances) : 0;
    return { points, tripAreas, months, ticks, min, max };
  }, [weeklyBalances, userProfile.balanceAsOfDate, rangeYears, isNarrow, comparing, planForecasts]);

  const { points, tripAreas, months, ticks, min, max } = data;
  const first = points[0];
  const last = points[points.length - 1];
  if (!first || !last) return null;

  const showCap = max >= CAP_VISIBLE_FROM;
  const hasNegative = min < 0;
  // Round ticks: pick the smallest "nice" step giving at most ~5 intervals
  const top = showCap ? MAX_VACATION_BALANCE : Math.max(max, 20);
  const bottom = Math.min(min, 0);
  const step = [10, 20, 40, 50, 80, 100, 160, 200].find((s) => (top - bottom) / s <= 5) ?? 200;
  const yMin = Math.floor(bottom / step) * step;
  const tickTop = Math.ceil(top / step) * step;
  const yTicks: number[] = [];
  for (let t = yMin; t <= tickTop; t += step) yTicks.push(t);
  // Leave room above the cap line for its label
  const yMax = showCap ? tickTop + step / 2 : tickTop;
  // Where zero falls in the line's bounding box, for the red-below-zero gradient
  const zeroOffset = hasNegative && max > min ? Math.max(0, Math.min(1, max / (max - min))) : 1;
  // Each plan keeps the color of its slot, whichever plan is showing
  const comparePlans: ChartPlan[] | undefined = comparing
    ? planForecasts.map((plan) => ({
        slot: plan.slot,
        name: plan.name,
        isActive: plan.isActive,
        color: colors.series[plan.slot] ?? colors.line,
      }))
    : undefined;
  const activeCompare = comparePlans?.find((p) => p.isActive);
  // Comparing: the showing plan is a plain line in its own color (the dashed
  // zero line marks negatives); alone: blue, turning red below zero
  const lineColor = activeCompare?.color ?? colors.line;
  const useGradient = hasNegative && !comparing;
  const stroke = useGradient ? `url(#${gradientId}-stroke)` : lineColor;
  const fill = useGradient ? `url(#${gradientId}-fill)` : lineColor;

  const lowest = points.reduce((lo, p) => (p.balance < lo.balance ? p : lo), first);
  const tripCount = tripAreas.length;
  const period = rangeYears === 1 ? 'year' : `${rangeYears} years`;
  const summary = comparePlans
    ? `Balance at the end of the next ${period}: ` +
      comparePlans
        .map((p) => `${p.name} ${(last.plans[p.slot] ?? 0).toFixed(0)}h, lowest ${Math.min(...points.map((pt) => pt.plans[p.slot] ?? Infinity)).toFixed(0)}h`)
        .join('; ') +
      '.'
    : `Balance goes from ${first.balance.toFixed(0)}h to ${last.balance.toFixed(0)}h over the next ` +
      `${period}, lowest ${lowest.balance.toFixed(0)}h ` +
      `the week of ${shortDate(parseDate(lowest.weekStart))}, ${new Date(lowest.x).getFullYear()}.`;

  return (
    <section className="balance-chart card" aria-labelledby="balance-chart-title">
      <div className="balance-chart-header">
        <div>
          <h2 id="balance-chart-title">Balance forecast</h2>
          <p>
            {view === 'table' ? 'Balance at the end of each month' : 'End-of-week balance'}
            {comparing && ' for each plan'}
            {view === 'chart' && tripCount > 0 && (
              <>
                {' · '}
                <span className="trip-key" aria-hidden="true" /> weeks with planned time off
                {comparing && ' (showing plan)'}
              </>
            )}
          </p>
        </div>
        <div className="balance-chart-controls">
          {planForecasts.length > 1 && (
            <div className="segmented" role="group" aria-label="Plans on the chart">
              <button type="button" aria-pressed={!comparing} onClick={() => setCompareChoice(false)}>
                This plan
              </button>
              <button type="button" aria-pressed={comparing} onClick={() => setCompareChoice(true)}>
                Compare
              </button>
            </div>
          )}
          <div className="segmented" role="group" aria-label="Forecast range">
            {RANGE_OPTIONS.map((o) => (
              <button
                key={o.years}
                type="button"
                aria-pressed={rangeYears === o.years}
                onClick={() => setRangeYears(o.years)}
              >
                {o.label}
              </button>
            ))}
          </div>
          <div className="segmented" role="group" aria-label="Display as">
            <button type="button" aria-pressed={view === 'chart'} onClick={() => setView('chart')}>
              Chart
            </button>
            <button type="button" aria-pressed={view === 'table'} onClick={() => setView('table')}>
              Table
            </button>
          </div>
        </div>
      </div>

      {comparePlans && (
        <ul className="balance-chart-legend" aria-label="Plans">
          {comparePlans.map((plan) => (
            <li key={plan.slot}>
              <span className="legend-line-key" style={{ background: plan.color }} aria-hidden="true" />
              {plan.name}
              {plan.isActive && <span className="legend-active">showing</span>}
            </li>
          ))}
        </ul>
      )}

      {view === 'chart' ? (
        <div
          className={`balance-chart-plot${onShowInCalendar ? ' is-clickable' : ''}`}
          role="img"
          aria-label={summary}
        >
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart
              data={points}
              margin={{ top: 16, right: 12, bottom: 0, left: -8 }}
              onClick={(state) => {
                const point = state?.activePayload?.[0]?.payload as ChartPoint | undefined;
                if (!point || !onShowInCalendar) return;
                if (isCoarsePointer() && lastTapX.current !== point.x) {
                  lastTapX.current = point.x;
                  return;
                }
                lastTapX.current = null;
                onShowInCalendar(new Date(point.x), true);
              }}
            >
              <defs>
                <linearGradient id={`${gradientId}-stroke`} x1="0" y1="0" x2="0" y2="1">
                  <stop offset={zeroOffset} stopColor={colors.line} />
                  <stop offset={zeroOffset} stopColor={colors.negative} />
                </linearGradient>
                <linearGradient id={`${gradientId}-fill`} x1="0" y1="0" x2="0" y2="1">
                  <stop offset={zeroOffset} stopColor={colors.line} />
                  <stop offset={zeroOffset} stopColor={colors.negative} />
                </linearGradient>
              </defs>

              {tripAreas.map((a) => (
                <ReferenceArea
                  key={a.x1}
                  x1={a.x1}
                  x2={a.x2}
                  y1={yMin}
                  y2={yMax}
                  fill={colors.trip}
                  fillOpacity={1}
                  stroke="none"
                  ifOverflow="hidden"
                />
              ))}

              <CartesianGrid vertical={false} stroke={colors.grid} strokeWidth={1} />
              <XAxis
                dataKey="x"
                type="number"
                scale="time"
                domain={['dataMin', 'dataMax']}
                ticks={ticks}
                tickFormatter={monthTick}
                tick={{ fill: colors.axis, fontSize: 12 }}
                tickLine={false}
                axisLine={{ stroke: colors.grid }}
                tickMargin={8}
              />
              <YAxis
                domain={[yMin, yMax]}
                ticks={yTicks}
                interval={0}
                tickFormatter={(v: number) => `${v}h`}
                tick={{ fill: colors.axis, fontSize: 12 }}
                tickLine={false}
                axisLine={false}
                width={52}
              />

              {hasNegative && (
                <ReferenceLine
                  y={0}
                  stroke={colors.reference}
                  strokeWidth={1.5}
                  strokeDasharray="6 4"
                />
              )}
              {showCap && (
                <ReferenceLine
                  y={MAX_VACATION_BALANCE}
                  stroke={colors.reference}
                  strokeWidth={1.5}
                  strokeDasharray="6 4"
                  label={{
                    value: `${MAX_VACATION_BALANCE}h cap`,
                    position: 'insideBottomLeft',
                    fill: colors.axis,
                    fontSize: 12,
                  }}
                />
              )}

              <Tooltip
                content={<ChartTooltip clickable={!!onShowInCalendar} comparePlans={comparePlans} />}
                // Touch: keep the tooltip up after the finger lifts (hover would hide it)
                trigger={isCoarsePointer() ? 'click' : 'hover'}
                cursor={{ stroke: colors.axis, strokeWidth: 1 }}
                isAnimationActive={false}
              />
              {comparePlans
                ?.filter((plan) => !plan.isActive)
                .map((plan) => (
                  <Line
                    key={plan.slot}
                    type="linear"
                    dataKey={(p: ChartPoint) => p.plans[plan.slot]}
                    name={plan.name}
                    stroke={plan.color}
                    strokeWidth={2}
                    strokeLinejoin="round"
                    strokeLinecap="round"
                    dot={false}
                    activeDot={{ r: 4, fill: plan.color, stroke: colors.surface, strokeWidth: 2 }}
                    isAnimationActive={false}
                  />
                ))}
              <Area
                type="linear"
                dataKey="balance"
                stroke={stroke}
                strokeWidth={2}
                strokeLinejoin="round"
                strokeLinecap="round"
                fill={fill}
                fillOpacity={0.1}
                baseValue={hasNegative ? 0 : yMin}
                activeDot={{ r: 5, fill: lineColor, stroke: colors.surface, strokeWidth: 2 }}
                dot={false}
                isAnimationActive={false}
              />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      ) : (
        <div className="balance-chart-table-wrap">
          <table className="balance-chart-table">
            <caption className="sr-only">{summary}</caption>
            <thead>
              <tr>
                <th scope="col">Month</th>
                {comparePlans ? (
                  comparePlans.map((plan) => (
                    <th scope="col" key={plan.slot}>
                      <span className="legend-line-key" style={{ background: plan.color }} aria-hidden="true" />
                      {plan.name}
                    </th>
                  ))
                ) : (
                  <>
                    <th scope="col">Hours used</th>
                    <th scope="col">Balance at month end</th>
                  </>
                )}
              </tr>
            </thead>
            <tbody>
              {months.map((m) => (
                <tr key={m.key}>
                  <th scope="row">
                    {onShowInCalendar ? (
                      <button
                        type="button"
                        className="month-link"
                        onClick={() => onShowInCalendar(m.monthStart, false)}
                        title="Show in calendar"
                      >
                        {m.label}
                      </button>
                    ) : (
                      m.label
                    )}
                  </th>
                  {comparePlans ? (
                    comparePlans.map((plan) => {
                      const balance = m.plans[plan.slot];
                      return (
                        <td key={plan.slot} className={balance !== undefined && balance < 0 ? 'negative' : undefined}>
                          {balance !== undefined ? `${balance.toFixed(1)}h` : '—'}
                        </td>
                      );
                    })
                  ) : (
                    <>
                      <td>{m.used > 0 ? `${m.used.toFixed(1)}h` : '—'}</td>
                      <td className={m.balance < 0 ? 'negative' : undefined}>{m.balance.toFixed(1)}h</td>
                    </>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
};

export default BalanceChart;
