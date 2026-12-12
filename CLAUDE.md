# Design Decisions & Implementation Notes

This document captures key design decisions, architectural choices, and implementation patterns used in the JPL Vacation Forecast application.

## Architecture Overview

### Component Structure
The application follows a hierarchical component structure:
- **App.tsx**: Top-level state management and data flow orchestration
- **WelcomeScreen**: Initial entry point for new or returning users
- **LoadingScreen**: Shows while authentication/sync is in progress
- **UserInputForm**: Initial profile setup and configuration
- **VacationPlanner**: Vacation entry management (list view)
- **CalendarView**: Visual calendar interface for vacation planning
- **VacationRecommender**: AI-powered vacation opportunity finder with composite scoring
- **TripFinder**: "How much can I take?" card under the calendar: the longest trip from a date, or the earliest date for an N-day trip; also books flexible trips
- **PlaceholderTrips**: "Flexible trips" card: hours held for a trip sometime in a date range, without fixed dates
- **PlanSwitcher**: "what-if" plan picker above the summary (switch, duplicate, new empty, rename, delete; up to 3 plans)
- **BalanceSummary**: Headline numbers above the calendar (balance today, end of this/next year, lowest point in the next 2 years) plus the "Use it or lose it" cap planner
- **UpdateBalanceDialog**: Enter a new balance and as-of date (from a paystub) without redoing setup; shows drift from the forecast
- **BalanceChart**: Area chart of the projected end-of-week balance (1/2/5-year range, Chart/Table toggle), lazy-loaded so Recharts stays out of the main bundle
- **ConfirmDialog**: Reusable confirmation dialog (used for Reset Profile)
- **HeaderMenu**: Header overflow (⋮) menu holding rarely used/destructive actions (Update balance, Reset profile)
- **Icons**: Inline SVG icon set (`src/components/Icons/Icons.tsx`); no emoji in the UI
- **CloudSync**: Optional Google sign-in for cross-device data synchronization

### State Management
- **Local Storage**: All user data persists in browser localStorage for simplicity and privacy
- **Cloud Sync (Optional)**: Firebase integration for syncing data across devices via Google sign-in
- **No Backend Required**: Completely client-side application with optional cloud sync
- **Custom Hooks**: Business logic encapsulated in hooks (`useVacationCalculator`, `useHolidays`, `useLocalStorage`, `useAuth`)

## Critical Date Handling

### Local Time vs UTC (Important!)
**Decision**: Use local time components exclusively throughout the application.

**Rationale**:
- Users in timezones behind UTC (e.g., Pacific Time) experienced a bug where Saturday balances would disappear from the calendar
- The issue occurred because date parsing/formatting used UTC, causing a day-shift for users behind UTC
- **Fix implemented in commit 10f5a3f**: Updated `dateUtils.ts` to use local time components:
  - `formatDate()`: Uses `getFullYear()`, `getMonth()`, `getDate()` (not UTC equivalents)
  - `parseDate()`: Constructs dates using `new Date(year, month-1, day)` (local time constructor)

**Implementation Details**:
```typescript
// src/utils/dateUtils.ts
export const formatDate = (date: Date): string => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

export const parseDate = (dateStr: string): Date => {
  const [year, month, day] = dateStr.split('-').map(Number);
  if (!year || !month || !day) {
    throw new Error(`Invalid date string: ${dateStr}`);
  }
  return new Date(year, month - 1, day);
};
```

**Key Principle**: Never use UTC date methods. Always work with local date components to ensure consistent behavior across all timezones.

## Work Schedule Implementation

### 9/80 Schedule RDO Pattern
**Decision**: Use absolute week count from a fixed reference RDO Friday.

**Rationale**:
- A fixed reference date produces a continuous alternating pattern that never breaks across year boundaries
- ISO week parity (the previous approach) broke when a year has 53 ISO weeks (e.g. 2026, where Jan 1 = Thursday): both week 53 of that year and week 1 of the next year would share the same parity, creating two consecutive non-RDO Fridays
- Reference-date counting is immune to this — alternation is determined by absolute distance from a known anchor

**Implementation** ([src/utils/workScheduleUtils.ts](src/utils/workScheduleUtils.ts)):
- Reference RDO Friday: January 10, 2025 (verified RDO)
- Count integer weeks from reference; even distance (0, ±2, ±4, …) = RDO
- RDO schedule is fixed for all 9/80 employees — no user configuration needed

### Vacation Hour Calculation
**Decision**: Automatically calculate vacation hours based on workdays only.

**What's Excluded**:
- Weekends (Saturday/Sunday)
- RDO Fridays (for 9/80 schedules)
- Federal and JPL holidays

**Why**: Users shouldn't need to "spend" vacation hours on days they wouldn't work anyway.

## Calendar Interface

### Multi-Month Calendar Views
**Decision**: Provide multiple calendar view options (2, 6, or 12 months).

**Rationale**:
- Two months (default): Balance between overview and detail
- Six months: Mid-range planning view
- **Twelve months** (commit 3fd5782): Full year overview for long-term planning

**Implementation** ([src/components/Calendar/CalendarView.tsx](src/components/Calendar/CalendarView.tsx)):
- View controls allow switching between 2, 6, and 12-month views
- Responsive layout: 3 columns on desktop, 2 on tablet, 1 on mobile
- Compact tile size for multi-month views to fit more information
- Each month renders through a memoized `MonthCalendar` component that receives selection state as primitives clipped to that month's visible range, so hover-preview updates during selection only re-render the months the selection touches (important in 12-month view)

### Interactive Vacation Selection
**Decision**: Two-click selection interface with hover preview.

