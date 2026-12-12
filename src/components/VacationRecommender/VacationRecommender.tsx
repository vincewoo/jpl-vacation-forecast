import React, { useState, useMemo } from 'react';
import { UserProfile, PlannedVacation, Holiday } from '../../types';
import { generateVacationRecommendations, VacationRecommendation } from '../../utils/vacationRecommender';
import { parseDate } from '../../utils/dateUtils';
import { getAvailableHolidayYears } from '../../utils/holidayLoader';
import { CloseIcon, PlusIcon, SparkleIcon, ChevronRightIcon } from '../Icons/Icons';
import './VacationRecommender.css';

interface VacationRecommenderProps {
  userProfile: UserProfile;
  holidays: Holiday[];
  plannedVacations: PlannedVacation[];
  onSelectRecommendation: (recommendation: VacationRecommendation) => void;
  canAffordVacation: (vacation: Omit<PlannedVacation, 'id'>) => {
    canAfford: boolean;
    projectedBalance: number;
    capHoursSaved?: number;
  };
}

// Score components, as points out of 100 (see calculateScore in vacationRecommender.ts)
const scoreParts = (rec: VacationRecommendation) => {
  const normalizedEfficiency =
    rec.vacationHours === 0 ? (rec.totalDays >= 4 ? 3.0 : 1.5) : Math.min(rec.efficiency, 5.0);
  return {
    efficiency: (normalizedEfficiency / 5.0) * 50,
    bracketing: rec.isBracketed ? 25 : 0,
    length: Math.min((Math.log(rec.totalDays) / Math.log(14)) * 25, 25),
  };
};

