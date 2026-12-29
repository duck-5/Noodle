import { useCallback, useEffect, useRef, useState } from 'react';
import type { translations } from '../shared/i18n.js';
import type {
  DashboardInsight,
  DashboardStatisticsResult,
  StatisticId,
} from '@tautracker/moodle-client';

type TranslationKey = keyof typeof translations['en'];
type TranslateFn = (key: TranslationKey) => string;

export function StatsIcon({ size = 18 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M3 3v18h18" />
      <rect x="7" y="11" width="3" height="6" rx="1" />
      <rect x="12" y="7" width="3" height="10" rx="1" />
      <rect x="17" y="13" width="3" height="4" rx="1" />
    </svg>
  );
}

function formatInsightText(
  insight: DashboardInsight,
  t: TranslateFn
): string {
  let msg = t(insight.key as TranslationKey) || insight.key;
  for (const [k, v] of Object.entries(insight.params)) {
    msg = msg.replace(new RegExp(`\\{${k}\\}`, 'g'), String(v));
  }
  return msg;
}

interface DashboardInsightsStripProps {
  insights: DashboardInsight[];
  t: TranslateFn;
  onSelectInsight: (statId: StatisticId) => void;
}

const INSIGHTS_AUTO_SCROLL_MS = 7000;
const INSIGHTS_WHEEL_COOLDOWN_MS = 180;
const INSIGHTS_FADE_OUT_MS = 150;
const INSIGHTS_FADE_IN_MS = 220;

