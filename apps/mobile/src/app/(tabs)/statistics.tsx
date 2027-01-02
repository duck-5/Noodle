import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Svg, { Circle, Line, Path, Rect, Text as SvgText } from 'react-native-svg';
import {
  CourseGradeSummary,
  CoursePanoptoStaffEntry,
  StatisticId,
  aggregateUnifiedCourseItems,
  computeDashboardStatistics,
  expandTrackedCourseIds,
  filterPanoptoRecordingsByStartDate,
  isAdministrativeCourse,
  partitionPanoptoRecordingsByTrackedHosts,
  reclassifyPanoptoRecordings,
} from '@tautracker/moodle-client';
import { COURSE_COLOR_PALETTE } from '@/constants/theme';
import { useAppState } from '@/hooks/use-app-state';
import { usePreferences } from '@/hooks/use-preferences';
import { useResponsiveLayout } from '@/hooks/use-responsive-layout';
import { StatsIcon } from '@/components/icons/NoodleIcons';

function formatLeadTimeCopy(
  hours: number | null,
  t: (key: any, params?: Record<string, string | number>) => string
): string {
  if (hours === null) return '';
  if (hours >= 24) {
    return t('insight_habits_days_early', { days: Math.max(1, Math.round(hours / 24)) });
  }
  if (hours >= 2) {
    return t('insight_habits_hours_early', { hours: Math.round(hours) });
  }
  return t('insight_habits_near_deadline');
}