const VacationRecommender: React.FC<VacationRecommenderProps> = ({
  userProfile,
  holidays,
  plannedVacations,
  onSelectRecommendation,
  canAffordVacation,
}) => {
  const [isExpanded, setIsExpanded] = useState(false);
  // Recommendation generation is deferred until the panel is first expanded so
  // the (relatively expensive) pool generation doesn't run on every page load
  // for users who never open the panel. Sticky so collapsing keeps the cache.
  const [hasExpanded, setHasExpanded] = useState(false);
  // Default to next year if we're in Q4, otherwise current year
  const defaultYear = new Date().getMonth() >= 9 ? new Date().getFullYear() + 1 : new Date().getFullYear();
  const [selectedYear, setSelectedYear] = useState<number>(defaultYear);
  const [tripLengthFilter, setTripLengthFilter] = useState<'all' | 'short' | 'medium' | 'long'>('all');

  const handleExpand = () => {
    setIsExpanded(true);
    setHasExpanded(true);
  };

  // Generate the full recommendation pool for the selected year.
  // Deliberately independent of tripLengthFilter so switching filters reuses
  // the pool instead of regenerating it.
  const recommendationPool = useMemo(() => {
    if (!hasExpanded) return [];

    const startDate = new Date(selectedYear, 0, 1);
    const endDate = new Date(selectedYear, 11, 31);

    return generateVacationRecommendations(
      userProfile.workSchedule,
      holidays,
      startDate > new Date() ? startDate : new Date(), // Don't recommend past dates
      endDate,
      plannedVacations,
      10000 // Generate a huge pool to filter from
    );
  }, [hasExpanded, userProfile.workSchedule, holidays, plannedVacations, selectedYear]);

  // Apply the trip length filter to the pool and take the top 10
  const recommendations = useMemo(() => {
    let filteredRecs = recommendationPool;

    // Short: ≤7 days (up to 1 week)
    // Medium: 8-14 days (1-2 weeks)
    // Long: >14 days (2+ weeks)
    if (tripLengthFilter === 'short') {
      filteredRecs = filteredRecs.filter(rec => rec.totalDays <= 7);
    } else if (tripLengthFilter === 'medium') {
      filteredRecs = filteredRecs.filter(rec => rec.totalDays >= 8 && rec.totalDays <= 14);
    } else if (tripLengthFilter === 'long') {
      filteredRecs = filteredRecs.filter(rec => rec.totalDays > 14);
    }

    return filteredRecs.slice(0, 10);
  }, [recommendationPool, tripLengthFilter]);

  // Whether each shown pick fits in the balance (checked against the whole
  // forecast), and how many hours it keeps from being lost to the 320h cap
  const affordability = useMemo(() => {
    const map = new Map<string, { canAfford: boolean; capHoursSaved: number }>();
    recommendations.forEach((rec) => {
      const result = canAffordVacation({ startDate: rec.startDate, endDate: rec.endDate });
      map.set(rec.id, { canAfford: result.canAfford, capHoursSaved: result.capHoursSaved ?? 0 });
    });
    return map;
  }, [recommendations, canAffordVacation]);

  // When every pick only uses hours the cap would take anyway (you're at the
  // cap for good), one note says so instead of the same tag on every row
  const allPicksSaveFullCost = useMemo(
    () =>
      recommendations.length > 0 &&
      recommendations.every((rec) => {
        const saved = affordability.get(rec.id)?.capHoursSaved ?? 0;
        return rec.vacationHours > 0 && saved >= rec.vacationHours - 0.5;
      }),
    [recommendations, affordability]
  );

  const availableYears = useMemo(() => {
    const now = new Date();
    const currentYear = now.getFullYear();
    const currentMonth = now.getMonth();

    // If we're in Q4 (Oct-Dec), skip current year and show next 3 years
    // Otherwise show current year + next 2 years
    const candidates = currentMonth >= 9
      ? [currentYear + 1, currentYear + 2, currentYear + 3]
      : [currentYear, currentYear + 1, currentYear + 2];

    // Only offer years we actually have holiday data for — without holidays the
    // recommendations would silently treat holidays as workdays.
    const dataYears = new Set(getAvailableHolidayYears());
    const withData = candidates.filter(year => dataYears.has(year));
    return withData.length > 0 ? withData : candidates;
  }, []);

  const formatDateRange = (startDate: string, endDate: string): string => {
    const start = parseDate(startDate);
    const end = parseDate(endDate);

    const monthDay = (d: Date) => d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
    if (start.getFullYear() !== end.getFullYear()) {
      return `${monthDay(start)}, ${start.getFullYear()} – ${monthDay(end)}, ${end.getFullYear()}`;
    }
    if (start.getMonth() === end.getMonth()) {
      return `${monthDay(start)} – ${end.getDate()}, ${end.getFullYear()}`;
    }
    return `${monthDay(start)} – ${monthDay(end)}, ${end.getFullYear()}`;
  };

  const getScoreLabel = (score: number): { text: string; className: string } => {
    // Score is based on composite formula (max 100):
    // 50% efficiency, 25% bracketing, 25% length
    // 80+ = Excellent (top tier opportunities)
    // 65+ = Great (strong opportunities)
    // 50+ = Good (solid opportunities)
    // <50 = Fair (moderate opportunities)
    if (score >= 80) return { text: 'Excellent', className: 'excellent' };
    if (score >= 65) return { text: 'Great', className: 'great' };
    if (score >= 50) return { text: 'Good', className: 'good' };
    return { text: 'Fair', className: 'fair' };
  };

  const lengthOptions: { value: typeof tripLengthFilter; label: string }[] = [
    { value: 'all', label: 'Any length' },
    { value: 'short', label: '≤ 1 week' },
    { value: 'medium', label: '1–2 weeks' },
    { value: 'long', label: '2+ weeks' },
  ];

  if (!isExpanded) {
    return (
      <section className="vacation-recommender-collapsed card">
        <span className="recommender-icon" aria-hidden="true">
          <SparkleIcon />
        </span>
        <div className="recommender-intro">
          <h2>Vince's Top Picks</h2>
          <p>Dates that turn the fewest vacation hours into the most time off, around holidays, weekends and RDOs.</p>
        </div>
        <button
          className="btn btn-primary"
          onClick={handleExpand}
          aria-label="Show vacation recommendations"
        >
          Show picks
          {hasExpanded && <span className="badge">{recommendations.length}</span>}
          <ChevronRightIcon />
        </button>
      </section>
    );
  }

  return (
    <section className="vacation-recommender card" aria-labelledby="recommender-title">
      <header className="recommender-header">
        <span className="recommender-icon" aria-hidden="true">
          <SparkleIcon />
        </span>
        <div className="recommender-intro">
          <h2 id="recommender-title">Vince's Top Picks</h2>
          <p>Maximize your time off by booking around holidays, weekends and RDOs.</p>
        </div>
        <button
          className="icon-btn"
          onClick={() => setIsExpanded(false)}
          aria-label="Hide recommendations"
          title="Hide"
        >
          <CloseIcon />
        </button>
      </header>

      <div className="recommender-controls">
        <div className="segmented" role="group" aria-label="Year">
          {availableYears.map(year => (
            <button
              key={year}
              aria-pressed={selectedYear === year}
              onClick={() => setSelectedYear(year)}
            >
              {year}
            </button>
          ))}
        </div>
        <div className="segmented" role="group" aria-label="Trip length">
          {lengthOptions.map(({ value, label }) => (
            <button
              key={value}
              aria-pressed={tripLengthFilter === value}
              onClick={() => setTripLengthFilter(value)}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {recommendations.length === 0 ? (
        <div className="no-recommendations">
          <p>No high-value vacation opportunities found for {selectedYear}.</p>
          <p className="hint">Try a different year or trip length.</p>
        </div>
      ) : (
        <>
          {allPicksSaveFullCost && (
            <p className="recommender-cap-note">
              You're headed for the 320h cap, so each pick uses hours you'd otherwise lose.
            </p>
          )}
          <ol className="recommendations-list">
            {recommendations.map((rec, index) => {
              const scoreInfo = getScoreLabel(rec.score);
              const parts = scoreParts(rec);
              const { canAfford, capHoursSaved } = affordability.get(rec.id) ?? { canAfford: true, capHoursSaved: 0 };
              const value = rec.efficiency === 999 ? '∞' : `${rec.efficiency.toFixed(1)}×`;

              return (
                <li key={rec.id} className="pick-row">
                  <span className="pick-rank">{index + 1}</span>

                  <div className="pick-main">
                    <div className="pick-dates">{formatDateRange(rec.startDate, rec.endDate)}</div>
                    <div className="pick-stats">
                      <strong>{rec.totalDays} days off</strong> for {rec.vacationHours}h
                      <span className="pick-value">{value} value</span>
                    </div>
                    <div className="pick-tags">
                      {capHoursSaved >= 0.5 && !allPicksSaveFullCost && (
                        <span
                          className="pick-tag cap-saver"
                          title="Hours you'd otherwise lose to the 320h cap in the next 2 years"
                        >
                          Saves {Math.round(capHoursSaved)}h from the cap
                        </span>
                      )}
                      {rec.isBracketed && (
                        <span className="pick-tag bracketed" title="Starts and ends on a free day, with workdays on either side">
                          Bracketed
                        </span>
                      )}
                      {rec.freeDays.holidays > 0 && (
                        <span className="pick-tag holiday">
                          {rec.freeDays.holidays} holiday{rec.freeDays.holidays > 1 ? 's' : ''}
                        </span>
                      )}
                      {rec.freeDays.rdos > 0 && (
                        <span className="pick-tag rdo">
                          {rec.freeDays.rdos} RDO{rec.freeDays.rdos > 1 ? 's' : ''}
                        </span>
                      )}
                      {rec.freeDays.weekends > 0 && (
                        <span className="pick-tag">
                          {rec.freeDays.weekends} weekend day{rec.freeDays.weekends > 1 ? 's' : ''}
                        </span>
                      )}
                    </div>
                  </div>

                  <div
                    className="pick-score"
                    title={`Score ${rec.score.toFixed(1)} / 100\nEfficiency ${parts.efficiency.toFixed(1)} / 50\nBracketing ${parts.bracketing} / 25\nLength ${parts.length.toFixed(1)} / 25`}
                  >
                    <div className="pick-score-head">
                      <span className={`score-badge ${scoreInfo.className}`}>{scoreInfo.text}</span>
                      <span className="pick-score-value">{rec.score.toFixed(0)}</span>
                    </div>
                    <div className="score-bar" aria-label={`Score ${rec.score.toFixed(1)} out of 100`}>
                      <span className="score-seg efficiency" style={{ width: `${parts.efficiency}%` }} />
                      <span className="score-seg bracketing" style={{ width: `${parts.bracketing}%` }} />
                      <span className="score-seg length" style={{ width: `${parts.length}%` }} />
                    </div>
                  </div>

                  <button
                    className="btn btn-secondary btn-sm pick-add"
                    onClick={() => onSelectRecommendation(rec)}
                    disabled={!canAfford}
                    title={canAfford ? 'Add to calendar' : 'Not enough balance for this trip'}
                  >
                    {canAfford ? (
                      <>
                        <PlusIcon />
                        Add
                      </>
                    ) : (
                      'Over balance'
                    )}
                  </button>
                </li>
              );
            })}
          </ol>
        </>
      )}

      <footer className="recommender-footer">
        <span className="legend-dot efficiency" /> Efficiency (50%): days off ÷ workdays used
        <span className="legend-dot bracketing" /> Bracketed (25%): starts and ends on a free day next to workdays
        <span className="legend-dot length" /> Length (25%): longer trips score higher, up to 14 days
      </footer>
    </section>
  );
};

export default VacationRecommender;