export function DashboardInsightsStrip({
  insights,
  t,
  onSelectInsight,
}: DashboardInsightsStripProps) {
  const [activeIndex, setActiveIndex] = useState(0);
  const [displayIndex, setDisplayIndex] = useState(0);
  const [phase, setPhase] = useState<'idle' | 'out' | 'in'>('idle');
  const [direction, setDirection] = useState<1 | -1>(1);
  const [isHovered, setIsHovered] = useState(false);
  const stripRef = useRef<HTMLDivElement | null>(null);
  const lastWheelAtRef = useRef(0);
  const activeIndexRef = useRef(0);
  const fadeOutTimerRef = useRef<number | null>(null);
  const fadeInTimerRef = useRef<number | null>(null);
  const insightsCount = insights?.length ?? 0;

  const transitionToIndex = useCallback(
    (nextIdx: number, dir: 1 | -1) => {
      if (insightsCount <= 0) return;
      const clampedNext = Math.max(0, Math.min(insightsCount - 1, nextIdx));
      if (clampedNext === activeIndexRef.current) return;

      activeIndexRef.current = clampedNext;
      setActiveIndex(clampedNext);
      setDirection(dir);
      setPhase('out');

      if (fadeOutTimerRef.current !== null) {
        window.clearTimeout(fadeOutTimerRef.current);
        fadeOutTimerRef.current = null;
      }
      if (fadeInTimerRef.current !== null) {
        window.clearTimeout(fadeInTimerRef.current);
        fadeInTimerRef.current = null;
      }

      fadeOutTimerRef.current = window.setTimeout(() => {
        fadeOutTimerRef.current = null;
        setDisplayIndex(clampedNext);
        setPhase('in');
        fadeInTimerRef.current = window.setTimeout(() => {
          fadeInTimerRef.current = null;
          setPhase('idle');
        }, INSIGHTS_FADE_IN_MS);
      }, INSIGHTS_FADE_OUT_MS);
    },
    [insightsCount]
  );

  useEffect(() => {
    return () => {
      if (fadeOutTimerRef.current !== null) window.clearTimeout(fadeOutTimerRef.current);
      if (fadeInTimerRef.current !== null) window.clearTimeout(fadeInTimerRef.current);
    };
  }, []);

  // Auto-advance every 7 seconds while cursor is not hovering over the container
  useEffect(() => {
    if (insightsCount <= 1 || isHovered) return;
    const timer = window.setInterval(() => {
      const current = Math.min(activeIndexRef.current, insightsCount - 1);
      const next = (current + 1) % insightsCount;
      transitionToIndex(next, 1);
    }, INSIGHTS_AUTO_SCROLL_MS);
    return () => window.clearInterval(timer);
  }, [insightsCount, isHovered, transitionToIndex]);

  // Allow mouse-wheel cycling between insights while cursor is over the container
  useEffect(() => {
    const el = stripRef.current;
    if (!el || insightsCount <= 1) return;

    const handleWheel = (e: WheelEvent) => {
      if (Math.abs(e.deltaY) < 4) return;
      const selection = typeof window !== 'undefined' ? window.getSelection()?.toString() : '';
      if (selection) return;

      e.preventDefault();
      const now = Date.now();
      if (now - lastWheelAtRef.current < INSIGHTS_WHEEL_COOLDOWN_MS) return;
      lastWheelAtRef.current = now;

      const dir: 1 | -1 = e.deltaY > 0 ? 1 : -1;
      const current = Math.min(activeIndexRef.current, insightsCount - 1);
      const next = Math.max(0, Math.min(insightsCount - 1, current + dir));
      transitionToIndex(next, dir);
    };

    el.addEventListener('wheel', handleWheel, { passive: false });
    return () => el.removeEventListener('wheel', handleWheel);
  }, [insightsCount, transitionToIndex]);

  if (!insights || insights.length === 0) return null;

  const safeActiveIndex = Math.min(activeIndex, insights.length - 1);
  const safeDisplayIndex = Math.min(displayIndex, insights.length - 1);
  const current = insights[safeDisplayIndex];
  const canGoUp = safeActiveIndex > 0;
  const canGoDown = safeActiveIndex < insights.length - 1;
  const dirClass = direction > 0 ? 'dir-down' : 'dir-up';

  return (
    <div
      ref={stripRef}
      className="dashboard-insights-strip glass-panel"
      data-testid="dashboard-insights-strip"
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
    >
      <div className="dashboard-insight-slot">
        <button
          type="button"
          className={`dashboard-insight-card tone-${current.tone} phase-${phase} ${dirClass}`}
          data-testid="dashboard-insight-card"
          onClick={() => onSelectInsight(current.id)}
        >
          <span className="dashboard-insight-icon">
            <StatsIcon size={15} />
          </span>
          <span className="dashboard-insight-body">
            <span className="dashboard-insight-kicker">{t('insights_strip_label')}</span>
            <span className="dashboard-insight-text">{formatInsightText(current, t)}</span>
          </span>
          <span className="dashboard-insight-cta">{t('insights_view_details')}</span>
        </button>
      </div>

      {insights.length > 1 && (
        <div className="dashboard-insight-nav" aria-label={t('insights_strip_label')}>
          <button
            type="button"
            className="dashboard-insight-arrow"
            data-testid="insight-prev-btn"
            disabled={!canGoUp}
            aria-label={t('insights_prev')}
            onClick={() => transitionToIndex(safeActiveIndex - 1, -1)}
          >
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
              <polyline points="18 15 12 9 6 15" />
            </svg>
          </button>

          <div className="dashboard-insight-dots" role="tablist" aria-label={t('insights_strip_label')}>
            {insights.map((ins, idx) => (
              <button
                key={`${ins.id}-${idx}`}
                type="button"
                role="tab"
                aria-selected={idx === safeActiveIndex}
                aria-label={`${t('insights_strip_label')} ${idx + 1}`}
                className={`dashboard-insight-dot${idx === safeActiveIndex ? ' active' : ''}`}
                onClick={() => transitionToIndex(idx, idx >= safeActiveIndex ? 1 : -1)}
              />
            ))}
          </div>

          <button
            type="button"
            className="dashboard-insight-arrow"
            data-testid="insight-next-btn"
            disabled={!canGoDown}
            aria-label={t('insights_next')}
            onClick={() => transitionToIndex(safeActiveIndex + 1, 1)}
          >
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
              <polyline points="6 9 12 15 18 9" />
            </svg>
          </button>
        </div>
      )}
    </div>
  );
}

interface StatisticsTabProps {
  stats: DashboardStatisticsResult;
  viewMode: 'cards' | 'list';
  onUpdateViewMode: (mode: 'cards' | 'list') => void;
  highlightedStatId: StatisticId | null;
  onClearHighlight: () => void;
  getCourseColor?: (courseId: number) => string;
  t: TranslateFn;
}