export default function StatisticsScreen() {
  const { width, isLandscapeTablet } = useResponsiveLayout();
  const { theme, isRtl, t } = usePreferences();
  const {
    syncResult,
    enrolledCourses,
    groupedCourses,
    trackedCourseIds,
    coursesColorMap,
    coursesCustomNames,
    safeCourseDisplayNames,
    getCourseDisplayName,
    completedAssignments,
    uncompletedAssignments,
    hiddenAssignments,
    watchedRecordings,
    watchedRecordingsAt,
    hiddenRecordings,
    coursesPanoptoStaff,
    trackedPanoptoHosts,
    settings,
    updateSetting,
    highlightedStatId,
    highlightStatNonce,
    clearHighlightedStat,
  } = useAppState();

  const scrollRef = useRef<ScrollView | null>(null);
  const cardOffsetsRef = useRef<Partial<Record<StatisticId, number>>>({});
  const [activeHighlight, setActiveHighlight] = useState<StatisticId | null>(null);

  const viewMode = settings.statisticsViewMode || 'cards';
  const rowDir = isRtl ? 'row-reverse' : 'row';
  const textAlign = isRtl ? 'right' : 'left';
  const panoptoEnabled = Boolean(settings.panoptoEnabled);

  const getCourseColor = (courseId: number): string =>
    coursesColorMap[courseId] ||
    COURSE_COLOR_PALETTE[Math.abs(courseId) % COURSE_COLOR_PALETTE.length] ||
    theme.primary;

  const excludedCourseIds = useMemo(() => {
    const ids = new Set<number>();
    const umbrella = groupedCourses?.administrativeUmbrella;
    if (umbrella) {
      ids.add(umbrella.id);
      for (const sub of umbrella.subCourses || []) {
        ids.add(sub.courseId);
      }
    }
    for (const c of enrolledCourses) {
      if (isAdministrativeCourse(c)) ids.add(c.id);
    }
    for (const c of syncResult.courses || []) {
      if (isAdministrativeCourse(c)) ids.add(c.id);
    }
    return ids;
  }, [groupedCourses?.administrativeUmbrella, enrolledCourses, syncResult.courses]);

  const courseNamesMap = useMemo(() => {
    const map: Record<number, string> = {};
    for (const cid of trackedCourseIds) {
      map[cid] = getCourseDisplayName(cid);
    }
    for (const [cidStr, name] of Object.entries(coursesCustomNames)) {
      if (name && name.trim()) map[Number(cidStr)] = name.trim();
    }
    for (const [cidStr, name] of Object.entries(safeCourseDisplayNames || {})) {
      const cid = Number(cidStr);
      if (!map[cid] && name) map[cid] = name;
    }
    return map;
  }, [trackedCourseIds, coursesCustomNames, safeCourseDisplayNames, getCourseDisplayName]);

  const { trackedAssignments, visibleRecordings, mergedGradeSummaries } = useMemo(() => {
    const rawAssigns = syncResult.assignments || [];
    const rawRecs = syncResult.recordings || [];
    const trackedIds = trackedCourseIds || [];
    const hasTrackedFilter = trackedIds.length > 0;
    const trackedSet = new Set(trackedIds);
    const expandedSet = new Set(expandTrackedCourseIds(trackedIds, groupedCourses));

    const multiPortalGroups = (groupedCourses?.academicCourses || [])
      .filter(
        (u) =>
          u.subCourses.length > 1 &&
          (!hasTrackedFilter ||
            u.subCourses.some(
              (s) => expandedSet.has(s.courseId) || trackedSet.has(s.courseId)
            ))
      )
      .map((u) => ({
        ...u,
        subCourses: hasTrackedFilter
          ? u.subCourses.filter(
              (s) => expandedSet.has(s.courseId) || trackedSet.has(s.courseId)
            )
          : u.subCourses,
      }))
      .filter((u) => u.subCourses.length > 1);

    const childCourseIds = new Set<number>();
    const aliasMap = new Map<number, number[]>();
    for (const u of multiPortalGroups) {
      const memberIds = u.subCourses.map((s) => s.courseId);
      for (const s of u.subCourses) {
        aliasMap.set(s.courseId, memberIds);
        if (s.courseId !== u.id) {
          childCourseIds.add(s.courseId);
        }
      }
    }

    const isTrackedId = (cid: number) =>
      !hasTrackedFilter || expandedSet.has(cid) || trackedSet.has(cid);

    let assignments = rawAssigns.filter(
      (a) => !childCourseIds.has(a.courseId) && isTrackedId(a.courseId)
    );
    let recordings = rawRecs.filter(
      (r) => !childCourseIds.has(r.courseId) && isTrackedId(r.courseId)
    );

    const gradeSummariesMap: Record<number, CourseGradeSummary> = {
      ...(syncResult.gradeSummaries || {}),
    };
    for (const childId of childCourseIds) {
      delete gradeSummariesMap[childId];
    }

    for (const u of multiPortalGroups) {
      const agg = aggregateUnifiedCourseItems(u, syncResult);
      assignments = assignments.filter((a) => a.courseId !== u.id).concat(agg.assignments);
      recordings = recordings.filter((r) => r.courseId !== u.id).concat(agg.recordings);
      if (agg.gradeSummary) {
        gradeSummariesMap[u.id] = agg.gradeSummary;
      }
    }

    if (!panoptoEnabled) {
      return {
        trackedAssignments: assignments,
        visibleRecordings: [] as typeof rawRecs,
        mergedGradeSummaries: gradeSummariesMap,
      };
    }

    const hiddenRecSet = new Set(hiddenRecordings);
    const dateFiltered = filterPanoptoRecordingsByStartDate(
      recordings,
      settings.panoptoSyncFromDate
    );
    const reclassified =
      dateFiltered.length > 0
        ? reclassifyPanoptoRecordings(
            dateFiltered,
            coursesPanoptoStaff,
            syncResult.courseStaff,
            aliasMap
          )
        : dateFiltered;

    const byCourse = new Map<string, typeof reclassified>();
    for (const r of reclassified) {
      if (hiddenRecSet.has(r.id)) continue;
      const key = `${r.courseId}::${r.sourceCourseId ?? ''}`;
      const list = byCourse.get(key) || [];
      list.push(r);
      byCourse.set(key, list);
    }

    const staffMap = coursesPanoptoStaff as Record<string | number, CoursePanoptoStaffEntry[] | undefined>;
    const hostsMap = (trackedPanoptoHosts || {}) as Record<string | number, string[] | undefined>;
    const out: typeof reclassified = [];
    for (const list of byCourse.values()) {
      const sample = list[0];
      const direct = staffMap[sample.courseId] || staffMap[String(sample.courseId)];
      const src =
        sample.sourceCourseId !== undefined
          ? staffMap[sample.sourceCourseId] || staffMap[String(sample.sourceCourseId)]
          : undefined;
      let staffEntries = Array.isArray(direct) && direct.length > 0 ? direct : src;
      if (!Array.isArray(staffEntries) || staffEntries.length === 0) {
        const hostFallbacks =
          hostsMap[sample.courseId] ||
          hostsMap[String(sample.courseId)] ||
          (sample.sourceCourseId !== undefined
            ? hostsMap[sample.sourceCourseId] || hostsMap[String(sample.sourceCourseId)]
            : undefined) ||
          [];
        staffEntries = hostFallbacks.map((hostName) => ({
          panoptoName: hostName,
          role: 'Lecture' as const,
        }));
      }
      const { visible } = partitionPanoptoRecordingsByTrackedHosts(list, staffEntries, hiddenRecordings);
      out.push(...visible);
    }

    return {
      trackedAssignments: assignments,
      visibleRecordings: out,
      mergedGradeSummaries: gradeSummariesMap,
    };
  }, [
    syncResult,
    groupedCourses,
    trackedCourseIds,
    panoptoEnabled,
    hiddenRecordings,
    settings.panoptoSyncFromDate,
    coursesPanoptoStaff,
    trackedPanoptoHosts,
  ]);

  const stats = useMemo(
    () =>
      computeDashboardStatistics({
        assignments: trackedAssignments,
        recordings: visibleRecordings,
        watchedRecordings,
        watchedRecordingsAt,
        hiddenAssignments,
        completedAssignments,
        uncompletedAssignments,
        hiddenRecordings,
        gradeSummaries: mergedGradeSummaries,
        excludedCourseIds,
        courseNames: courseNamesMap,
        panoptoEnabled,
        windowDays: settings.relativeProgressDays,
      }),
    [
      trackedAssignments,
      visibleRecordings,
      watchedRecordings,
      watchedRecordingsAt,
      hiddenAssignments,
      completedAssignments,
      uncompletedAssignments,
      hiddenRecordings,
      mergedGradeSummaries,
      excludedCourseIds,
      courseNamesMap,
      panoptoEnabled,
      settings.relativeProgressDays,
    ]
  );

  useEffect(() => {
    if (!highlightedStatId) return;
    setActiveHighlight(highlightedStatId);
    const y = cardOffsetsRef.current[highlightedStatId];
    if (typeof y === 'number' && scrollRef.current) {
      scrollRef.current.scrollTo({ y: Math.max(0, y - 16), animated: true });
    }
    const timer = setTimeout(() => {
      setActiveHighlight(null);
      clearHighlightedStat();
    }, 3500);
    return () => clearTimeout(timer);
  }, [highlightedStatId, highlightStatNonce, clearHighlightedStat]);

  const containerMaxWidth = isLandscapeTablet ? 1280 : width >= 600 ? 860 : 680;
  const isGridMode = viewMode === 'cards' && width >= 600;

  const maxMomentum = Math.max(1, ...stats.weeklyMomentum.buckets.map((b) => b.totalCompleted));
  const maxNet = Math.max(1, stats.netCatchUpRate.completedThisWeek, stats.netCatchUpRate.inflowThisWeek);
  const totalWatchHours = Math.round((stats.watchTimeBacklog.totalUnwatchedSeconds / 3600) * 10) / 10;
  const recentWatchHours = Math.round((stats.watchTimeBacklog.recentUnwatchedSeconds / 3600) * 10) / 10;
  const maxWeekdayCount = Math.max(1, ...stats.submissionHabits.weekdayCounts);
  const maxDailyLoad = Math.max(1, ...stats.upcomingWorkload.dailyCounts);

  const gradePoints = stats.recentGrades.points;
  const gradeSvgWidth = 240;
  const gradeSvgHeight = 72;
  const gradePath = gradePoints.length >= 2
    ? gradePoints
        .map((p, idx) => {
          const x = 10 + (idx / Math.max(1, gradePoints.length - 1)) * (gradeSvgWidth - 20);
          const y = gradeSvgHeight - 10 - (Math.max(0, Math.min(100, p.percent)) / 100) * (gradeSvgHeight - 20);
          return `${idx === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`;
        })
        .join(' ')
    : '';

  const cardStyle = (id: StatisticId) => [
    styles.card,
    isGridMode && styles.gridCard,
    {
      backgroundColor: theme.backgroundElement,
      borderColor: activeHighlight === id ? theme.primary : theme.border,
      borderWidth: activeHighlight === id ? 2 : 1,
    },
  ];

  const onCardLayout = (id: StatisticId) => (e: { nativeEvent: { layout: { y: number } } }) => {
    cardOffsetsRef.current[id] = e.nativeEvent.layout.y;
  };

  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={[styles.safeArea, { backgroundColor: theme.background }]}>
      <ScrollView
        ref={scrollRef}
        contentContainerStyle={styles.scrollContent}
      >
        <View style={[styles.container, { maxWidth: containerMaxWidth, alignSelf: 'center' }]}>
          {/* Header + Grid/List Toggle */}
          <View style={[styles.headerRow, { flexDirection: rowDir }]}>
            <View style={[styles.titleCol, { flex: 1 }]}>
              <View style={[styles.titleLine, { flexDirection: rowDir }]}>
                <StatsIcon size={20} color={theme.primary} />
                <Text style={[styles.pageTitle, { color: theme.text, textAlign }]}>
                  {t('statistics')}
                </Text>
              </View>
              <Text style={[styles.pageSubtitle, { color: theme.textSecondary, textAlign }]}>
                {t('statistics_subtitle')}
              </Text>
            </View>

            <View
              style={[
                styles.viewToggleGroup,
                {
                  backgroundColor: theme.backgroundElement,
                  borderColor: theme.border,
                  flexDirection: rowDir,
                },
              ]}
            >
              <TouchableOpacity
                testID="stats-view-cards-btn"
                onPress={() => void updateSetting('statisticsViewMode', 'cards')}
                style={[
                  styles.viewToggleBtn,
                  viewMode === 'cards' && { backgroundColor: `${theme.primary}20` },
                ]}
              >
                <Text
                  style={[
                    styles.viewToggleText,
                    { color: viewMode === 'cards' ? theme.primary : theme.textSecondary },
                  ]}
                >
                  {t('stats_view_cards')}
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                testID="stats-view-list-btn"
                onPress={() => void updateSetting('statisticsViewMode', 'list')}
                style={[
                  styles.viewToggleBtn,
                  viewMode === 'list' && { backgroundColor: `${theme.primary}20` },
                ]}
              >
                <Text
                  style={[
                    styles.viewToggleText,
                    { color: viewMode === 'list' ? theme.primary : theme.textSecondary },
                  ]}
                >
                  {t('stats_view_list')}
                </Text>
              </TouchableOpacity>
            </View>
          </View>

          <View style={[styles.cardsWrap, isGridMode && styles.cardsGrid]}>
            {/* 1. Weekly Momentum */}
            <View
              testID="stat-card-weekly_momentum"
              onLayout={onCardLayout('weekly_momentum')}
              style={cardStyle('weekly_momentum')}
            >
              <View style={[styles.cardHeader, { flexDirection: rowDir }]}>
                <View style={styles.cardHeaderText}>
                  <Text style={[styles.cardTitle, { color: theme.text, textAlign }]}>{t('stat_momentum_title')}</Text>
                  <Text style={[styles.cardDesc, { color: theme.textSecondary, textAlign }]}>{t('stat_momentum_desc')}</Text>
                </View>
                {stats.weeklyMomentum.hasEnoughData && (
                  <View style={[styles.pill, { backgroundColor: `${theme.primary}1C` }]}>
                    <Text style={[styles.pillText, { color: theme.primary }]}>
                      {`${stats.weeklyMomentum.thisWeek} ${t('stat_unit_items')}`}
                    </Text>
                  </View>
                )}
              </View>
              {!stats.weeklyMomentum.hasEnoughData ? (
                <Text style={[styles.emptyNote, { color: theme.textSecondary, textAlign }]}>{t('stats_not_enough_data')}</Text>
              ) : (
                <>
                  <View style={[styles.kpiRow, { flexDirection: rowDir }]}>
                    <View style={styles.kpiBox}>
                      <Text style={[styles.kpiVal, { color: theme.text }]}>{stats.weeklyMomentum.thisWeek}</Text>
                      <Text style={[styles.kpiLabel, { color: theme.textSecondary }]}>{t('stat_momentum_this_week')}</Text>
                    </View>
                    <View style={styles.kpiBox}>
                      <Text style={[styles.kpiVal, { color: theme.text }]}>{stats.weeklyMomentum.lastWeek}</Text>
                      <Text style={[styles.kpiLabel, { color: theme.textSecondary }]}>{t('stat_momentum_last_week')}</Text>
                    </View>
                  </View>
                  <Svg width="100%" height={72} viewBox="0 0 240 68">
                    {stats.weeklyMomentum.buckets.map((b, idx) => {
                      const barW = 18;
                      const gap = 10;
                      const x = 10 + idx * (barW + gap);
                      const h = Math.max(4, Math.round((b.totalCompleted / maxMomentum) * 48));
                      const y = 58 - h;
                      const isCurrent = idx === 7;
                      return (
                        <Rect
                          key={b.weekIndex}
                          x={x}
                          y={y}
                          width={barW}
                          height={h}
                          rx={4}
                          fill={isCurrent ? theme.primary : theme.placeholder}
                          opacity={isCurrent ? 1 : 0.45}
                        />
                      );
                    })}
                  </Svg>
                </>
              )}
            </View>

            {/* 2. Net Weekly Catch-Up */}
            <View
              testID="stat-card-net_catchup_rate"
              onLayout={onCardLayout('net_catchup_rate')}
              style={cardStyle('net_catchup_rate')}
            >
              <View style={[styles.cardHeader, { flexDirection: rowDir }]}>
                <View style={styles.cardHeaderText}>
                  <Text style={[styles.cardTitle, { color: theme.text, textAlign }]}>{t('stat_net_title')}</Text>
                  <Text style={[styles.cardDesc, { color: theme.textSecondary, textAlign }]}>{t('stat_net_desc')}</Text>
                </View>
                {stats.netCatchUpRate.hasEnoughData && (
                  <View style={[styles.pill, { backgroundColor: `${theme.primary}1C` }]}>
                    <Text style={[styles.pillText, { color: theme.primary }]}>
                      {`${stats.netCatchUpRate.netDelta >= 0 ? '+' : ''}${stats.netCatchUpRate.netDelta}`}
                    </Text>
                  </View>
                )}
              </View>
              {!stats.netCatchUpRate.hasEnoughData ? (
                <Text style={[styles.emptyNote, { color: theme.textSecondary, textAlign }]}>{t('stats_not_enough_data')}</Text>
              ) : (
                <View style={styles.barsList}>
                  <View style={[styles.barRow, { flexDirection: rowDir }]}>
                    <Text style={[styles.barLabel, { color: theme.textSecondary, textAlign }]} numberOfLines={1}>
                      {t('stat_net_completed')}
                    </Text>
                    <View style={[styles.barTrack, { backgroundColor: theme.backgroundSelected }]}>
                      <View
                        style={[
                          styles.barFill,
                          {
                            width: `${Math.round((stats.netCatchUpRate.completedThisWeek / maxNet) * 100)}%`,
                            backgroundColor: theme.secondary,
                          },
                        ]}
                      />
                    </View>
                    <Text style={[styles.barVal, { color: theme.text }]}>{stats.netCatchUpRate.completedThisWeek}</Text>
                  </View>
                  <View style={[styles.barRow, { flexDirection: rowDir }]}>
                    <Text style={[styles.barLabel, { color: theme.textSecondary, textAlign }]} numberOfLines={1}>
                      {t('stat_net_inflow')}
                    </Text>
                    <View style={[styles.barTrack, { backgroundColor: theme.backgroundSelected }]}>
                      <View
                        style={[
                          styles.barFill,
                          {
                            width: `${Math.round((stats.netCatchUpRate.inflowThisWeek / maxNet) * 100)}%`,
                            backgroundColor: theme.placeholder,
                          },
                        ]}
                      />
                    </View>
                    <Text style={[styles.barVal, { color: theme.text }]}>{stats.netCatchUpRate.inflowThisWeek}</Text>
                  </View>
                </View>
              )}
            </View>

            {/* 3. Watch-Time Backlog */}
            <View
              testID="stat-card-watch_time_backlog"
              onLayout={onCardLayout('watch_time_backlog')}
              style={cardStyle('watch_time_backlog')}
            >
              <View style={[styles.cardHeader, { flexDirection: rowDir }]}>
                <View style={styles.cardHeaderText}>
                  <Text style={[styles.cardTitle, { color: theme.text, textAlign }]}>{t('stat_watchtime_title')}</Text>
                  <Text style={[styles.cardDesc, { color: theme.textSecondary, textAlign }]}>{t('stat_watchtime_desc')}</Text>
                </View>
                {stats.watchTimeBacklog.hasEnoughData && !stats.watchTimeBacklog.allCaughtUp && (
                  <View style={[styles.pill, { backgroundColor: `${theme.primary}1C` }]}>
                    <Text style={[styles.pillText, { color: theme.primary }]}>
                      {t('stat_watchtime_pace_label', {
                        minutes:
                          stats.watchTimeBacklog.dailyMinutesForRecentWindow ||
                          stats.watchTimeBacklog.dailyMinutesForAll14d,
                      })}
                    </Text>
                  </View>
                )}
              </View>
              {!stats.watchTimeBacklog.hasEnoughData ? (
                <Text style={[styles.emptyNote, { color: theme.textSecondary, textAlign }]}>{t('stats_not_enough_data')}</Text>
              ) : stats.watchTimeBacklog.allCaughtUp ? (
                <Text style={[styles.positiveNote, { color: theme.secondary, textAlign }]}>{t('insight_watchtime_caught_up')}</Text>
              ) : (
                <>
                  <View style={[styles.kpiRow, { flexDirection: rowDir }]}>
                    <View style={styles.kpiBox}>
                      <Text style={[styles.kpiVal, { color: theme.text }]}>{`${totalWatchHours} ${t('stat_unit_hours')}`}</Text>
                      <Text style={[styles.kpiLabel, { color: theme.textSecondary }]}>{t('stat_watchtime_total_hours')}</Text>
                    </View>
                    <View style={styles.kpiBox}>
                      <Text style={[styles.kpiVal, { color: theme.text }]}>{`${recentWatchHours} ${t('stat_unit_hours')}`}</Text>
                      <Text style={[styles.kpiLabel, { color: theme.textSecondary }]}>{t('stat_watchtime_recent_hours')}</Text>
                    </View>
                  </View>
                  {stats.watchTimeBacklog.topCourses.length > 0 && (
                    <View style={styles.barsList}>
                      {stats.watchTimeBacklog.topCourses.map((c) => {
                        const hrs = Math.round((c.unwatchedSeconds / 3600) * 10) / 10;
                        const maxSec = Math.max(1, stats.watchTimeBacklog.topCourses[0].unwatchedSeconds);
                        return (
                          <View key={c.courseId} style={[styles.barRow, { flexDirection: rowDir }]}>
                            <Text style={[styles.barLabel, { color: theme.textSecondary, textAlign }]} numberOfLines={1}>
                              {c.courseName}
                            </Text>
                            <View style={[styles.barTrack, { backgroundColor: theme.backgroundSelected }]}>
                              <View
                                style={[
                                  styles.barFill,
                                  {
                                    width: `${Math.round((c.unwatchedSeconds / maxSec) * 100)}%`,
                                    backgroundColor: getCourseColor(c.courseId),
                                  },
                                ]}
                              />
                            </View>
                            <Text style={[styles.barVal, { color: theme.text }]}>{`${hrs} ${t('stat_unit_hours')}`}</Text>
                          </View>
                        );
                      })}
                    </View>
                  )}
                </>
              )}
            </View>

            {/* 4. Course Bottleneck */}
            <View
              testID="stat-card-course_bottleneck"
              onLayout={onCardLayout('course_bottleneck')}
              style={cardStyle('course_bottleneck')}
            >
              <View style={[styles.cardHeader, { flexDirection: rowDir }]}>
                <View style={styles.cardHeaderText}>
                  <Text style={[styles.cardTitle, { color: theme.text, textAlign }]}>{t('stat_bottleneck_title')}</Text>
                  <Text style={[styles.cardDesc, { color: theme.textSecondary, textAlign }]}>{t('stat_bottleneck_desc')}</Text>
                </View>
              </View>
              {!stats.courseBottleneck.hasEnoughData ? (
                <Text style={[styles.emptyNote, { color: theme.textSecondary, textAlign }]}>{t('stats_not_enough_data')}</Text>
              ) : (
                <View style={styles.barsList}>
                  {stats.courseBottleneck.courses.map((c) => {
                    const count = c.recentUnfinishedCount > 0 ? c.recentUnfinishedCount : c.totalUnfinishedCount;
                    const maxCount = Math.max(
                      1,
                      ...stats.courseBottleneck.courses.map((x) =>
                        x.recentUnfinishedCount > 0 ? x.recentUnfinishedCount : x.totalUnfinishedCount
                      )
                    );
                    return (
                      <View key={c.courseId} style={[styles.barRow, { flexDirection: rowDir }]}>
                        <Text style={[styles.barLabel, { color: theme.textSecondary, textAlign }]} numberOfLines={1}>
                          {c.courseName}
                        </Text>
                        <View style={[styles.barTrack, { backgroundColor: theme.backgroundSelected }]}>
                          <View
                            style={[
                              styles.barFill,
                              {
                                width: `${Math.round((count / maxCount) * 100)}%`,
                                backgroundColor: getCourseColor(c.courseId),
                              },
                            ]}
                          />
                        </View>
                        <Text style={[styles.barVal, { color: theme.text }]}>
                          {t('stat_bottleneck_open', { count })}
                        </Text>
                      </View>
                    );
                  })}
                </View>
              )}
            </View>

            {/* 5. Recent Grade Changes */}
            <View
              testID="stat-card-recent_grades"
              onLayout={onCardLayout('recent_grades')}
              style={cardStyle('recent_grades')}
            >
              <View style={[styles.cardHeader, { flexDirection: rowDir }]}>
                <View style={styles.cardHeaderText}>
                  <Text style={[styles.cardTitle, { color: theme.text, textAlign }]}>{t('stat_grades_title')}</Text>
                  <Text style={[styles.cardDesc, { color: theme.textSecondary, textAlign }]}>{t('stat_grades_desc')}</Text>
                </View>
                {stats.recentGrades.hasEnoughData && (
                  <View style={[styles.pill, { backgroundColor: `${theme.secondary}1C` }]}>
                    <Text style={[styles.pillText, { color: theme.secondary }]}>
                      {`${Math.round(stats.recentGrades.recentAvg)}%`}
                    </Text>
                  </View>
                )}
              </View>
              {!stats.recentGrades.hasEnoughData ? (
                <Text style={[styles.emptyNote, { color: theme.textSecondary, textAlign }]}>{t('stats_not_enough_data')}</Text>
              ) : (
                <>
                  <View style={[styles.kpiRow, { flexDirection: rowDir }]}>
                    <View style={styles.kpiBox}>
                      <Text style={[styles.kpiVal, { color: theme.text }]}>{`${Math.round(stats.recentGrades.recentAvg)}%`}</Text>
                      <Text style={[styles.kpiLabel, { color: theme.textSecondary }]}>{t('stat_grades_recent_label')}</Text>
                    </View>
                    {stats.recentGrades.priorAvg !== null && (
                      <View style={styles.kpiBox}>
                        <Text style={[styles.kpiVal, { color: theme.text }]}>{`${Math.round(stats.recentGrades.priorAvg)}%`}</Text>
                        <Text style={[styles.kpiLabel, { color: theme.textSecondary }]}>{t('stat_grades_prior_label')}</Text>
                      </View>
                    )}
                  </View>
                  {gradePoints.length >= 2 && (
                    <Svg width="100%" height={76} viewBox={`0 0 ${gradeSvgWidth} ${gradeSvgHeight}`}>
                      <Line
                        x1="10"
                        x2={gradeSvgWidth - 10}
                        y1={gradeSvgHeight - 10 - (stats.recentGrades.overallAvg / 100) * (gradeSvgHeight - 20)}
                        y2={gradeSvgHeight - 10 - (stats.recentGrades.overallAvg / 100) * (gradeSvgHeight - 20)}
                        stroke={theme.placeholder}
                        strokeDasharray="3 3"
                        strokeWidth={1}
                      />
                      <Path d={gradePath} fill="none" stroke={theme.secondary} strokeWidth={2.5} strokeLinecap="round" />
                      {gradePoints.map((p, idx) => {
                        const x = 10 + (idx / Math.max(1, gradePoints.length - 1)) * (gradeSvgWidth - 20);
                        const y = gradeSvgHeight - 10 - (Math.max(0, Math.min(100, p.percent)) / 100) * (gradeSvgHeight - 20);
                        return <Circle key={p.uid} cx={x} cy={y} r={3.2} fill={theme.secondary} />;
                      })}
                    </Svg>
                  )}
                </>
              )}
            </View>

            {/* 6. Submission Habits */}
            <View
              testID="stat-card-submission_habits"
              onLayout={onCardLayout('submission_habits')}
              style={cardStyle('submission_habits')}
            >
              <View style={[styles.cardHeader, { flexDirection: rowDir }]}>
                <View style={styles.cardHeaderText}>
                  <Text style={[styles.cardTitle, { color: theme.text, textAlign }]}>{t('stat_habits_title')}</Text>
                  <Text style={[styles.cardDesc, { color: theme.textSecondary, textAlign }]}>{t('stat_habits_desc')}</Text>
                </View>
                {stats.submissionHabits.peakWeekday !== null && (
                  <View style={[styles.pill, { backgroundColor: `${theme.primary}1C` }]}>
                    <Text style={[styles.pillText, { color: theme.primary }]}>
                      {t(`weekday_full_${stats.submissionHabits.peakWeekday}` as any)}
                    </Text>
                  </View>
                )}
              </View>
              {!stats.submissionHabits.hasEnoughData ? (
                <Text style={[styles.emptyNote, { color: theme.textSecondary, textAlign }]}>{t('stats_not_enough_data')}</Text>
              ) : (
                <>
                  <Svg width="100%" height={76} viewBox="0 0 240 72">
                    {stats.submissionHabits.weekdayCounts.map((count, dayIdx) => {
                      const barW = 22;
                      const gap = 10;
                      const x = 12 + dayIdx * (barW + gap);
                      const h = Math.max(4, Math.round((count / maxWeekdayCount) * 42));
                      const y = 52 - h;
                      const isPeak = dayIdx === stats.submissionHabits.peakWeekday;
                      return (
                        <React.Fragment key={dayIdx}>
                          <Rect
                            x={x}
                            y={y}
                            width={barW}
                            height={h}
                            rx={4}
                            fill={isPeak ? theme.primary : theme.placeholder}
                            opacity={isPeak ? 1 : 0.4}
                          />
                          <SvgText
                            x={x + barW / 2}
                            y={67}
                            textAnchor="middle"
                            fontSize={10}
                            fill={theme.textSecondary}
                          >
                            {t(`weekday_short_${dayIdx}` as any)}
                          </SvgText>
                        </React.Fragment>
                      );
                    })}
                  </Svg>
                  {stats.submissionHabits.typicalLeadTimeHours !== null && (
                    <Text style={[styles.summaryLine, { color: theme.text, textAlign }]}>
                      {formatLeadTimeCopy(stats.submissionHabits.typicalLeadTimeHours, t)}
                    </Text>
                  )}
                  {stats.submissionHabits.leadTimeTrend && (
                    <Text style={[styles.subNote, { color: theme.textSecondary, textAlign }]}>
                      {t(`stat_habits_trend_${stats.submissionHabits.leadTimeTrend}` as any)}
                    </Text>
                  )}
                  {stats.submissionHabits.courseHabits.length > 0 && (
                    <View style={[styles.courseChipsRow, { flexDirection: rowDir }]}>
                      {stats.submissionHabits.courseHabits.map((ch) => (
                        <View
                          key={ch.courseId}
                          style={[
                            styles.courseChip,
                            {
                              borderColor: getCourseColor(ch.courseId),
                              backgroundColor: theme.background,
                            },
                          ]}
                        >
                          <Text style={[styles.courseChipText, { color: theme.textSecondary }]} numberOfLines={1}>
                            {`${ch.courseName} · ${t(`weekday_full_${ch.peakWeekday}` as any)}`}
                          </Text>
                        </View>
                      ))}
                    </View>
                  )}
                </>
              )}
            </View>

            {/* 7. Upcoming Workload */}
            <View
              testID="stat-card-upcoming_workload"
              onLayout={onCardLayout('upcoming_workload')}
              style={cardStyle('upcoming_workload')}
            >
              <View style={[styles.cardHeader, { flexDirection: rowDir }]}>
                <View style={styles.cardHeaderText}>
                  <Text style={[styles.cardTitle, { color: theme.text, textAlign }]}>{t('stat_workload_title')}</Text>
                  <Text style={[styles.cardDesc, { color: theme.textSecondary, textAlign }]}>{t('stat_workload_desc')}</Text>
                </View>
                {stats.upcomingWorkload.hasEnoughData && (
                  <View style={[styles.pill, { backgroundColor: `${theme.primary}1C` }]}>
                    <Text style={[styles.pillText, { color: theme.primary }]}>
                      {`${stats.upcomingWorkload.dueNext7Days} ${t('stat_unit_items')}`}
                    </Text>
                  </View>
                )}
              </View>
              {!stats.upcomingWorkload.hasEnoughData ? (
                <Text style={[styles.emptyNote, { color: theme.textSecondary, textAlign }]}>{t('stats_not_enough_data')}</Text>
              ) : (
                <>
                  <View style={[styles.kpiRow, { flexDirection: rowDir }]}>
                    <View style={styles.kpiBox}>
                      <Text style={[styles.kpiVal, { color: theme.text }]}>{stats.upcomingWorkload.dueNext7Days}</Text>
                      <Text style={[styles.kpiLabel, { color: theme.textSecondary }]}>{t('stat_workload_next7')}</Text>
                    </View>
                    <View style={styles.kpiBox}>
                      <Text style={[styles.kpiVal, { color: theme.text }]}>{stats.upcomingWorkload.typicalWeeklyLoad}</Text>
                      <Text style={[styles.kpiLabel, { color: theme.textSecondary }]}>{t('stat_workload_typical')}</Text>
                    </View>
                  </View>
                  <Svg width="100%" height={68} viewBox="0 0 240 62">
                    {stats.upcomingWorkload.dailyCounts.map((count, dayIdx) => {
                      const barW = 22;
                      const gap = 10;
                      const x = 12 + dayIdx * (barW + gap);
                      const h = count > 0 ? Math.max(8, Math.round((count / maxDailyLoad) * 44)) : 3;
                      const y = 54 - h;
                      return (
                        <Rect
                          key={dayIdx}
                          x={x}
                          y={y}
                          width={barW}
                          height={h}
                          rx={4}
                          fill={
                            count > 0 && stats.upcomingWorkload.loadLevel === 'heavy'
                              ? theme.warning
                              : count > 0
                                ? theme.primary
                                : theme.placeholder
                          }
                          opacity={count > 0 ? 0.92 : 0.28}
                        />
                      );
                    })}
                  </Svg>
                </>
              )}
            </View>
          </View>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
  },
  scrollContent: {
    padding: 16,
    paddingBottom: 32,
  },
  container: {
    width: '100%',
    gap: 14,
  },
  headerRow: {
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    flexWrap: 'wrap',
  },
  titleCol: {
    minWidth: 180,
    gap: 2,
  },
  titleLine: {
    alignItems: 'center',
    gap: 8,
  },
  pageTitle: {
    fontSize: 21,
    fontWeight: '800',
  },
  pageSubtitle: {
    fontSize: 13,
  },
  viewToggleGroup: {
    borderRadius: 10,
    borderWidth: 1,
    padding: 3,
    gap: 4,
  },
  viewToggleBtn: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 7,
  },
  viewToggleText: {
    fontSize: 12.5,
    fontWeight: '700',
  },
  cardsWrap: {
    gap: 12,
  },
  cardsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  card: {
    width: '100%',
    borderRadius: 14,
    padding: 14,
    gap: 10,
  },
  gridCard: {
    width: '48.8%',
  },
  cardHeader: {
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: 8,
  },
  cardHeaderText: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  cardTitle: {
    fontSize: 15,
    fontWeight: '700',
  },
  cardDesc: {
    fontSize: 12,
  },
  pill: {
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: 999,
  },
  pillText: {
    fontSize: 11.5,
    fontWeight: '700',
  },
  kpiRow: {
    gap: 20,
  },
  kpiBox: {
    gap: 2,
  },
  kpiVal: {
    fontSize: 20,
    fontWeight: '800',
  },
  kpiLabel: {
    fontSize: 11.5,
  },
  barsList: {
    gap: 8,
  },
  barRow: {
    alignItems: 'center',
    gap: 8,
  },
  barLabel: {
    width: 96,
    fontSize: 12,
  },
  barTrack: {
    flex: 1,
    height: 7,
    borderRadius: 999,
    overflow: 'hidden',
  },
  barFill: {
    height: '100%',
    borderRadius: 999,
  },
  barVal: {
    minWidth: 46,
    fontSize: 12,
    fontWeight: '700',
    textAlign: 'right',
  },
  summaryLine: {
    fontSize: 13,
    fontWeight: '600',
  },
  subNote: {
    fontSize: 12,
  },
  emptyNote: {
    fontSize: 12.5,
  },
  positiveNote: {
    fontSize: 13,
    fontWeight: '600',
  },
  courseChipsRow: {
    flexWrap: 'wrap',
    gap: 6,
  },
  courseChip: {
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 9,
    paddingVertical: 3,
  },
  courseChipText: {
    fontSize: 11.5,
  },
});
