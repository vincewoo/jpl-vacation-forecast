import React, { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import { useVacationCalculator } from './hooks/useVacationCalculator';
import { useHolidays } from './hooks/useHolidays';
import { useAuth } from './hooks/useAuth';
import UserInputForm from './components/UserInputForm/UserInputForm';
import CalendarView, { CalendarJump } from './components/Calendar/CalendarView';
import { CloudSyncSettings } from './components/CloudSync/CloudSyncSettings';
import { SyncStatusIndicator } from './components/CloudSync/SyncStatusIndicator';
import WelcomeScreen from './components/WelcomeScreen/WelcomeScreen';
import LoadingScreen from './components/LoadingScreen/LoadingScreen';
import BalanceSummary from './components/BalanceSummary/BalanceSummary';
import PlanSwitcher from './components/PlanSwitcher/PlanSwitcher';
import { useVacationPlans } from './hooks/useVacationPlans';
// Recharts is large; load the chart separately so it doesn't delay first paint
const BalanceChart = lazy(() => import('./components/BalanceChart/BalanceChart'));
import ConfirmDialog from './components/ConfirmDialog/ConfirmDialog';
import HeaderMenu from './components/HeaderMenu/HeaderMenu';
import UpdateBalanceDialog from './components/UpdateBalanceDialog/UpdateBalanceDialog';
import { UserProfile } from './types';
import { AppMark, MoonIcon, SunIcon } from './components/Icons/Icons';
import holidayData from './data/holidays.json';
import './App.css';

const App: React.FC = () => {
  const {
    userProfile,
    setUserProfile,
    plannedVacations,
    addPlannedVacation,
    updatePlannedVacation,
    deletePlannedVacation,
    restorePlannedVacation,
    replacePlannedVacations,
    placeholders,
    addPlaceholder,
    updatePlaceholder,
    deletePlaceholder,
    replacePlaceholders,
    holidays,
    setHolidays,
    weeklyBalances,
    forecastPeriod,
    canAffordVacation,
    previewVacation,
    previewPlaceholder,
  } = useVacationCalculator();

  // What-if plans: the active plan's vacations are `plannedVacations`
  const {
    plans,
    activePlan,
    canCreatePlan,
    switchPlan,
    createPlan,
    renamePlan,
    deletePlan,
    planForecasts,
  } = useVacationPlans({
    plannedVacations,
    replacePlannedVacations,
    placeholders,
    replacePlaceholders,
    userProfile,
    holidays,
    forecastPeriod,
    weeklyBalances,
  });

  const { defaultHolidays } = useHolidays(
    userProfile?.workSchedule ?? null,
    forecastPeriod.startDate,
    forecastPeriod.endDate
  );

  // Authentication state
  const { user, loading: authLoading, initialSyncComplete } = useAuth();

  // Theme: an explicit choice is saved; otherwise follow the system setting
  // Clicking a week (or month) in the balance chart moves the calendar there
  const [calendarJump, setCalendarJump] = useState<CalendarJump | null>(null);
  const showInCalendar = useCallback((date: Date, highlightWeek: boolean) => {
    setCalendarJump({ date, highlightWeek, key: Date.now() });
  }, []);

  const [isDarkMode, setIsDarkMode] = useState(() => {
    const savedTheme = localStorage.getItem('theme');
    if (savedTheme === 'dark' || savedTheme === 'light') return savedTheme === 'dark';
    return window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false;
  });
  const [hasThemeChoice, setHasThemeChoice] = useState(() => localStorage.getItem('theme') !== null);

  // CloudSync panel visibility state - open by default when not signed in, closed when signed in
  const [isCloudSyncPanelOpen, setIsCloudSyncPanelOpen] = useState(true);

  // User flow state - controls whether to show UserInputForm
  const [showUserForm, setShowUserForm] = useState(false);

  // Reset Profile asks for confirmation first — it clears the profile in one go
  const [showResetConfirm, setShowResetConfirm] = useState(false);
  const closeResetConfirm = useCallback(() => setShowResetConfirm(false), []);
  const confirmReset = () => {
    setShowResetConfirm(false);
    setUserProfile(null);
  };

  // Update balance: a fresh number from a paystub, without redoing setup
  const [showUpdateBalance, setShowUpdateBalance] = useState(false);
  const closeUpdateBalance = useCallback(() => setShowUpdateBalance(false), []);
  const saveBalance = (profile: UserProfile) => {
    setShowUpdateBalance(false);
    setUserProfile(profile);
  };

  // Close the CloudSync panel when user signs in (only on initial load)
  useEffect(() => {
    if (user && initialSyncComplete) {
      setIsCloudSyncPanelOpen(false);
    }
  }, [user, initialSyncComplete]);

  // Apply theme class to document root
  useEffect(() => {
    document.documentElement.classList.toggle('dark', isDarkMode);
    if (hasThemeChoice) {
      localStorage.setItem('theme', isDarkMode ? 'dark' : 'light');
    }
  }, [isDarkMode, hasThemeChoice]);

  // Track system theme changes until the user picks one explicitly
  useEffect(() => {
    if (hasThemeChoice || !window.matchMedia) return;
    const query = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = (e: MediaQueryListEvent) => setIsDarkMode(e.matches);
    query.addEventListener('change', onChange);
    return () => query.removeEventListener('change', onChange);
  }, [hasThemeChoice]);

  const toggleTheme = () => {
    setHasThemeChoice(true);
    setIsDarkMode(!isDarkMode);
  };

  // Initialize holidays when user profile is set
  // Also handles migration from old single-year holidays to multi-year holidays
  useEffect(() => {
    if (!userProfile || defaultHolidays.length === 0) return;

    const HOLIDAY_VERSION_KEY = 'jpl-vacation-holidays-version';
    const storedVersion = localStorage.getItem(HOLIDAY_VERSION_KEY);
    const currentVersion = holidayData.version;

    const updateHolidays = () => {
      setHolidays(defaultHolidays);
      localStorage.setItem(HOLIDAY_VERSION_KEY, currentVersion);
    };

    // Initialize holidays if none exist
    if (holidays.length === 0) {
      updateHolidays();
      return;
    }

    // Check version match
    if (storedVersion !== currentVersion) {
      updateHolidays();
      return;
    }

    // Refresh if the cached holidays differ from what the current schedule and
    // holiday data produce. This covers schedule changes (different hours) and
    // any added/removed holidays or years, since defaultHolidays always
    // reflects the bundled data.
    const hasDifferentHolidays = holidays.length !== defaultHolidays.length ||
      holidays.some((h, i) => {
        const defaultH = defaultHolidays[i];
        return !defaultH || h.date !== defaultH.date || h.hours !== defaultH.hours;
      });

    if (hasDifferentHolidays) {
      updateHolidays();
    }
  }, [userProfile, holidays, defaultHolidays, setHolidays]);

  // Determine what to render based on auth state and user profile
  const renderMainContent = () => {
    // Show loading while checking authentication
    if (authLoading) {
      return <LoadingScreen message="Checking authentication..." />;
    }

    // User has profile - show dashboard
    if (userProfile) {
      return (
        <div className="dashboard">
          <ConfirmDialog
            isOpen={showResetConfirm}
            title="Reset your profile?"
            message={
              <>
                Your start date, balance and work schedule will be cleared and you'll go back to setup.
                Your planned vacations are kept.
              </>
            }
            confirmLabel="Reset Profile"
            destructive
            onConfirm={confirmReset}
            onCancel={closeResetConfirm}
          />

          <UpdateBalanceDialog
            isOpen={showUpdateBalance}
            userProfile={userProfile}
            plannedVacations={plannedVacations}
            holidays={holidays}
            onSave={saveBalance}
            onCancel={closeUpdateBalance}
          />

          <PlanSwitcher
            plans={plans}
            activePlanId={activePlan.id}
            canCreatePlan={canCreatePlan}
            workSchedule={userProfile.workSchedule}
            holidays={holidays}
            onSwitch={switchPlan}
            onCreate={createPlan}
            onRename={renamePlan}
            onDelete={deletePlan}
          />

          <BalanceSummary
            userProfile={userProfile}
            weeklyBalances={weeklyBalances}
            plannedVacations={plannedVacations}
            holidays={holidays}
            placeholders={placeholders}
            onUpdateBalance={() => setShowUpdateBalance(true)}
            onShowInCalendar={showInCalendar}
          />

          <Suspense fallback={<div className="balance-chart-placeholder card" aria-hidden="true" />}>
            <BalanceChart
              userProfile={userProfile}
              weeklyBalances={weeklyBalances}
              onShowInCalendar={showInCalendar}
              planForecasts={planForecasts}
            />
          </Suspense>

          <CloudSyncSettings
            isOpen={isCloudSyncPanelOpen}
            onClose={() => setIsCloudSyncPanelOpen(false)}
          />

          <CalendarView
            weeklyBalances={weeklyBalances}
            plannedVacations={plannedVacations}
            holidays={holidays}
            userProfile={userProfile}
            onAddVacation={addPlannedVacation}
            onUpdateVacation={updatePlannedVacation}
            onDeleteVacation={deletePlannedVacation}
            onRestoreVacation={restorePlannedVacation}
            canAffordVacation={canAffordVacation}
            previewVacation={previewVacation}
            jumpTo={calendarJump}
            planId={activePlan.id}
            placeholders={placeholders}
            forecastEnd={forecastPeriod.endDate}
            onAddPlaceholder={addPlaceholder}
            onUpdatePlaceholder={(id, trip) => updatePlaceholder(id, { ...trip, description: trip.description })}
            onDeletePlaceholder={deletePlaceholder}
            previewPlaceholder={previewPlaceholder}
          />
        </div>
      );
    }

    // User is signed in but no profile yet
    if (user && !userProfile) {
      // If sync is still in progress, show loading
      if (!initialSyncComplete) {
        return <LoadingScreen message="Loading your data..." />;
      }
      // Sync complete but no profile found - show form
      return (
        <UserInputForm
          onSubmit={setUserProfile}
          onBack={() => setShowUserForm(false)}
        />
      );
    }

    // Show user input form if user chose to be a new user
    if (showUserForm) {
      return (
        <UserInputForm
          onSubmit={setUserProfile}
          onBack={() => setShowUserForm(false)}
        />
      );
    }

    // No profile, not signed in - show welcome screen
    return <WelcomeScreen onNewUser={() => setShowUserForm(true)} />;
  };

  return (
    <div className="app">
      <header className="app-header">
        <div className="app-header-inner">
          <div className="app-brand">
            <AppMark size={30} />
            <h1>
              <span className="brand-org">JPL</span> Vacation Forecast
            </h1>
          </div>
          <div className="app-header-actions">
            <SyncStatusIndicator onClick={() => setIsCloudSyncPanelOpen(!isCloudSyncPanelOpen)} />
            <button
              onClick={toggleTheme}
              className="icon-btn"
              aria-label={isDarkMode ? 'Switch to light mode' : 'Switch to dark mode'}
              title={isDarkMode ? 'Light mode' : 'Dark mode'}
            >
              {isDarkMode ? <SunIcon /> : <MoonIcon />}
            </button>
            {userProfile && (
              <HeaderMenu
                onUpdateBalance={() => setShowUpdateBalance(true)}
                onResetProfile={() => setShowResetConfirm(true)}
              />
            )}
          </div>
        </div>
      </header>

      <main className="app-main">
        {renderMainContent()}
      </main>
    </div>
  );
};

export default App;