function formatLeadTimeCopy(hours: number | null, t: TranslateFn): string {
  if (hours === null) return '';
  if (hours >= 24) {
    return t('insight_habits_days_early').replace('{days}', String(Math.max(1, Math.round(hours / 24))));
  }
  if (hours >= 2) {
    return t('insight_habits_hours_early').replace('{hours}', String(Math.round(hours)));
  }
  return t('insight_habits_near_deadline');
}

export function StatisticsTab({
  stats,
  viewMode,
  onUpdateViewMode,
  highlightedStatId,
  onClearHighlight,
  getCourseColor,
  t,
}: StatisticsTabProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!highlightedStatId) return;
    const el = containerRef.current?.querySelector(`[data-stat-id="${highlightedStatId}"]`);
    if (el && typeof (el as HTMLElement).scrollIntoView === 'function') {
      (el as HTMLElement).scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
    const timer = window.setTimeout(() => {
      onClearHighlight();
    }, 3500);
    return () => window.clearTimeout(timer);
  }, [highlightedStatId, onClearHighlight]);

  const activeHighlight = highlightedStatId;

  const renderCardHeader = (title: string, desc: string, badge?: string | null) => (
    <div className="stat-card-header">
      <div>
        <h4 className="stat-card-title">{title}</h4>
        <p className="stat-card-desc">{desc}</p>
      </div>
      {badge ? <span className="stat-card-pill">{badge}</span> : null}
    </div>
  );

  // 1. Weekly Momentum
  const maxMomentum = Math.max(1, ...stats.weeklyMomentum.buckets.map((b) => b.totalCompleted));

  // 2. Net Catch-up
  const maxNet = Math.max(1, stats.netCatchUpRate.completedThisWeek, stats.netCatchUpRate.inflowThisWeek);

  // 3. Watch-time
  const totalWatchHours = Math.round((stats.watchTimeBacklog.totalUnwatchedSeconds / 3600) * 10) / 10;
  const recentWatchHours = Math.round((stats.watchTimeBacklog.recentUnwatchedSeconds / 3600) * 10) / 10;

  // 5. Grade sparkline SVG
  const gradePoints = stats.recentGrades.points;
  const gradeSvgWidth = 240;
  const gradeSvgHeight = 72;
  const gradePath = (() => {
    if (gradePoints.length < 2) return '';
    return gradePoints
      .map((p, idx) => {
        const x = 10 + (idx / Math.max(1, gradePoints.length - 1)) * (gradeSvgWidth - 20);
        const y = gradeSvgHeight - 10 - (Math.max(0, Math.min(100, p.percent)) / 100) * (gradeSvgHeight - 20);
        return `${idx === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`;
      })
      .join(' ');
  })();

  // 6. Submission habits weekday bars
  const maxWeekdayCount = Math.max(1, ...stats.submissionHabits.weekdayCounts);

  // 7. Upcoming workload daily bars
  const maxDailyLoad = Math.max(1, ...stats.upcomingWorkload.dailyCounts);

  return (
    <div ref={containerRef} className="tab-statistics" data-testid="statistics-tab">
      <div className="tab-header-row">
        <div>
          <h3>{t('statistics')}</h3>
          <p className="subtitle">{t('statistics_subtitle')}</p>
        </div>
        <div className="view-mode-toggle-group" role="group" aria-label={t('statistics')}>
          <button
            type="button"
            data-testid="stats-view-cards-btn"
            className={`view-mode-btn ${viewMode === 'cards' ? 'active' : ''}`}
            aria-pressed={viewMode === 'cards'}
            onClick={() => onUpdateViewMode('cards')}
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <rect x="3" y="3" width="7" height="7" />
              <rect x="14" y="3" width="7" height="7" />
              <rect x="14" y="14" width="7" height="7" />
              <rect x="3" y="14" width="7" height="7" />
            </svg>
            <span>{t('stats_view_cards')}</span>
          </button>
          <button
            type="button"
            data-testid="stats-view-list-btn"
            className={`view-mode-btn ${viewMode === 'list' ? 'active' : ''}`}
            aria-pressed={viewMode === 'list'}
            onClick={() => onUpdateViewMode('list')}
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <line x1="8" y1="6" x2="21" y2="6" />
              <line x1="8" y1="12" x2="21" y2="12" />
              <line x1="8" y1="18" x2="21" y2="18" />
              <line x1="3" y1="6" x2="3.01" y2="6" />
              <line x1="3" y1="12" x2="3.01" y2="12" />
              <line x1="3" y1="18" x2="3.01" y2="18" />
            </svg>
            <span>{t('stats_view_list')}</span>
          </button>
        </div>
      </div>

      <div className={`statistics-layout ${viewMode === 'list' ? 'is-list' : 'is-cards'}`}>
        {/* 1. Weekly Momentum */}
        <div
          data-stat-id="weekly_momentum"
          className={`stat-card glass-panel${activeHighlight === 'weekly_momentum' ? ' stat-card-highlighted' : ''}`}
        >
          {renderCardHeader(
            t('stat_momentum_title'),
            t('stat_momentum_desc'),
            stats.weeklyMomentum.hasEnoughData
              ? `${stats.weeklyMomentum.thisWeek} ${t('stat_unit_items')}`
              : null
          )}
          {!stats.weeklyMomentum.hasEnoughData ? (
            <p className="stat-empty-note">{t('stats_not_enough_data')}</p>
          ) : (
            <>
              <div className="stat-kpi-row">
                <div className="stat-kpi-box">
                  <span className="stat-kpi-val">{stats.weeklyMomentum.thisWeek}</span>
                  <span className="stat-kpi-label">{t('stat_momentum_this_week')}</span>
                </div>
                <div className="stat-kpi-box">
                  <span className="stat-kpi-val">{stats.weeklyMomentum.lastWeek}</span>
                  <span className="stat-kpi-label">{t('stat_momentum_last_week')}</span>
                </div>
              </div>
              <svg className="stat-svg-chart" viewBox="0 0 240 68" role="img" aria-label={t('stat_momentum_title')}>
                {stats.weeklyMomentum.buckets.map((b, idx) => {
                  const barW = 18;
                  const gap = 10;
                  const x = 10 + idx * (barW + gap);
                  const h = Math.max(4, Math.round((b.totalCompleted / maxMomentum) * 48));
                  const y = 58 - h;
                  const isCurrent = idx === 7;
                  return (
                    <rect
                      key={b.weekIndex}
                      x={x}
                      y={y}
                      width={barW}
                      height={h}
                      rx={4}
                      fill={isCurrent ? 'var(--primary)' : 'var(--text-muted)'}
                      opacity={isCurrent ? 1 : 0.45}
                    />
                  );
                })}
              </svg>
            </>
          )}
        </div>

        {/* 2. Net Weekly Catch-Up Rate */}
        <div
          data-stat-id="net_catchup_rate"
          className={`stat-card glass-panel${activeHighlight === 'net_catchup_rate' ? ' stat-card-highlighted' : ''}`}
        >
          {renderCardHeader(
            t('stat_net_title'),
            t('stat_net_desc'),
            stats.netCatchUpRate.hasEnoughData
              ? `${stats.netCatchUpRate.netDelta >= 0 ? '+' : ''}${stats.netCatchUpRate.netDelta}`
              : null
          )}
          {!stats.netCatchUpRate.hasEnoughData ? (
            <p className="stat-empty-note">{t('stats_not_enough_data')}</p>
          ) : (
            <div className="stat-bars-list">
              <div className="stat-bar-row">
                <span className="stat-bar-label">{t('stat_net_completed')}</span>
                <div className="stat-bar-track">
                  <div
                    className="stat-bar-fill is-positive"
                    style={{ width: `${Math.round((stats.netCatchUpRate.completedThisWeek / maxNet) * 100)}%` }}
                  />
                </div>
                <span className="stat-bar-val">{stats.netCatchUpRate.completedThisWeek}</span>
              </div>
              <div className="stat-bar-row">
                <span className="stat-bar-label">{t('stat_net_inflow')}</span>
                <div className="stat-bar-track">
                  <div
                    className="stat-bar-fill is-neutral"
                    style={{ width: `${Math.round((stats.netCatchUpRate.inflowThisWeek / maxNet) * 100)}%` }}
                  />
                </div>
                <span className="stat-bar-val">{stats.netCatchUpRate.inflowThisWeek}</span>
              </div>
            </div>
          )}
        </div>

        {/* 3. Watch-Time Backlog */}
        <div
          data-stat-id="watch_time_backlog"
          className={`stat-card glass-panel${activeHighlight === 'watch_time_backlog' ? ' stat-card-highlighted' : ''}`}
        >
          {renderCardHeader(
            t('stat_watchtime_title'),
            t('stat_watchtime_desc'),
            stats.watchTimeBacklog.hasEnoughData && !stats.watchTimeBacklog.allCaughtUp
              ? t('stat_watchtime_pace_label').replace(
                '{minutes}',
                String(
                  stats.watchTimeBacklog.dailyMinutesForRecentWindow ||
                  stats.watchTimeBacklog.dailyMinutesForAll14d
                )
              )
              : null
          )}
          {!stats.watchTimeBacklog.hasEnoughData ? (
            <p className="stat-empty-note">{t('stats_not_enough_data')}</p>
          ) : stats.watchTimeBacklog.allCaughtUp ? (
            <p className="stat-positive-note">{t('insight_watchtime_caught_up')}</p>
          ) : (
            <>
              <div className="stat-kpi-row">
                <div className="stat-kpi-box">
                  <span className="stat-kpi-val">
                    {totalWatchHours} {t('stat_unit_hours')}
                  </span>
                  <span className="stat-kpi-label">{t('stat_watchtime_total_hours')}</span>
                </div>
                <div className="stat-kpi-box">
                  <span className="stat-kpi-val">
                    {recentWatchHours} {t('stat_unit_hours')}
                  </span>
                  <span className="stat-kpi-label">{t('stat_watchtime_recent_hours')}</span>
                </div>
              </div>
              {stats.watchTimeBacklog.topCourses.length > 0 && (
                <div className="stat-bars-list">
                  {stats.watchTimeBacklog.topCourses.map((c) => {
                    const hrs = Math.round((c.unwatchedSeconds / 3600) * 10) / 10;
                    const maxSec = Math.max(1, stats.watchTimeBacklog.topCourses[0].unwatchedSeconds);
                    return (
                      <div key={c.courseId} className="stat-bar-row">
                        <span className="stat-bar-label" title={c.courseName}>
                          {c.courseName}
                        </span>
                        <div className="stat-bar-track">
                          <div
                            className="stat-bar-fill is-primary"
                            style={{
                              width: `${Math.round((c.unwatchedSeconds / maxSec) * 100)}%`,
                              ...(getCourseColor ? { backgroundColor: getCourseColor(c.courseId) } : {}),
                            }}
                          />
                        </div>
                        <span className="stat-bar-val">
                          {hrs} {t('stat_unit_hours')}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          )}
        </div>

        {/* 4. Course Bottleneck */}
        <div
          data-stat-id="course_bottleneck"
          className={`stat-card glass-panel${activeHighlight === 'course_bottleneck' ? ' stat-card-highlighted' : ''}`}
        >
          {renderCardHeader(
            t('stat_bottleneck_title'),
            t('stat_bottleneck_desc'),
            stats.courseBottleneck.spotlight
              ? stats.courseBottleneck.spotlight.courseName
              : null
          )}
          {!stats.courseBottleneck.hasEnoughData ? (
            <p className="stat-empty-note">{t('stats_not_enough_data')}</p>
          ) : (
            <div className="stat-bars-list">
              {stats.courseBottleneck.courses.map((c) => {
                const count =
                  c.recentUnfinishedCount > 0 ? c.recentUnfinishedCount : c.totalUnfinishedCount;
                const maxCount = Math.max(
                  1,
                  ...stats.courseBottleneck.courses.map((x) =>
                    x.recentUnfinishedCount > 0 ? x.recentUnfinishedCount : x.totalUnfinishedCount
                  )
                );
                return (
                  <div key={c.courseId} className="stat-bar-row">
                    <span className="stat-bar-label" title={c.courseName}>
                      {c.courseName}
                    </span>
                    <div className="stat-bar-track">
                      <div
                        className="stat-bar-fill is-warning"
                        style={{
                          width: `${Math.round((count / maxCount) * 100)}%`,
                          ...(getCourseColor ? { backgroundColor: getCourseColor(c.courseId) } : {}),
                        }}
                      />
                    </div>
                    <span className="stat-bar-val">
                      {t('stat_bottleneck_open').replace('{count}', String(count))}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* 5. Recent Grade Changes */}
        <div
          data-stat-id="recent_grades"
          className={`stat-card glass-panel${activeHighlight === 'recent_grades' ? ' stat-card-highlighted' : ''}`}
        >
          {renderCardHeader(
            t('stat_grades_title'),
            t('stat_grades_desc'),
            stats.recentGrades.hasEnoughData
              ? `${Math.round(stats.recentGrades.recentAvg)}%`
              : null
          )}
          {!stats.recentGrades.hasEnoughData ? (
            <p className="stat-empty-note">{t('stats_not_enough_data')}</p>
          ) : (
            <>
              <div className="stat-kpi-row">
                <div className="stat-kpi-box">
                  <span className="stat-kpi-val">{Math.round(stats.recentGrades.recentAvg)}%</span>
                  <span className="stat-kpi-label">{t('stat_grades_recent_label')}</span>
                </div>
                {stats.recentGrades.priorAvg !== null && (
                  <div className="stat-kpi-box">
                    <span className="stat-kpi-val">{Math.round(stats.recentGrades.priorAvg)}%</span>
                    <span className="stat-kpi-label">{t('stat_grades_prior_label')}</span>
                  </div>
                )}
              </div>
              {gradePoints.length >= 2 && (
                <svg className="stat-svg-chart" viewBox={`0 0 ${gradeSvgWidth} ${gradeSvgHeight}`} role="img" aria-label={t('stat_grades_title')}>
                  <line
                    x1="10"
                    x2={gradeSvgWidth - 10}
                    y1={gradeSvgHeight - 10 - (stats.recentGrades.overallAvg / 100) * (gradeSvgHeight - 20)}
                    y2={gradeSvgHeight - 10 - (stats.recentGrades.overallAvg / 100) * (gradeSvgHeight - 20)}
                    stroke="var(--text-muted)"
                    strokeDasharray="3 3"
                    strokeWidth="1"
                    opacity="0.6"
                  />
                  <path d={gradePath} fill="none" stroke="var(--secondary)" strokeWidth="2.5" strokeLinecap="round" />
                  {gradePoints.map((p, idx) => {
                    const x = 10 + (idx / Math.max(1, gradePoints.length - 1)) * (gradeSvgWidth - 20);
                    const y = gradeSvgHeight - 10 - (Math.max(0, Math.min(100, p.percent)) / 100) * (gradeSvgHeight - 20);
                    return <circle key={p.uid} cx={x} cy={y} r="3.2" fill="var(--secondary)" />;
                  })}
                </svg>
              )}
            </>
          )}
        </div>

        {/* 6. Submission Habits */}
        <div
          data-stat-id="submission_habits"
          className={`stat-card glass-panel${activeHighlight === 'submission_habits' ? ' stat-card-highlighted' : ''}`}
        >
          {renderCardHeader(
            t('stat_habits_title'),
            t('stat_habits_desc'),
            stats.submissionHabits.peakWeekday !== null
              ? t(`weekday_full_${stats.submissionHabits.peakWeekday}` as TranslationKey)
              : null
          )}
          {!stats.submissionHabits.hasEnoughData ? (
            <p className="stat-empty-note">{t('stats_not_enough_data')}</p>
          ) : (
            <>
              <svg className="stat-svg-chart" viewBox="0 0 240 72" role="img" aria-label={t('stat_habits_title')}>
                {stats.submissionHabits.weekdayCounts.map((count, dayIdx) => {
                  const barW = 22;
                  const gap = 10;
                  const x = 12 + dayIdx * (barW + gap);
                  const h = Math.max(4, Math.round((count / maxWeekdayCount) * 42));
                  const y = 52 - h;
                  const isPeak = dayIdx === stats.submissionHabits.peakWeekday;
                  return (
                    <g key={dayIdx}>
                      <rect
                        x={x}
                        y={y}
                        width={barW}
                        height={h}
                        rx={4}
                        fill={isPeak ? 'var(--primary)' : 'var(--text-muted)'}
                        opacity={isPeak ? 1 : 0.4}
                      />
                      <text
                        x={x + barW / 2}
                        y="67"
                        textAnchor="middle"
                        fontSize="10"
                        fill="var(--text-secondary)"
                      >
                        {t(`weekday_short_${dayIdx}` as TranslationKey)}
                      </text>
                    </g>
                  );
                })}
              </svg>
              {stats.submissionHabits.typicalLeadTimeHours !== null && (
                <p className="stat-summary-line">
                  {formatLeadTimeCopy(stats.submissionHabits.typicalLeadTimeHours, t)}
                </p>
              )}
              {stats.submissionHabits.leadTimeTrend && (
                <p className="stat-sub-note">
                  {t(`stat_habits_trend_${stats.submissionHabits.leadTimeTrend}` as TranslationKey)}
                </p>
              )}
              {stats.submissionHabits.courseHabits.length > 0 && (
                <div className="stat-course-chips">
                  {stats.submissionHabits.courseHabits.map((ch) => (
                    <span
                      key={ch.courseId}
                      className="stat-course-chip"
                      style={getCourseColor ? { borderColor: getCourseColor(ch.courseId) } : undefined}
                    >
                      {ch.courseName} · {t(`weekday_full_${ch.peakWeekday}` as TranslationKey)}
                    </span>
                  ))}
                </div>
              )}
            </>
          )}
        </div>

        {/* 7. Upcoming Workload Forecast */}
        <div
          data-stat-id="upcoming_workload"
          className={`stat-card glass-panel${activeHighlight === 'upcoming_workload' ? ' stat-card-highlighted' : ''}`}
        >
          {renderCardHeader(
            t('stat_workload_title'),
            t('stat_workload_desc'),
            stats.upcomingWorkload.hasEnoughData
              ? `${stats.upcomingWorkload.dueNext7Days} ${t('stat_unit_items')}`
              : null
          )}
          {!stats.upcomingWorkload.hasEnoughData ? (
            <p className="stat-empty-note">{t('stats_not_enough_data')}</p>
          ) : (
            <>
              <div className="stat-kpi-row">
                <div className="stat-kpi-box">
                  <span className="stat-kpi-val">{stats.upcomingWorkload.dueNext7Days}</span>
                  <span className="stat-kpi-label">{t('stat_workload_next7')}</span>
                </div>
                <div className="stat-kpi-box">
                  <span className="stat-kpi-val">{stats.upcomingWorkload.typicalWeeklyLoad}</span>
                  <span className="stat-kpi-label">{t('stat_workload_typical')}</span>
                </div>
              </div>
              <svg className="stat-svg-chart" viewBox="0 0 240 62" role="img" aria-label={t('stat_workload_title')}>
                {stats.upcomingWorkload.dailyCounts.map((count, dayIdx) => {
                  const barW = 22;
                  const gap = 10;
                  const x = 12 + dayIdx * (barW + gap);
                  const h = count > 0 ? Math.max(8, Math.round((count / maxDailyLoad) * 44)) : 3;
                  const y = 54 - h;
                  return (
                    <rect
                      key={dayIdx}
                      x={x}
                      y={y}
                      width={barW}
                      height={h}
                      rx={4}
                      fill={
                        count > 0 && stats.upcomingWorkload.loadLevel === 'heavy'
                          ? 'var(--warning)'
                          : count > 0
                            ? 'var(--primary)'
                            : 'var(--text-muted)'
                      }
                      opacity={count > 0 ? 0.92 : 0.25}
                    />
                  );
                })}
              </svg>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