**User Flow**:
1. First click: Start selection (sets start date)
2. Hover: Preview selection range; a toast fixed to the bottom of the viewport shows days off, vacation hours, and the balance after the trip (or why it can't be added: overlap / not enough balance)
3. Second click: Complete selection and create vacation
4. Click existing vacation: Open edit modal (which shows the balance after the edited trip)
5. ESC key: Cancel selection

**Feedback toasts**: Selection preview, errors, and "Deleted … Undo" all render in a fixed bottom toast stack (`.toast-stack` in Calendar.css) so they never shift the calendar layout and stay visible in 6/12-month views. Deleting a vacation (list or modal) shows an Undo toast for 8 seconds instead of a confirmation prompt; undo restores it with its original id via `restorePlannedVacation`.

**Today marker**: react-calendar's `react-calendar__tile--now` tile gets a filled circle behind the date number, so it's visible on any day type (RDO, holiday, vacation).

**Benefits**:
- Intuitive drag-like selection without complex drag handlers
- Visual feedback via hover preview
- Easy to cancel or redo selections

### Calendar Tile Layout
**Layout** ([src/components/Calendar/Calendar.css](src/components/Calendar/Calendar.css)):
- Date number (react-calendar's `<abbr>`): top-left; today gets a filled circle
- One text label under the date: holiday name, vacation description (on the first tile of each band segment), or "RDO" — hidden in 6/12-month views
- `PD` chip top-right on the first day of a vacation using the Personal Day
- End-of-week balance pill bottom-right on Saturdays, tinted by tone (positive / low or near cap / negative or at cap)
- `.calendar-tile-wrapper` is absolutely positioned over the whole tile so hover tracking works anywhere; the `<abbr>` has `pointer-events: none`

**Vacation bands**: Vacations (and the in-progress selection) render as a `::before` band across the tile row, with rounded ends. `getTileClassName` adds `vacation-start`/`vacation-end` (and `selection-band-start`/`-end`) where the vacation starts/ends *or* a grid row starts (Sunday, or the 1st) / ends (Saturday), so each row segment has rounded ends. Dark-theme band colors are opaque so holiday/RDO tints don't show through.

**Toolbar**: one row — prev/next, range label ("December 2026 – January 2027", short month names for 6/12-month views and on phones), Today, and a `2 mo / 6 mo / 12 mo` segmented control. The legend sits under the toolbar inside the calendar card.

### Month Boundary Handling
**Decision**: Show dates through the last Saturday of the week containing the month's last day.

**Rationale**:
- Prevents awkward partial weeks at month end
- Maintains visual consistency with standard calendar layouts
- Uses `react-calendar__tile--hidden` class to hide dates beyond this boundary
- Next month dates shown with dimmed styling via `react-calendar__tile--next-month`

## Balance Calculation

### Accrual Timing
**Decision**: Vacation accrues continuously throughout the year, calculated weekly.

**Implementation** ([src/utils/accrualCalculator.ts](src/utils/accrualCalculator.ts)):
- Calculate accrual rate based on years of service as of the accrual period
- Rates change immediately when service milestones are reached: 10 hrs/month through the end of the 4th year, 12 hrs/month upon completing the 4th year, 14 hrs/month upon completing the 9th year (per Caltech PM 15-2)
- **Anniversary Boundary Handling** (commit 8796afa): When an anniversary occurs within a week, the higher accrual rate applies to the entire week to ensure the milestone is properly captured
- Weekly accrual calculated from monthly rate: `(monthlyRate / daysPerMonth) * 7`
- Uses 365.25 days per year to account for leap years

### Personal Day Feature
**Decision**: Implement JPL's 8-hour annual Personal Day with year-end rollover.

**How It Works** (commits 1892275, 97f7ba5, 7d81108, 290de29, e942c57):
- Each employee receives one 8-hour Personal Day per calendar year
- Can be applied to any vacation to reduce vacation hour cost by 8 hours
- **Rollover Logic**: If unused by December 31, automatically adds 8 hours to vacation balance
- **Visual Indicator**: Calendar shows 'P' marker on first day of vacation using Personal Day
- **User Control** (commit e942c57): Checkbox in profile setup to indicate if Personal Day was already used in the starting year (prevents double-counting on rollover)

**Implementation** ([src/utils/balanceCalculator.ts](src/utils/balanceCalculator.ts)):
- Track Personal Day usage via `personalDayUsed` flag on PlannedVacation
- Year-end calculation checks if any vacation in that year used Personal Day
- If unused, add 8 hours to accrued balance on December 31
- VacationEditModal allows toggling Personal Day usage per vacation

### Week-by-Week Projection
**Decision**: Weeks run Monday through Sunday for the math, but the calendar grid is Sunday-first; each week's ending balance is shown on its **Saturday** tile.

**Why Saturday**: In a Sunday-first grid, a Mon–Sun week's workdays (Mon–Fri) all sit in the row that starts the Sunday before. Sunday is never a workday, so the week's balance is final by Saturday — showing it on Saturday puts it at the end of the row it belongs to. (Showing it on Sunday put it at the *start* of the following row, next to the wrong week's days.) `mapWeeklyBalancesToDays` keys each week by its Saturday (`weekEndDate - 1`) and attaches `balanceWeekStartDate`/`balanceWeekEndDate` for the tile tooltip.

**Implementation** ([src/utils/balanceCalculator.ts](src/utils/balanceCalculator.ts)):
- Start with current balance
- For each week: Add accruals, subtract vacation usage
- Ending balance is capped at the 320-hour maximum each week
- Vacation days before `balanceAsOfDate` are not re-charged (they're already reflected in the starting balance)
- The Personal Day's 8-hour credit is consumed against a vacation's hours week by week, so none of it is lost when a vacation starts on a weekend or RDO
- Track cumulative balance with warnings for negative projections

### Affordability Validation
**Decision**: A vacation is affordable only if the projected balance never dips below zero anywhere in the forecast with the vacation included.

**Rationale**: Checking only the balance at the new vacation's end date would let it silently push a later planned vacation negative.

**Implementation**: `previewVacation` (in `useVacationCalculator`) runs the weekly engine once with the candidate included and returns `{ canAfford, lowestBalance, lowestBalanceWeekEnd, balanceAfter }`; `canAffordVacation` is built on it, and the selection toast and edit modal use it for live previews. `calculateProjectedBalance` and `calculateMinimumProjectedBalance` also run on the same weekly engine as the calendar (`calculateWeeklyBalances`), so validation always agrees with the displayed balances — including the 320-hour cap, Personal Day rollover, and vacations in progress at the target date.

### Update Balance
**Decision**: "Update balance" (on the Balance today tile and in the ⋮ menu) replaces `currentBalance`, `balanceAsOfDate` and `personalDayUsedInStartYear` on the profile and keeps everything else ([src/components/UpdateBalanceDialog/UpdateBalanceDialog.tsx](src/components/UpdateBalanceDialog/UpdateBalanceDialog.tsx)).

- The date defaults to the most recent Sunday (same convention as setup); future dates and balances over 320h are rejected
- Drift: when the new date is on/after the old balance date, the dialog shows `calculateProjectedBalance` for that date and the difference. A shortfall of 8h+ suggests time off missing from the calendar
- The Personal Day checkbox defaults to checked when the old profile flag covers the same year or a vacation in that year before the new date used it
- The Balance today tile shows where its number came from ("from 200.0h on Oct 4") and asks "time to update?" once the balance is over 30 days old

### Use It or Lose It (Cap Planner)
**Decision**: Show hours lost to the 320h cap, per year, with a deadline to use them by ([src/utils/capPlanner.ts](src/utils/capPlanner.ts), rendered in BalanceSummary).

- `calculateWeeklyBalances` records `forfeited` on each week: what the cap cut off (`uncapped - 320`, else 0)
- Window: today through 24 months ahead (`getCapLookaheadWindow`). `findCapLosses` groups forfeited hours by the year of each week's **Saturday** (the date the calendar shows), so the Dec 31 Personal Day rollover week lands with the deadline's year
- Why the deadline works: using N hours any time before a year's first losing week lowers every later balance by N until the cap would have absorbed it. So using `hoursLost` before `firstLossWeekEnd` keeps exactly that year's hours, and years are independent (later rows say "another Xh"). This is tested in `capPlanner.test.ts`
- If the workdays needed don't fit before the deadline (`workdaysBetween`), the row says "book soon" and gives the hours lost per week at the cap instead
- "Show in calendar" jumps to the first losing week (`onShowInCalendar(saturday, true)`)
- `previewVacation` returns `capHoursSaved`: forfeited hours in the window for the current plan minus those with the candidate included. Top Picks tags picks with "Saves Nh from the cap", and the selection toast mentions it. When every shown pick saves its full cost (at the cap for good), Top Picks shows one note instead of tagging every row

### Balance Chart
**Implementation** ([src/components/BalanceChart/BalanceChart.tsx](src/components/BalanceChart/BalanceChart.tsx)):
- Plots `weeklyBalances[].endingBalance` from today (or the balance date) forward, one point per week placed on its **Saturday**, matching the calendar's balance tiles
- Weeks that use vacation hours are shaded in the vacation color; the tooltip shows the week, balance, hours earned/used and trip names
- The 320h cap line (dashed, labelled) appears once the forecast gets within 75% of it; below zero the line and fill turn red (a gradient split at the zero offset, only applied when there are negative values because a gradient on a flat line's zero-height bounding box renders nothing)
- Colors come from the CSS tokens via `getComputedStyle`, re-read when the `dark` class changes on `<html>`
- Table view lists month-end balances and hours used per month (also serves as the accessible alternative)
- Loaded with `React.lazy` from App.tsx; `.balance-chart-placeholder` in App.css reserves its height while it loads
- **Jump to calendar**: clicking a week calls `onShowInCalendar(saturday, true)`; App turns it into a `CalendarJump` (`{date, highlightWeek, key}`) passed to `CalendarView` as `jumpTo`. The calendar shows that month first, scrolls its card into view (`scroll-margin-top` clears the sticky header) and flashes the Sun–Sat row via `jump-week` tile classes for 3 seconds. Month names in the table view jump to the month without a flash. On touch screens (`pointer: coarse`) the tooltip uses `trigger="click"` and the first tap only shows it; tapping the same week again jumps

## Flexible Trips (Placeholders)

**Decision**: A placeholder trip (`PlaceholderTrip`: window start/end, days off, hours) holds hours in the forecast without dates ([src/components/PlaceholderTrips/](src/components/PlaceholderTrips/)).

- **When the hours come out**: `calculateWeeklyBalances(..., clampEndDate, placeholders)` takes them in the week of the window start, or of the balance date if that's later. Windows that ended before the balance date are ignored. The hours go in each week's `held`/`heldTrips`, **not** `used`, so trip shading, "hours used" and the calendar only show real vacations. Taking them at the earliest possible date means a balance that stays above zero with the hold stays above zero wherever in the window the trip lands
- Hours default to 40 per 7 days (`defaultHoursForDays`), editable. The dialog refuses a hold that would take the forecast below zero (`previewPlaceholder`) or a trip longer than its window
- **Storage**: the active plan's placeholders are in `jpl-vacation-placeholders` (synced). Other plans' placeholders are in their `VacationPlan.placeholders` in `jpl-vacation-plans`, swapped in on switch exactly like vacations. They have their own key on purpose: an older app version that reads them as vacations would charge the whole window
- **Find dates** opens the trip finder in booking mode (window, length, without this placeholder's held hours). Booking adds the vacation with the placeholder's name and deletes the placeholder; `canAffordVacation`/`previewVacation` take an `excludePlaceholderId` for that check
- BalanceSummary's projections and "after Xh of planned time off" include held hours; the chart tooltip shows "Held for …"

## Trip Finder ("How much can I take?")

**Decision**: Answer "how long can I go from this date?" and "when's the earliest I can take N days?" instantly, without re-running the weekly engine per candidate ([src/utils/tripFinder.ts](src/utils/tripFinder.ts)).

- `createTripChecker(weeks, …)` checks a trip against the current forecast. Adding a trip only lowers balances. With D = how far the forecast has dropped, each week's new balance is `min(cap, baseline uncapped − D − trip hours)` (baseline uncapped = `endingBalance + forfeited`), and once the trip is over and D is back to 0 the rest is the baseline's (suffix minimum). That's a short loop per check. `tripFinder.test.ts` checks it against the engine for hundreds of trips across low, mid, near-cap and at-cap profiles with holidays and placeholders. It doesn't model the Personal Day, and finder trips don't use it
- `findLongestTrip`: binary search on the end date (more days never cost fewer hours), limited by the next vacation, 60 days and the forecast end, then extended through the free days that follow. Reports what limited it
- `findEarliestTrip`: scans start dates from "no earlier than" (default today) for 24 months, or to the window end when booking, skipping trips that overlap a vacation; optional Saturday/Monday start. "Show later dates" searches again from the day after the result
- "Days off in a row" are calendar days, the same as Top Picks' "N days off"
- If the plan already goes below zero somewhere, the finder says so instead of searching

## What-if Plans

**Decision**: Up to three named plans ([src/hooks/useVacationPlans.ts](src/hooks/useVacationPlans.ts)). The **active** plan's vacations stay in `jpl-vacation-planned-vacations`, so the calendar, summary, Top Picks, export and validation all work on "the current plan" unchanged; the other plans' vacations live in `jpl-vacation-plans`.

- Switching stores the live list into the outgoing plan's entry, empties the incoming plan's entry (it's now in the main key) and swaps the main key — so the active plan's `vacations` in `jpl-vacation-plans` is always `[]` and must not be read
- With no `jpl-vacation-plans` there's one implicit plan, "My plan" (id `default`), saved only once something changes
- Duplicating keeps vacation ids, so exported calendar events (UID = vacation id) stay the same events
- Switching plans clears the calendar's Undo toast and any selection in progress (`planId` prop), so an Undo can't restore a trip into a different plan
- `planForecasts` runs the weekly engine for every plan (only when there are 2+) for the chart's **Compare** view
- **Chart colors**: each plan keeps the color of its position (`--series-1..3` in index.css: blue, orange, aqua), whichever plan is showing — color follows the plan, not "active". These were checked for color-vision separation against both themes' card surfaces; the light orange/aqua are under 3:1 contrast, so the legend, tooltip and table view carry the values too. Comparing, the showing plan is drawn as the area (with trip shading) and the others as lines; the red-below-zero gradient is only used when a single plan is shown

## Holiday Management

### Holiday Data Structure
**Decision**: JSON file with holidays for multiple years ([src/data/holidays.json](src/data/holidays.json)).

**Structure**:
```json
{
  "version": "1.3",
  "lastUpdated": "2025-12-18",
  "holidays": {
    "2025": [...],
    "2026": [...],
    "2027": [...],
    "2028": [...]
  }
}
```

**Holiday Types**:
- `federal`: Standard federal holidays
- `jpl`: JPL-specific holidays (Day After Thanksgiving, Christmas Eve, Floating holidays)

### Schedule-Specific Holidays
**Decision**: Filter holidays based on work schedule type (commit 676fc12).

**Rationale**:
- 5/40 employees get additional compensation holidays not available to 9/80 employees
- Prevents incorrect hour calculations for users on different schedules

**Implementation** ([src/utils/holidayLoader.ts](src/utils/holidayLoader.ts)):
- Each holiday entry can specify `scheduleFilter`:
  - `'All'`: Available to both 5/40 and 9/80 (default)
  - `'5/40-only'`: Only for 5/40 employees
  - `'9/80-only'`: Only for 9/80 employees
- Holiday loader filters based on user's work schedule
- Hours calculated based on schedule (8 hours for 5/40, 9 hours for 9/80)

### Holiday Data Versioning and Sync
**Decision**: Version holiday data to trigger refresh when updated (commit 9baa0cb).

**Problem Solved**:
- Returning users with cached holiday data wouldn't see new holidays
- Schedule changes didn't trigger holiday hour recalculation

**Solution** ([src/App.tsx](src/App.tsx)):
- Holiday data includes version number
- App checks stored version against current version
- If mismatch detected, force refresh of holidays
- Also refreshes holidays if work schedule type changes
- Ensures all users get updated holiday information without clearing all data

**Current Coverage**: Holidays defined for 2025-2028

## Data Persistence

### LocalStorage Schema
**Keys**:
- `jpl-vacation-user-profile`: User configuration
- `jpl-vacation-planned-vacations`: Array of planned vacation objects
- `jpl-vacation-holidays`: Cached holiday data with version tracking
- `jpl-vacation-plans`: What-if plans (`{ activePlanId, plans: [{ id, name, vacations, placeholders? }] }`); absent until a second plan is created
- `jpl-vacation-placeholders`: The active plan's flexible trips (`PlaceholderTrip[]`)
- `jpl-vacation-cloud-session`: Whether to load Firebase at startup (see Cloud Sync)

**Format**:
```typescript
// UserProfile
{
  startDate: "2020-01-15",
  currentBalance: 120,
  balanceAsOfDate: "2025-12-15",
  workSchedule: {
    type: "9/80"
  },
  personalDayUsedInStartYear?: true  // If Personal Day already used at balanceAsOfDate
}

// PlannedVacation
{
  id: "uuid",
  startDate: "2026-06-15",
  endDate: "2026-06-19",
  description?: "Summer vacation",
  personalDayUsed?: true  // If this vacation uses the 8-hour Personal Day
  // Note: hours calculated dynamically, not stored
}
```

### Cloud Sync (Optional)
**Decision**: Optional Firebase integration for cross-device synchronization (commit 32a45a5).

**Features**:
- Google sign-in authentication
- Automatic sync of profile and vacation data
- Seamless transition between devices
- Falls back gracefully if Firebase not configured
- Data remains in localStorage even with cloud sync enabled

**Lazy-loaded SDK**: All Firebase imports live in [src/config/firebaseClient.ts](src/config/firebaseClient.ts), which is only loaded through `loadFirebase()` (dynamic import) in [src/config/firebase.ts](src/config/firebase.ts). Never import `firebase/*` elsewhere except as `import type`, or the SDK (~450 KB) goes back into the main bundle.
- At startup the SDK loads only if `mayHaveCloudSession()`: the `jpl-vacation-cloud-session` localStorage flag (`'1'` signed in, `'0'` known signed out), or, when the flag is missing (sessions from before it existed), Firebase Auth's `firebaseLocalStorageDb` IndexedDB database
- Sign-in buttons call `prefetchFirebase` on pointer enter/down and focus, and the welcome screen prefetches after 1.5 s, so `signInWithPopup` still runs inside the click's user activation (browsers block late popups). `auth/popup-blocked` asks the user to click again
- `useAuth` is backed by one module-level store (`useSyncExternalStore`), so the auth listener and the initial sync run once no matter how many components call it. The listener does the initial sync (pull from cloud, then push keys the cloud lacks, newest copy wins); `signInWithGoogle` only opens the popup

**User Flow** (commit dc89755):
- **WelcomeScreen**: New users choose "Get Started" or existing users "Sign in with Google"
- **LoadingScreen**: Shows during authentication and initial sync
- **Sync Indicator**: Shows sync status in app header when enabled

### Reset Functionality
**Decision**: "Reset profile…" in the header ⋮ menu, behind a confirmation dialog. It clears the profile (planned vacations are kept) and returns to setup.

**Rationale**:
- Users may want to start fresh if they make errors during setup
- No server means no recovery mechanism needed
- Users should be able to easily reconfigure

## Vacation Recommendations

### Composite Scoring System
**Decision**: Implement an AI-powered recommendation engine that finds optimal vacation opportunities using a weighted composite score.

**Rationale**:
- Users often struggle to identify the most efficient vacation dates
- Holidays, RDOs, and weekends create opportunities to maximize time off with minimal vacation hours
- A data-driven approach can systematically identify high-value opportunities
- Composite scoring balances multiple factors (efficiency, bracketing, length) rather than optimizing for just one

**Scoring Formula** ([src/utils/vacationRecommender.ts](src/utils/vacationRecommender.ts)):
- **50% Efficiency**: Days off ÷ (vacation hours ÷ standard hours per day)
  - Normalized to maximum of 5.0x to prevent dominance of extreme outliers
  - Zero-hour vacations (all free days) get special handling:
    - 4+ days: Efficiency value of 3.0 (excellent)
    - 3 days: Efficiency value of 1.5 (good)
- **25% Bracketing Bonus**: Full 25 points if vacation is "bracketed"
  - Bracketed = Starts on free day after workday AND ends on free day before workday
  - Maximizes consecutive days off by carefully positioning around work boundaries
- **25% Trip Length**: Logarithmic scale favoring longer trips
  - Uses `log(totalDays) / log(14)` to provide diminishing returns
  - Caps at 25 points (achieved at 14+ days)
  - Prevents very short trips from dominating results

**Implementation Details**:
```typescript
const calculateScore = (
  efficiency: number,
  isBracketed: boolean,
  totalDays: number,
  vacationHours: number
): number => {
  // Normalize efficiency (cap at 5x, handle zero-hour special cases)
  let normalizedEfficiency: number;
  if (vacationHours === 0) {
    normalizedEfficiency = totalDays >= 4 ? 3.0 : 1.5;
  } else {
    normalizedEfficiency = Math.min(efficiency, 5.0);
  }

  const efficiencyScore = (normalizedEfficiency / 5.0) * 50;
  const bracketingScore = isBracketed ? 25 : 0;
  const lengthScore = Math.min((Math.log(totalDays) / Math.log(14)) * 25, 25);

  return efficiencyScore + bracketingScore + lengthScore;
};
```

### Bracketed Vacation Detection
**Decision**: Define and detect "bracketed" vacations as a key quality indicator.

**Definition**: A vacation is bracketed when:
1. It starts on a free day (weekend, holiday, or RDO)
2. The day before the start is a workday
3. It ends on a free day (weekend, holiday, or RDO)
4. The day after the end is a workday

**Rationale**:
- Bracketed vacations maximize consecutive time off
- They begin immediately after finishing work and end immediately before returning
- Example: Taking Mon-Fri off when you have an RDO Friday and the following Monday is a holiday
  - Actual vacation: Mon-Thu (32 hours for 9/80)
  - Total time off: Fri (RDO) + Mon-Fri (vacation) + Sat-Sun + Mon (holiday) = 10 days
  - Efficiency: 10 days / 3.56 work days = 2.81x

**Implementation** ([src/utils/vacationRecommender.ts](src/utils/vacationRecommender.ts)):
```typescript
const isBracketed = (
  startDate: Date,
  endDate: Date,
  workSchedule: WorkSchedule,
  holidayMap: Map<string, boolean>
): boolean => {
  // Vacation must start on a free day
  if (!isFreeDay(startDate, workSchedule, holidayMap)) return false;

  // Day before start must be a workday
  const dayBeforeStart = new Date(startDate);
  dayBeforeStart.setDate(dayBeforeStart.getDate() - 1);
  if (isFreeDay(dayBeforeStart, workSchedule, holidayMap)) return false;

  // Vacation must end on a free day
  if (!isFreeDay(endDate, workSchedule, holidayMap)) return false;

  // Day after end must be a workday
  const dayAfterEnd = new Date(endDate);
  dayAfterEnd.setDate(dayAfterEnd.getDate() + 1);
  if (isFreeDay(dayAfterEnd, workSchedule, holidayMap)) return false;

  return true;
};
```

### Anchor Date Strategy
**Decision**: Generate vacation candidates starting from strategic "anchor" dates rather than testing every possible date.

**Anchor Types**:
1. **Holidays**: Start 1-7 days before each holiday
2. **RDO Fridays**: Start 1-7 days before each RDO (for 9/80 schedules)
3. **Fridays**: Every Friday in the date range (common vacation start day)
4. **Mondays**: Every Monday in the date range (common vacation end day)

**Rationale**:
- Reduces computational cost by focusing on high-potential dates
- Holidays and RDOs are natural magnets for vacation planning
- Fridays/Mondays align with typical vacation patterns
- Covers the vast majority of meaningful vacation opportunities
- Testing every date would generate mostly redundant, lower-quality recommendations

**Performance**: Generates thousands of candidates, then filters and sorts by composite score to find top 15.

### User Interface Design
**Decision**: Collapsible panel with year selector, trip length filter, and score visualization.

**Features** ([src/components/VacationRecommender/VacationRecommender.tsx](src/components/VacationRecommender/VacationRecommender.tsx)):
1. **Collapsed State**:
   - Slim card: "Vince's Top Picks" with a one-line description and a "Show picks" button (count badge appears once recommendations have been generated)
   - Minimal visual footprint when not in use
   - Recommendation generation is deferred until the panel is first expanded

2. **Expanded State**:
   - **Year Selector**: Choose from current year + 2 future years (defaults to next year in Q4), limited to years with holiday data
   - **Trip Length Filter**: All / Short (≤7 days) / Medium (8-14 days) / Long (>14 days)
   - **Top 10 Recommendations**: Ranked list with detailed cards
   - **Definitions Section**: Explains efficiency and bracketed concepts

3. **Recommendation Rows** (one compact row per pick):
   - Rank, date range, "N days off for Xh · Y× value"
   - Tags: Bracketed, holidays, RDOs, weekend days
   - Score label (Excellent/Great/Good/Fair) and value, with a **single stacked bar** showing each component's points out of 100 (purple efficiency /50, green bracketing /25, orange length /25); hover shows the breakdown
   - "+ Add" button; disabled as "Over balance" when `canAffordVacation` says the pick would push the forecast negative

4. **Responsive Design**: Cards stack vertically, compact on mobile

**Score Visualization**: `scoreParts(rec)` in VacationRecommender.tsx mirrors `calculateScore` and returns each component's points; the three `.score-seg` spans are laid out side by side at those widths (%), so the bar's total length is the score.

### Filter Pipeline
**Decision**: Generate large pool of candidates first, then apply filters.

**Pipeline** ([src/components/VacationRecommender/VacationRecommender.tsx](src/components/VacationRecommender/VacationRecommender.tsx)):
1. Generate up to 10,000 candidates using `generateVacationRecommendations()`
2. Apply trip length filter (all/short/medium/long)
3. Take top 10 from filtered results

**Rationale**:
- Ensures filters see the full pool of possibilities
- Prevents bias toward short or long trips in the generation phase

**Performance Optimization**:
- Two-stage memoization: the candidate pool is memoized per year (independent of the trip length filter), and filtering is a separate cheap memo — switching filters never regenerates the pool
- Generation is deferred until the panel is first expanded, so it never runs for users who don't open it
- The engine builds holiday lookup sets (YYYYMMDD integer keys) once per run and reuses them across all candidate evaluations instead of scanning the holiday array per day

### Integration with Calendar
**Decision**: "Add to Calendar" button directly creates vacation from recommendation.

**User Flow**:
1. User browses recommendations
2. Clicks "Add to Calendar" on a recommendation
3. `onSelectRecommendation` callback creates PlannedVacation from recommendation data
4. Vacation appears immediately in calendar and balance calculations
5. User can edit/delete like any manually-created vacation

**Benefits**:
- Seamless workflow from discovery to planning
- No manual date entry required
- Instant visual feedback in calendar

### No Deduplication
**Decision**: Do not deduplicate overlapping vacation recommendations.

**Rationale** (per user request):
- User may want to see multiple options for the same general timeframe
- Different lengths and start/end dates have different hour costs
- Allows user to compare trade-offs (e.g., 5 days vs. 7 days starting same week)
- Sorting by composite score naturally bubbles best options to top

## Calendar Export

**Decision**: "Export" in the Planned vacations header downloads upcoming vacations as `jpl-vacations.ics` ([src/utils/icsExport.ts](src/utils/icsExport.ts)).

- All-day events: `DTSTART;VALUE=DATE` is the first day, `DTEND` the day *after* the last (exclusive, per RFC 5545); dates come from local components
- `UID` is `<vacation id>@jpl-vacation-forecast`, so re-importing updates the same events instead of duplicating them
- Summary is the description (or "Vacation"); the description carries net hours and the Personal Day note; marked busy / out of office (`TRANSP:OPAQUE`, `X-MICROSOFT-CDO-BUSYSTATUS:OOF`)
- `DTSTAMP` is the only UTC value in the app — it's a timestamp, which RFC 5545 requires in UTC
- Text is escaped and lines folded at 75 octets; CRLF line endings

## Validation and Error Handling

### Negative Balance Prevention
**Decision**: Block vacation creation if it would drive the projected balance negative at any point in the forecast.

**Implementation**:
- Pre-validate vacation requests using `canAffordVacation()`, which checks the minimum projected weekly balance across the whole forecast with the candidate vacation included — not just the balance at the vacation's own end date
- Display clear error message with required hours and the lowest projected balance
- The edit modal additionally rejects date changes that would overlap another vacation, and enforces one Personal Day per calendar year
- User must either adjust dates or wait for more accrual

### Date Range Validation
**Decision**: Support both forward and backward selection.

**Rationale**:
- Users may click end date before start date
- Automatically normalize to [earlier, later] range
- Provides more flexible, forgiving interface

## Styling Approach

### Design Tokens
**Decision**: All colors, radii, spacing and shadows come from CSS variables in [src/index.css](src/index.css), defined for `:root` (light) and `:root.dark`.

- Use tokens (`--bg-secondary`, `--text-secondary`, `--border-primary`, `--primary-soft`, `--calendar-*`, …) rather than hex values; older variable names are kept as aliases
- Shared building blocks live in index.css: `.btn` (+ `-primary`, `-secondary`, `-ghost`, `-danger`, `-danger-ghost`, `-sm`, `-lg`, `-block`), `.icon-btn`, `.segmented`, `.card`, `.field`, `.checkbox-row`, `.alert-*`
- In dark mode `--text-inverse` is dark, because `--primary` is a light blue there; use it for text on primary/danger fills
- Theme follows the system setting until the user toggles it; the explicit choice is saved in `localStorage.theme`
- Only system fonts (Inter if installed) — the CSP blocks external font hosts

### CSS Architecture
**Decision**: Component-scoped CSS files co-located with components.

**Benefits**:
- Easy to find styles related to specific components
- Clear organization matching component structure
- No CSS-in-JS complexity or runtime overhead

### Responsive Design
**Decision**: Single-column layout on mobile, dual-calendar view on desktop.

**Breakpoint**: 768px (plus 1100px, where 6/12-month grids drop from 3 to 2 columns)
- Below 768px: one month per row, stacked toolbar, two-column summary tiles
- Above 768px: side-by-side months

**Implementation**: Pure CSS media queries on `.month-grid--2/6/12`.

## Future Considerations

### Potential Enhancements
1. **Holiday Customization**: UI for adding/editing holidays
2. **Export Functionality**: Export to Excel/CSV (iCalendar export is done, see below)
3. **Multiple Scenarios**: ~~Compare different vacation planning scenarios~~ (what-if plans)
4. **Accrual Caps**: ~~Enforce maximum balance limits~~ (the 320h cap is modeled, and the cap planner shows what it costs)
5. **Carry-over Rules**: Model year-end carry-over limits
6. **Team View**: Share vacation schedules with team members (would require backend)

### Technical Debt
- Tests: utility unit tests in `src/utils/__tests__` (Node) and component tests in `src/components/__tests__` (React Testing Library in jsdom, opted into per file with `// @vitest-environment jsdom`). `src/test/setup.ts` adds jest-dom matchers, cleanup, and jsdom stand-ins (`matchMedia`, `ResizeObserver`, `scrollIntoView`). App-level tests use `src/test/appHelpers.tsx`: `seedStorage`, `renderApp` (fakes only `Date`, fixed to Dec 12 2026, so timers stay real), `getDayTile` / `getDayHoverTarget` for calendar days
- `@testing-library/jest-dom` is pinned to v6 because v8 requires Vitest 5
- **Changing dependencies**: npm 10's `npm install` crashes (`Cannot read properties of null (reading 'edgesOut')`) while resolving vitest's optional peer dependencies, even with no lockfile. Use `npx npm@11 install …` to add/update packages; `npm ci` (used by deploy.yml) works with either version
- `overrides` forces `glob@^15` under `workbox-build` (its `glob@11` pulls in a vulnerable minimatch; workbox only calls `globSync` at build time to list precache files). Drop the override once workbox-build ships a newer glob
- `npm audit` still lists `@grpc/grpc-js` via `firebase@12`; it's only used by Firestore's Node build, not the browser bundle. Firebase 13 fixes it, but that's a major upgrade that needs a real sign-in/sync test
- Lint: `npm run lint` (flat config in `eslint.config.js`: typescript-eslint recommended, react-hooks, react-refresh; react-refresh is off for test files). No `any` — take `unknown` and narrow (see the guards in `validation.ts`)
- Holiday data is static and currently defined through 2028 (could use a holiday API); the recommender's year selector only offers years with data
- Cloud sync uses last-writer-wins per key via `updatedAt` timestamps — no field-level merging of concurrent edits from two devices
- No offline indicator (the service worker makes it work offline, but there's no indication)
- Type safety could be enhanced with stricter TypeScript config

## Testing Recommendations

When making changes, manually test:
1. **Timezone handling**: Test in Pacific, Eastern, UTC timezones (especially around DST transitions)
2. **Saturday balances**: Each Saturday tile shows the ending balance of the Mon–Sun week whose workdays are in that row; no other day shows a balance
3. **RDO calculation**: Verify odd-Friday pattern across year boundaries for 9/80 schedules
4. **Accrual transitions**: Test when years of service crosses the 4-year or 9-year thresholds
5. **Anniversary boundaries**: Ensure weeks containing anniversaries get correct accrual rate
6. **Month boundaries**: Verify calendar tiles hide/show correctly at month edges
7. **Negative balance**: Try to create vacation that exceeds available balance
8. **Personal Day**:
   - Apply Personal Day to vacation, verify 8-hour reduction
   - Verify only one Personal Day can be used per year
   - Test year-end rollover (unused Personal Day adds 8 hours on Dec 31)
   - Test "already used" checkbox prevents double-counting
9. **Schedule-specific holidays**: Verify 5/40 and 9/80 employees see correct holidays
10. **Holiday versioning**: Update holiday version and verify existing users get new data
11. **Multi-month views**: Test 1, 2, 6, and 12-month calendar views on various screen sizes
13. **Vacation Recommendations**:
   - Verify composite scoring produces sensible rankings
   - Test bracketed vacation detection with various configurations
   - Confirm year selector defaults to next year in Q4
   - Test trip length filter (short/long) produces correct results
   - Verify "Add to Calendar" button creates vacations correctly
   - Check that recommendations update when work schedule or holidays change
   - Test score visualization progress bars display correctly

## Key Files Reference

### Core Utilities
- [src/utils/dateUtils.ts](src/utils/dateUtils.ts) - Date formatting and parsing (LOCAL TIME ONLY!)
- [src/utils/workScheduleUtils.ts](src/utils/workScheduleUtils.ts) - RDO calculation and work hours
- [src/utils/accrualCalculator.ts](src/utils/accrualCalculator.ts) - Continuous accrual logic with anniversary handling
- [src/utils/balanceCalculator.ts](src/utils/balanceCalculator.ts) - Week-by-week balance projection with Personal Day rollover
- [src/utils/calendarDataMapper.ts](src/utils/calendarDataMapper.ts) - Maps weekly data to daily calendar tiles
- [src/utils/holidayLoader.ts](src/utils/holidayLoader.ts) - Schedule-aware holiday filtering
- [src/utils/vacationRecommender.ts](src/utils/vacationRecommender.ts) - Vacation recommendation engine with composite scoring

### Components
- [src/components/WelcomeScreen/WelcomeScreen.tsx](src/components/WelcomeScreen/WelcomeScreen.tsx) - Initial user entry point
- [src/components/UserInputForm/UserInputForm.tsx](src/components/UserInputForm/UserInputForm.tsx) - Profile setup with Personal Day option
- [src/components/Calendar/CalendarView.tsx](src/components/Calendar/CalendarView.tsx) - Multi-month interactive calendar
- [src/components/Calendar/VacationEditModal.tsx](src/components/Calendar/VacationEditModal.tsx) - Vacation editor with Personal Day toggle
- [src/components/Calendar/CalendarLegend.tsx](src/components/Calendar/CalendarLegend.tsx) - Legend including 'P' indicator
- [src/components/VacationRecommender/VacationRecommender.tsx](src/components/VacationRecommender/VacationRecommender.tsx) - Vacation recommendation UI with score visualization
- [src/components/VacationRecommender/VacationRecommender.css](src/components/VacationRecommender/VacationRecommender.css) - Styling for recommendation cards and progress bars

### Data & Configuration
- [src/data/holidays.json](src/data/holidays.json) - Holiday definitions for 2025-2028
- [src/types/index.ts](src/types/index.ts) - TypeScript interfaces including Personal Day fields

### Hooks
- [src/hooks/useVacationCalculator.ts](src/hooks/useVacationCalculator.ts) - Main calculation hook with data migration logic
- [src/hooks/useAuth.ts](src/hooks/useAuth.ts) - Google authentication for cloud sync

## Lessons Learned

1. **Timezone bugs are subtle**: Always test date handling in multiple timezones, especially around boundaries and DST transitions
2. **Local time is simpler**: For date-only operations, local time components are more intuitive than UTC
3. **Visual feedback matters**: Hover previews, selection states, and visual indicators (like 'P' for Personal Day) make the interface more predictable
4. **Validation upfront**: Block invalid actions rather than allowing them and showing errors afterward
5. **Co-location works**: Keeping related files together (component + CSS) improves maintainability
6. **Data migration is critical**: When changing data schemas or business rules (like RDO patterns), implement automatic migration to avoid breaking existing users
7. **Versioning enables updates**: Holiday data versioning allows pushing updates to existing users without forcing a full reset
8. **Boundary conditions matter**: Anniversary dates, year-end rollovers, and week boundaries need special handling to ensure accurate calculations
9. **User onboarding sets the tone**: WelcomeScreen provides clear entry points for new vs. returning users
10. **Optional features should degrade gracefully**: Cloud sync works when available but doesn't prevent app usage when unavailable
