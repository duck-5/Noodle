import { Assignment, CourseGradeSummary, PanoptoRecording } from './types.js';
import {
  isActivityCompleted,
  isActivityHidden,
  isMoodleActivitySubmitted,
  matchesActivityIdentifier,
} from './activityState.js';
import { isAdministrativeCourse } from './courseGrouping.js';
import { clampRelativeProgressDays } from './settingsSync.js';

const MS_PER_DAY = 86_400_000;
const MS_PER_WEEK = 7 * MS_PER_DAY;

export type StatisticId =
  | 'weekly_momentum'
  | 'net_catchup_rate'
  | 'watch_time_backlog'
  | 'course_bottleneck'
  | 'recent_grades'
  | 'submission_habits'
  | 'upcoming_workload';

export type RelativePaceStatus = 'ahead' | 'on_pace' | 'behind' | 'empty';

export interface ProgressCategoryStats {
  done: number;
  total: number;
  percent: number;
  remaining: number;
}

export interface RelativeProgressOptions {
  assignments: Assignment[];
  recordings?: PanoptoRecording[];
  watchedRecordings?: Iterable<string> | null;
  hiddenAssignments?: Array<string | number> | null;
  completedAssignments?: Array<string | number> | null;
  uncompletedAssignments?: Array<string | number> | null;
  hiddenRecordings?: Iterable<string> | null;
  panoptoEnabled?: boolean;
  windowDays?: number;
  now?: Date | number;
}

export interface RelativeProgressResult {
  windowDays: number;
  assignments: ProgressCategoryStats;
  recordings: ProgressCategoryStats;
  total: ProgressCategoryStats;
  semester: {
    assignments: ProgressCategoryStats;
    recordings: ProgressCategoryStats;
    total: ProgressCategoryStats;
  };
  pace: {
    assignments: RelativePaceStatus;
    recordings: RelativePaceStatus;
    total: RelativePaceStatus;
  };
}

export interface WeeklyMomentumBucket {
  weekIndex: number; // 0 = 7 weeks ago, 7 = this week
  completedAssignments: number;
  completedRecordings: number;
  totalCompleted: number;
}

export interface WeeklyMomentumStat {
  hasEnoughData: boolean;
  thisWeek: number;
  lastWeek: number;
  deltaCount: number;
  deltaPercent: number | null;
  buckets: WeeklyMomentumBucket[];
}

export interface NetCatchUpRateStat {
  hasEnoughData: boolean;
  completedThisWeek: number;
  inflowThisWeek: number;
  netDelta: number;
}

export interface WatchTimeCourseBacklog {
  courseId: number;
  courseName: string;
  unwatchedSeconds: number;
  unwatchedCount: number;
}

export interface WatchTimeBacklogStat {
  hasEnoughData: boolean;
  panoptoEnabled: boolean;
  allCaughtUp: boolean;
  totalUnwatchedSeconds: number;
  totalUnwatchedCount: number;
  recentUnwatchedSeconds: number;
  recentUnwatchedCount: number;
  dailyMinutesForRecentWindow: number;
  dailyMinutesForAll14d: number;
  topCourses: WatchTimeCourseBacklog[];
}

export interface CourseBottleneckItem {
  courseId: number;
  courseName: string;
  semesterPercent: number;
  recentPercent: number;
  recentDone: number;
  recentTotal: number;
  recentUnfinishedCount: number;
  totalUnfinishedCount: number;
  dropFromSemester: number;
  shareOfRecentUnfinishedPercent: number;
}

export interface CourseBottleneckStat {
  hasEnoughData: boolean;
  totalRecentUnfinished: number;
  spotlight: CourseBottleneckItem | null;
  courses: CourseBottleneckItem[];
}

export interface RecentGradePoint {
  uid: string;
  name: string;
  courseId: number;
  courseName: string;
  percent: number;
  timestampMs: number;
}

export interface RecentGradesStat {
  hasEnoughData: boolean;
  hasComparison: boolean;
  totalGraded: number;
  recentCount: number;
  recentAvg: number;
  priorAvg: number | null;
  overallAvg: number;
  deltaPoints: number | null;
  points: RecentGradePoint[];
}

export interface CourseSubmissionHabit {
  courseId: number;
  courseName: string;
  submissionCount: number;
  peakWeekday: number; // 0 (Sun) - 6 (Sat)
  typicalLeadTimeHours: number | null;
}

export interface SubmissionHabitsStat {
  hasEnoughData: boolean;
  timestampedCount: number;
  weekdayCounts: number[]; // length 7, index 0 = Sun .. 6 = Sat
  peakWeekday: number | null;
  typicalLeadTimeHours: number | null;
  leadTimeTrend: 'earlier' | 'later' | 'steady' | null;
  courseHabits: CourseSubmissionHabit[];
}

export interface UpcomingWorkloadStat {
  hasEnoughData: boolean;
  dueNext7Days: number;
  typicalWeeklyLoad: number;
  dailyCounts: number[]; // length 7: index 0 = today (next 24h), ..., 6 = day +6
  loadLevel: 'heavy' | 'typical' | 'light';
}

export interface DashboardInsight {
  id: StatisticId;
  tone: 'positive' | 'neutral' | 'attention';
  key: string;
  params: Record<string, string | number>;
}

export interface DashboardStatisticsOptions {
  assignments: Assignment[];
  recordings?: PanoptoRecording[];
  watchedRecordings?: Iterable<string> | null;
  watchedRecordingsAt?: Record<string, number> | null;
  hiddenAssignments?: Array<string | number> | null;
  completedAssignments?: Array<string | number> | null;
  uncompletedAssignments?: Array<string | number> | null;
  hiddenRecordings?: Iterable<string> | null;
  gradeSummaries?: Record<number, CourseGradeSummary> | null;
  excludedCourseIds?: Set<number> | null;
  courseNames?: Record<number, string> | null;
  panoptoEnabled?: boolean;
  windowDays?: number;
  now?: Date | number;
}

export interface DashboardStatisticsResult {
  windowDays: number;
  weeklyMomentum: WeeklyMomentumStat;
  netCatchUpRate: NetCatchUpRateStat;
  watchTimeBacklog: WatchTimeBacklogStat;
  courseBottleneck: CourseBottleneckStat;
  recentGrades: RecentGradesStat;
  submissionHabits: SubmissionHabitsStat;
  upcomingWorkload: UpcomingWorkloadStat;
  insights: DashboardInsight[];
}

function toNowMs(now?: Date | number): number {
  if (typeof now === 'number' && Number.isFinite(now)) return now;
  if (now instanceof Date && Number.isFinite(now.getTime())) return now.getTime();
  return Date.now();
}

function parseIsoMs(iso: string | null | undefined): number | null {
  if (!iso || typeof iso !== 'string') return null;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : null;
}

/**
 * Parses a Panopto `publishedDate` (`YYYY-MM-DD`) into local midnight epoch ms,
 * avoiding UTC day-shift bugs.
 */
function parsePublishedDateMs(publishedDate: string | null | undefined): number | null {
  if (!publishedDate || typeof publishedDate !== 'string') return null;
  const match = publishedDate.trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]) - 1;
  const day = Number(match[3]);
  const d = new Date(year, month, day, 12, 0, 0, 0);
  const ms = d.getTime();
  return Number.isFinite(ms) ? ms : null;
}

function startOfLocalDayMs(ms: number): number {
  const d = new Date(ms);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, 0, 0, 0).getTime();
}

function buildCategoryStats(done: number, total: number): ProgressCategoryStats {
  const safeTotal = Math.max(0, total);
  const safeDone = Math.max(0, Math.min(safeTotal, done));
  return {
    done: safeDone,
    total: safeTotal,
    percent: safeTotal > 0 ? Math.round((safeDone / safeTotal) * 100) : 0,
    remaining: Math.max(0, safeTotal - safeDone),
  };
}

export function getRelativePaceStatus(
  relativePercent: number,
  semesterPercent: number,
  relativeTotal: number
): RelativePaceStatus {
  if (relativeTotal <= 0) return 'empty';
  if (relativePercent < semesterPercent - 10) return 'behind';
  if (relativePercent > semesterPercent + 5) return 'ahead';
  return 'on_pace';
}

function computeMiddleValue(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid];
  return (sorted[mid - 1] + sorted[mid]) / 2;
}

function isRecordingInPastWindow(rec: PanoptoRecording, windowDays: number, nowMs: number): boolean {
  const pubMs = parsePublishedDateMs(rec.publishedDate);
  if (pubMs === null) return false;
  const todayStart = startOfLocalDayMs(nowMs);
  const windowStart = todayStart - Math.max(0, windowDays - 1) * MS_PER_DAY;
  const tomorrowEnd = todayStart + 2 * MS_PER_DAY; // +1 day tolerance for timezone skew
  return pubMs >= windowStart && pubMs <= tomorrowEnd;
}

function isAssignmentInSymmetricWindow(assign: Assignment, windowDays: number, nowMs: number): boolean {
  const dlMs = parseIsoMs(assign.deadline);
  if (dlMs === null) return false;
  const span = windowDays * MS_PER_DAY;
  return dlMs >= nowMs - span && dlMs <= nowMs + span;
}

/**
 * Calculates semester vs. relative-window progress across Assignments, Recordings, and Total.
 * - Assignments: symmetric deadline window `[now - N days, now + N days]` (`N` in `[1, 15]`, default `7`).
 * - Recordings: `publishedDate` within the last `N` days.
 */
export function calculateRelativeProgress(options: RelativeProgressOptions): RelativeProgressResult {
  const nowMs = toNowMs(options.now);
  const windowDays = clampRelativeProgressDays(options.windowDays);
  const panoptoEnabled = options.panoptoEnabled !== false;

  const watchedSet = new Set(options.watchedRecordings || []);
  const hiddenRecSet = new Set(options.hiddenRecordings || []);

  const visibleAssignments = (options.assignments || []).filter(
    (a) => !isActivityHidden(a, options.hiddenAssignments)
  );
  const isDoneAssign = (a: Assignment) => {
    if ((options.uncompletedAssignments || []).some((id) => matchesActivityIdentifier(id, a))) {
      return false;
    }
    if ((options.completedAssignments || []).some((id) => matchesActivityIdentifier(id, a))) {
      return true;
    }
    return a.isCompleted !== undefined
      ? Boolean(a.isCompleted)
      : isActivityCompleted(a, options.completedAssignments, options.uncompletedAssignments);
  };

  const semAssignDone = visibleAssignments.filter(isDoneAssign).length;
  const relAssigns = visibleAssignments.filter((a) => isAssignmentInSymmetricWindow(a, windowDays, nowMs));
  const relAssignDone = relAssigns.filter(isDoneAssign).length;

  const visibleRecordings = panoptoEnabled
    ? (options.recordings || []).filter((r) => Boolean(r?.id) && !hiddenRecSet.has(r.id))
    : [];

  const semRecDone = visibleRecordings.filter((r) => watchedSet.has(r.id)).length;
  const relRecs = visibleRecordings.filter((r) => isRecordingInPastWindow(r, windowDays, nowMs));
  const relRecDone = relRecs.filter((r) => watchedSet.has(r.id)).length;

  const semAssignmentsStats = buildCategoryStats(semAssignDone, visibleAssignments.length);
  const semRecordingsStats = buildCategoryStats(semRecDone, visibleRecordings.length);
  const semTotalStats = buildCategoryStats(
    semAssignDone + semRecDone,
    visibleAssignments.length + visibleRecordings.length
  );

  const relAssignmentsStats = buildCategoryStats(relAssignDone, relAssigns.length);
  const relRecordingsStats = buildCategoryStats(relRecDone, relRecs.length);
  const relTotalStats = buildCategoryStats(relAssignDone + relRecDone, relAssigns.length + relRecs.length);

  return {
    windowDays,
    assignments: relAssignmentsStats,
    recordings: relRecordingsStats,
    total: relTotalStats,
    semester: {
      assignments: semAssignmentsStats,
      recordings: semRecordingsStats,
      total: semTotalStats,
    },
    pace: {
      assignments: getRelativePaceStatus(
        relAssignmentsStats.percent,
        semAssignmentsStats.percent,
        relAssignmentsStats.total
      ),
      recordings: getRelativePaceStatus(
        relRecordingsStats.percent,
        semRecordingsStats.percent,
        relRecordingsStats.total
      ),
      total: getRelativePaceStatus(relTotalStats.percent, semTotalStats.percent, relTotalStats.total),
    },
  };
}

/**
 * Computes all 7 v1 statistics and KISS natural-language insights from cached Moodle & Panopto data.
 * Explicitly excludes early-vs-late grade correlation.
 */
export function computeDashboardStatistics(options: DashboardStatisticsOptions): DashboardStatisticsResult {
  const nowMs = toNowMs(options.now);
  const windowDays = clampRelativeProgressDays(options.windowDays);
  const panoptoEnabled = options.panoptoEnabled !== false;
  const watchedSet = new Set(options.watchedRecordings || []);
  const watchedAtMap = options.watchedRecordingsAt || {};
  const hiddenRecSet = new Set(options.hiddenRecordings || []);
  const courseNames = options.courseNames || {};

  const resolveCourseName = (courseId: number, fallback?: string): string => {
    const custom = courseNames[courseId];
    if (custom && custom.trim()) return custom.trim();
    return fallback || `Course ${courseId}`;
  };

  const visibleAssignments = (options.assignments || []).filter(
    (a) => !isActivityHidden(a, options.hiddenAssignments)
  );
  const isDoneAssign = (a: Assignment) => {
    if ((options.uncompletedAssignments || []).some((id) => matchesActivityIdentifier(id, a))) {
      return false;
    }
    if ((options.completedAssignments || []).some((id) => matchesActivityIdentifier(id, a))) {
      return true;
    }
    return a.isCompleted !== undefined
      ? Boolean(a.isCompleted)
      : isActivityCompleted(a, options.completedAssignments, options.uncompletedAssignments);
  };

  const visibleRecordings = panoptoEnabled
    ? (options.recordings || []).filter((r) => Boolean(r?.id) && !hiddenRecSet.has(r.id))
    : [];
  const visibleRecordingIds = new Set(visibleRecordings.map((r) => r.id));

  // ── 1. Weekly Momentum (8 rolling 7-day buckets) ──────────────────────────
  const buckets: WeeklyMomentumBucket[] = Array.from({ length: 8 }, (_, weekIndex) => ({
    weekIndex,
    completedAssignments: 0,
    completedRecordings: 0,
    totalCompleted: 0,
  }));

  const eightWeeksStartMs = nowMs - 8 * MS_PER_WEEK;
  const assignSubmissionTimes: Array<{ assign: Assignment; submittedMs: number }> = [];

  for (const a of visibleAssignments) {
    if (!isDoneAssign(a)) continue;
    const subMs = parseIsoMs(a.submittedAt);
    if (subMs === null) continue;
    assignSubmissionTimes.push({ assign: a, submittedMs: subMs });
    if (subMs >= eightWeeksStartMs && subMs <= nowMs + MS_PER_DAY) {
      const clampedMs = Math.min(subMs, nowMs);
      const weeksAgo = Math.min(7, Math.max(0, Math.floor((nowMs - clampedMs) / MS_PER_WEEK)));
      const bucketIdx = 7 - weeksAgo;
      buckets[bucketIdx].completedAssignments += 1;
      buckets[bucketIdx].totalCompleted += 1;
    }
  }

  for (const [recId, tsSec] of Object.entries(watchedAtMap)) {
    if (!watchedSet.has(recId) || !visibleRecordingIds.has(recId)) continue;
    const tsMs = Number(tsSec) * 1000;
    if (!Number.isFinite(tsMs) || tsMs <= 0) continue;
    if (tsMs >= eightWeeksStartMs && tsMs <= nowMs + MS_PER_DAY) {
      const clampedMs = Math.min(tsMs, nowMs);
      const weeksAgo = Math.min(7, Math.max(0, Math.floor((nowMs - clampedMs) / MS_PER_WEEK)));
      const bucketIdx = 7 - weeksAgo;
      buckets[bucketIdx].completedRecordings += 1;
      buckets[bucketIdx].totalCompleted += 1;
    }
  }

  const thisWeek = buckets[7].totalCompleted;
  const lastWeek = buckets[6].totalCompleted;
  const total8Weeks = buckets.reduce((sum, b) => sum + b.totalCompleted, 0);
  const deltaCount = thisWeek - lastWeek;
  const deltaPercent = lastWeek > 0 ? Math.round((deltaCount / lastWeek) * 100) : null;

  const weeklyMomentum: WeeklyMomentumStat = {
    hasEnoughData: thisWeek + lastWeek >= 2 || total8Weeks >= 3,
    thisWeek,
    lastWeek,
    deltaCount,
    deltaPercent,
    buckets,
  };

  // ── 2. Net Weekly Catch-Up Rate ─────────────────────────────────────────
  const oneWeekAgoMs = nowMs - MS_PER_WEEK;
  let inflowAssignmentsThisWeek = 0;
  for (const a of visibleAssignments) {
    const dlMs = parseIsoMs(a.deadline);
    if (dlMs !== null && dlMs >= oneWeekAgoMs && dlMs <= nowMs) {
      inflowAssignmentsThisWeek += 1;
    }
  }
  const inflowRecordingsThisWeek = visibleRecordings.filter((r) =>
    isRecordingInPastWindow(r, 7, nowMs)
  ).length;
  const inflowThisWeek = inflowAssignmentsThisWeek + inflowRecordingsThisWeek;

  const netCatchUpRate: NetCatchUpRateStat = {
    hasEnoughData: thisWeek + inflowThisWeek >= 2,
    completedThisWeek: thisWeek,
    inflowThisWeek,
    netDelta: thisWeek - inflowThisWeek,
  };

  // ── 3. Watch-Time Backlog & Catch-Up Pace ───────────────────────────────
  const unwatchedRecordings = visibleRecordings.filter((r) => !watchedSet.has(r.id));
  let totalUnwatchedSeconds = 0;
  let recentUnwatchedSeconds = 0;
  let recentUnwatchedCount = 0;
  const unwatchedByCourse = new Map<number, WatchTimeCourseBacklog>();

  for (const rec of unwatchedRecordings) {
    const dur = typeof rec.durationSeconds === 'number' && rec.durationSeconds > 0 ? rec.durationSeconds : 0;
    totalUnwatchedSeconds += dur;
    if (isRecordingInPastWindow(rec, windowDays, nowMs)) {
      recentUnwatchedSeconds += dur;
      recentUnwatchedCount += 1;
    }
    const existing = unwatchedByCourse.get(rec.courseId) || {
      courseId: rec.courseId,
      courseName: resolveCourseName(rec.courseId, rec.courseName),
      unwatchedSeconds: 0,
      unwatchedCount: 0,
    };
    existing.unwatchedSeconds += dur;
    existing.unwatchedCount += 1;
    unwatchedByCourse.set(rec.courseId, existing);
  }

  const topWatchCourses = Array.from(unwatchedByCourse.values())
    .filter((c) => c.unwatchedSeconds > 0)
    .sort((a, b) => b.unwatchedSeconds - a.unwatchedSeconds)
    .slice(0, 3);

  const allCaughtUp = panoptoEnabled && visibleRecordings.length >= 2 && unwatchedRecordings.length === 0;

  const watchTimeBacklog: WatchTimeBacklogStat = {
    hasEnoughData: panoptoEnabled && (totalUnwatchedSeconds > 0 || allCaughtUp),
    panoptoEnabled,
    allCaughtUp,
    totalUnwatchedSeconds,
    totalUnwatchedCount: unwatchedRecordings.length,
    recentUnwatchedSeconds,
    recentUnwatchedCount,
    dailyMinutesForRecentWindow:
      recentUnwatchedSeconds > 0 ? Math.ceil(recentUnwatchedSeconds / 60 / Math.max(1, windowDays)) : 0,
    dailyMinutesForAll14d:
      totalUnwatchedSeconds > 0 ? Math.ceil(totalUnwatchedSeconds / 60 / 14) : 0,
    topCourses: topWatchCourses,
  };

  // ── 4. Course Lag / Bottleneck Spotlight ────────────────────────────────
  const courseBuckets = new Map<
    number,
    {
      courseId: number;
      courseName: string;
      semTotal: number;
      semDone: number;
      recTotal: number;
      recDone: number;
    }
  >();

  const ensureCourseBucket = (courseId: number, fallbackName?: string) => {
    let entry = courseBuckets.get(courseId);
    if (!entry) {
      entry = {
        courseId,
        courseName: resolveCourseName(courseId, fallbackName),
        semTotal: 0,
        semDone: 0,
        recTotal: 0,
        recDone: 0,
      };
      courseBuckets.set(courseId, entry);
    }
    return entry;
  };

  for (const a of visibleAssignments) {
    const b = ensureCourseBucket(a.courseId, a.courseName);
    const done = isDoneAssign(a);
    b.semTotal += 1;
    if (done) b.semDone += 1;
    if (isAssignmentInSymmetricWindow(a, windowDays, nowMs)) {
      b.recTotal += 1;
      if (done) b.recDone += 1;
    }
  }

  for (const r of visibleRecordings) {
    const b = ensureCourseBucket(r.courseId, r.courseName);
    const done = watchedSet.has(r.id);
    b.semTotal += 1;
    if (done) b.semDone += 1;
    if (isRecordingInPastWindow(r, windowDays, nowMs)) {
      b.recTotal += 1;
      if (done) b.recDone += 1;
    }
  }

  let totalRecentUnfinished = 0;
  let totalAllUnfinished = 0;
  for (const b of courseBuckets.values()) {
    totalRecentUnfinished += Math.max(0, b.recTotal - b.recDone);
    totalAllUnfinished += Math.max(0, b.semTotal - b.semDone);
  }

  const bottleneckItems: CourseBottleneckItem[] = Array.from(courseBuckets.values())
    .map((b) => {
      const semPct = b.semTotal > 0 ? Math.round((b.semDone / b.semTotal) * 100) : 0;
      const recPct = b.recTotal > 0 ? Math.round((b.recDone / b.recTotal) * 100) : 0;
      const recentUnfinishedCount = Math.max(0, b.recTotal - b.recDone);
      const totalUnfinishedCount = Math.max(0, b.semTotal - b.semDone);
      const dropFromSemester = b.recTotal > 0 ? semPct - recPct : 0;
      const shareOfRecentUnfinishedPercent =
        totalRecentUnfinished > 0
          ? Math.round((recentUnfinishedCount / totalRecentUnfinished) * 100)
          : 0;
      return {
        courseId: b.courseId,
        courseName: b.courseName,
        semesterPercent: semPct,
        recentPercent: recPct,
        recentDone: b.recDone,
        recentTotal: b.recTotal,
        recentUnfinishedCount,
        totalUnfinishedCount,
        dropFromSemester,
        shareOfRecentUnfinishedPercent,
      };
    })
    .filter((c) => c.recentUnfinishedCount > 0 || c.totalUnfinishedCount > 0)
    .sort((a, b) => {
      if (b.recentUnfinishedCount !== a.recentUnfinishedCount) {
        return b.recentUnfinishedCount - a.recentUnfinishedCount;
      }
      if (b.dropFromSemester !== a.dropFromSemester) {
        return b.dropFromSemester - a.dropFromSemester;
      }
      return b.totalUnfinishedCount - a.totalUnfinishedCount;
    });

  const bottleneckHasEnough = totalRecentUnfinished >= 2 || totalAllUnfinished >= 2;
  const courseBottleneck: CourseBottleneckStat = {
    hasEnoughData: bottleneckHasEnough && bottleneckItems.length > 0,
    totalRecentUnfinished,
    spotlight: bottleneckHasEnough && bottleneckItems.length > 0 ? bottleneckItems[0] : null,
    courses: bottleneckItems.slice(0, 4),
  };

  // ── 5. Recent Grade Changes ─────────────────────────────────────────────
  const gradeItemDateByCourseCmid = new Map<string, number>();
  const gradeItemDateByCmid = new Map<number, number>();
  if (options.gradeSummaries) {
    for (const summary of Object.values(options.gradeSummaries)) {
      if (!summary || !Array.isArray(summary.items)) continue;
      for (const item of summary.items) {
        if (item.cmid !== null && typeof item.gradedAt === 'number' && item.gradedAt > 0) {
          const cmidNum = Number(item.cmid);
          gradeItemDateByCourseCmid.set(`${summary.courseId}:${cmidNum}`, item.gradedAt);
          gradeItemDateByCmid.set(cmidNum, item.gradedAt);
        }
      }
    }
  }

  const gradedPoints: RecentGradePoint[] = [];
  for (const a of visibleAssignments) {
    if (
      options.excludedCourseIds?.has(a.courseId) ||
      (a.sourceCourseId !== undefined && options.excludedCourseIds?.has(a.sourceCourseId)) ||
      isAdministrativeCourse({ courseId: String(a.courseId), fullname: a.courseName, shortname: a.courseName })
    ) {
      continue;
    }
    if (a.isBonus) continue;

    const isMoodleSubmitted =
      (a as any).isMoodleSubmitted !== undefined
        ? Boolean((a as any).isMoodleSubmitted)
        : isMoodleActivitySubmitted(a);
    const completed = isDoneAssign(a);
    if (completed && !isMoodleSubmitted) continue;
    if (a.grade === null || a.grade === undefined) continue;

    const gradeMax = a.gradeMax && a.gradeMax > 0 ? a.gradeMax : 100;
    const percent = Math.round(((a.grade / gradeMax) * 100) * 10) / 10;

    const gradedAtSec =
      typeof a.gradedAt === 'number' && a.gradedAt > 0
        ? a.gradedAt
        : gradeItemDateByCourseCmid.get(`${a.sourceCourseId ?? a.courseId}:${Number(a.cmid)}`) ??
          gradeItemDateByCourseCmid.get(`${a.courseId}:${Number(a.cmid)}`) ??
          gradeItemDateByCmid.get(Number(a.cmid)) ??
          null;
    const timestampMs =
      (gradedAtSec ? gradedAtSec * 1000 : null) ??
      parseIsoMs(a.submittedAt) ??
      parseIsoMs(a.deadline) ??
      0;

    gradedPoints.push({
      uid: a.uid || `${a.activityType || 'assign'}:${a.id}`,
      name: a.name,
      courseId: a.courseId,
      courseName: resolveCourseName(a.courseId, a.courseName),
      percent,
      timestampMs,
    });
  }

  gradedPoints.sort((a, b) => a.timestampMs - b.timestampMs);

  const totalGraded = gradedPoints.length;
  const overallAvg =
    totalGraded > 0
      ? Math.round((gradedPoints.reduce((s, p) => s + p.percent, 0) / totalGraded) * 10) / 10
      : 0;

  let recentCount = 0;
  let recentAvg = overallAvg;
  let priorAvg: number | null = null;
  let deltaPoints: number | null = null;
  const hasGradeComparison = totalGraded >= 4;

  if (hasGradeComparison) {
    recentCount = totalGraded >= 6 ? 5 : Math.floor(totalGraded / 2);
    const priorSlice = gradedPoints.slice(0, totalGraded - recentCount);
    const recentSlice = gradedPoints.slice(totalGraded - recentCount);
    recentAvg =
      Math.round((recentSlice.reduce((s, p) => s + p.percent, 0) / recentSlice.length) * 10) / 10;
    priorAvg =
      Math.round((priorSlice.reduce((s, p) => s + p.percent, 0) / priorSlice.length) * 10) / 10;
    deltaPoints = Math.round((recentAvg - priorAvg) * 10) / 10;
  }

  const recentGrades: RecentGradesStat = {
    hasEnoughData: totalGraded >= 3,
    hasComparison: hasGradeComparison,
    totalGraded,
    recentCount,
    recentAvg,
    priorAvg,
    overallAvg,
    deltaPoints,
    points: gradedPoints.slice(-10),
  };

  // ── 6. Submission Habits & Typical Lead-Time ────────────────────────────
  const weekdayCounts = [0, 0, 0, 0, 0, 0, 0];
  const leadTimeSamples: Array<{ hours: number; submittedMs: number }> = [];
  const courseSubMap = new Map<
    number,
    { courseName: string; weekdays: number[]; leadHours: number[]; count: number }
  >();

  for (const { assign, submittedMs } of assignSubmissionTimes) {
    const weekday = new Date(submittedMs).getDay();
    weekdayCounts[weekday] += 1;

    const dlMs = parseIsoMs(assign.deadline);
    const leadHours = dlMs !== null ? (dlMs - submittedMs) / 3_600_000 : null;
    if (leadHours !== null && Number.isFinite(leadHours)) {
      leadTimeSamples.push({ hours: leadHours, submittedMs });
    }

    const existing = courseSubMap.get(assign.courseId) || {
      courseName: resolveCourseName(assign.courseId, assign.courseName),
      weekdays: [0, 0, 0, 0, 0, 0, 0],
      leadHours: [],
      count: 0,
    };
    existing.weekdays[weekday] += 1;
    existing.count += 1;
    if (leadHours !== null && Number.isFinite(leadHours)) {
      existing.leadHours.push(leadHours);
    }
    courseSubMap.set(assign.courseId, existing);
  }

  const findPeakWeekday = (counts: number[]): number | null => {
    let bestDay: number | null = null;
    let bestCount = 0;
    for (let i = 0; i < counts.length; i++) {
      if (counts[i] > bestCount) {
        bestCount = counts[i];
        bestDay = i;
      }
    }
    return bestDay;
  };

  const typicalLeadTimeHoursRaw = computeMiddleValue(leadTimeSamples.map((s) => s.hours));
  const typicalLeadTimeHours =
    typicalLeadTimeHoursRaw !== null ? Math.round(typicalLeadTimeHoursRaw * 10) / 10 : null;

  let leadTimeTrend: 'earlier' | 'later' | 'steady' | null = null;
  if (leadTimeSamples.length >= 6) {
    const sortedBySub = [...leadTimeSamples].sort((a, b) => a.submittedMs - b.submittedMs);
    const splitIdx = Math.floor(sortedBySub.length / 2);
    const earlierMid = computeMiddleValue(sortedBySub.slice(0, splitIdx).map((s) => s.hours));
    const recentMid = computeMiddleValue(sortedBySub.slice(splitIdx).map((s) => s.hours));
    if (earlierMid !== null && recentMid !== null) {
      const diff = recentMid - earlierMid;
      if (diff >= 6) leadTimeTrend = 'earlier';
      else if (diff <= -6) leadTimeTrend = 'later';
      else leadTimeTrend = 'steady';
    }
  }

  const courseHabits: CourseSubmissionHabit[] = Array.from(courseSubMap.entries())
    .filter(([, data]) => data.count >= 3)
    .map(([courseId, data]) => {
      const mid = computeMiddleValue(data.leadHours);
      return {
        courseId,
        courseName: data.courseName,
        submissionCount: data.count,
        peakWeekday: findPeakWeekday(data.weekdays) ?? 0,
        typicalLeadTimeHours: mid !== null ? Math.round(mid * 10) / 10 : null,
      };
    })
    .sort((a, b) => b.submissionCount - a.submissionCount)
    .slice(0, 4);

  const submissionHabits: SubmissionHabitsStat = {
    hasEnoughData: assignSubmissionTimes.length >= 3,
    timestampedCount: assignSubmissionTimes.length,
    weekdayCounts,
    peakWeekday: findPeakWeekday(weekdayCounts),
    typicalLeadTimeHours,
    leadTimeTrend,
    courseHabits,
  };

  // ── 7. Upcoming Workload Forecast ───────────────────────────────────────
  const next7DaysEndMs = nowMs + MS_PER_WEEK;
  const dailyCounts = [0, 0, 0, 0, 0, 0, 0];
  let dueNext7Days = 0;
  const allDeadlinesMs: number[] = [];

  for (const a of visibleAssignments) {
    const dlMs = parseIsoMs(a.deadline);
    if (dlMs === null) continue;
    allDeadlinesMs.push(dlMs);
    if (!isDoneAssign(a) && dlMs > nowMs && dlMs <= next7DaysEndMs) {
      dueNext7Days += 1;
      const dayBucket = Math.min(6, Math.max(0, Math.floor((dlMs - nowMs) / MS_PER_DAY)));
      dailyCounts[dayBucket] += 1;
    }
  }

  let typicalWeeklyLoad = 0;
  if (allDeadlinesMs.length > 0) {
    const minDl = Math.min(...allDeadlinesMs);
    const maxDl = Math.max(...allDeadlinesMs);
    const activeWeeks = Math.max(2, Math.round((maxDl - minDl) / MS_PER_WEEK) || 2);
    typicalWeeklyLoad = Math.round((allDeadlinesMs.length / activeWeeks) * 10) / 10;
  }

  const loadLevel: 'heavy' | 'typical' | 'light' =
    typicalWeeklyLoad > 0 && dueNext7Days >= Math.max(3, Math.ceil(typicalWeeklyLoad * 1.35))
      ? 'heavy'
      : typicalWeeklyLoad > 0 && dueNext7Days <= Math.floor(typicalWeeklyLoad * 0.6)
        ? 'light'
        : 'typical';

  const upcomingWorkload: UpcomingWorkloadStat = {
    hasEnoughData: allDeadlinesMs.length >= 3,
    dueNext7Days,
    typicalWeeklyLoad,
    dailyCounts,
    loadLevel,
  };

  // ── Build Ordered KISS Insights ─────────────────────────────────────────
  const insights: DashboardInsight[] = [];

  if (upcomingWorkload.hasEnoughData && upcomingWorkload.loadLevel === 'heavy') {
    insights.push({
      id: 'upcoming_workload',
      tone: 'attention',
      key: 'insight_upcoming_heavy',
      params: {
        count: upcomingWorkload.dueNext7Days,
        typical: upcomingWorkload.typicalWeeklyLoad,
      },
    });
  }

  if (weeklyMomentum.hasEnoughData) {
    if (weeklyMomentum.thisWeek > weeklyMomentum.lastWeek) {
      insights.push({
        id: 'weekly_momentum',
        tone: 'positive',
        key: 'insight_momentum_up',
        params: {
          thisWeek: weeklyMomentum.thisWeek,
          lastWeek: weeklyMomentum.lastWeek,
        },
      });
    } else if (weeklyMomentum.thisWeek < weeklyMomentum.lastWeek) {
      insights.push({
        id: 'weekly_momentum',
        tone: 'neutral',
        key: 'insight_momentum_down',
        params: {
          thisWeek: weeklyMomentum.thisWeek,
          lastWeek: weeklyMomentum.lastWeek,
        },
      });
    } else {
      insights.push({
        id: 'weekly_momentum',
        tone: 'neutral',
        key: 'insight_momentum_steady',
        params: { count: weeklyMomentum.thisWeek },
      });
    }
  }

  if (courseBottleneck.hasEnoughData && courseBottleneck.spotlight) {
    const spot = courseBottleneck.spotlight;
    insights.push({
      id: 'course_bottleneck',
      tone: 'attention',
      key:
        spot.recentUnfinishedCount > 0 && spot.shareOfRecentUnfinishedPercent >= 25
          ? 'insight_bottleneck_recent'
          : 'insight_bottleneck_total',
      params: {
        course: spot.courseName,
        share: spot.shareOfRecentUnfinishedPercent,
        count: spot.recentUnfinishedCount > 0 ? spot.recentUnfinishedCount : spot.totalUnfinishedCount,
      },
    });
  }

  if (watchTimeBacklog.hasEnoughData) {
    if (watchTimeBacklog.allCaughtUp) {
      insights.push({
        id: 'watch_time_backlog',
        tone: 'positive',
        key: 'insight_watchtime_caught_up',
        params: {},
      });
    } else {
      const totalHours = Math.round((watchTimeBacklog.totalUnwatchedSeconds / 3600) * 10) / 10;
      const recentHours = Math.round((watchTimeBacklog.recentUnwatchedSeconds / 3600) * 10) / 10;
      insights.push({
        id: 'watch_time_backlog',
        tone: watchTimeBacklog.recentUnwatchedSeconds > 0 ? 'attention' : 'neutral',
        key:
          watchTimeBacklog.dailyMinutesForRecentWindow > 0
            ? 'insight_watchtime_recent_pace'
            : 'insight_watchtime_total',
        params: {
          hours: totalHours,
          recentHours,
          minutesPerDay: watchTimeBacklog.dailyMinutesForRecentWindow,
          days: windowDays,
        },
      });
    }
  }

  if (netCatchUpRate.hasEnoughData) {
    insights.push({
      id: 'net_catchup_rate',
      tone:
        netCatchUpRate.netDelta > 0
          ? 'positive'
          : netCatchUpRate.netDelta < 0
            ? 'attention'
            : 'neutral',
      key:
        netCatchUpRate.netDelta > 0
          ? 'insight_net_ahead'
          : netCatchUpRate.netDelta < 0
            ? 'insight_net_behind'
            : 'insight_net_even',
      params: {
        delta: Math.abs(netCatchUpRate.netDelta),
        completed: netCatchUpRate.completedThisWeek,
        inflow: netCatchUpRate.inflowThisWeek,
      },
    });
  }

  if (recentGrades.hasEnoughData) {
    if (recentGrades.hasComparison && recentGrades.deltaPoints !== null) {
      const absDelta = Math.abs(recentGrades.deltaPoints);
      insights.push({
        id: 'recent_grades',
        tone:
          recentGrades.deltaPoints >= 2
            ? 'positive'
            : recentGrades.deltaPoints <= -2
              ? 'attention'
              : 'neutral',
        key:
          recentGrades.deltaPoints >= 2
            ? 'insight_grades_up'
            : recentGrades.deltaPoints <= -2
              ? 'insight_grades_down'
              : 'insight_grades_steady',
        params: {
          count: recentGrades.recentCount,
          recentAvg: Math.round(recentGrades.recentAvg),
          priorAvg: Math.round(recentGrades.priorAvg ?? recentGrades.overallAvg),
          delta: Math.round(absDelta),
        },
      });
    } else {
      insights.push({
        id: 'recent_grades',
        tone: 'neutral',
        key: 'insight_grades_overall',
        params: {
          count: recentGrades.totalGraded,
          avg: Math.round(recentGrades.overallAvg),
        },
      });
    }
  }

  if (submissionHabits.hasEnoughData && submissionHabits.typicalLeadTimeHours !== null) {
    const hours = submissionHabits.typicalLeadTimeHours;
    if (hours >= 24) {
      insights.push({
        id: 'submission_habits',
        tone: 'positive',
        key: 'insight_habits_days_early',
        params: { days: Math.max(1, Math.round(hours / 24)) },
      });
    } else if (hours >= 2) {
      insights.push({
        id: 'submission_habits',
        tone: 'neutral',
        key: 'insight_habits_hours_early',
        params: { hours: Math.round(hours) },
      });
    } else {
      insights.push({
        id: 'submission_habits',
        tone: 'attention',
        key: 'insight_habits_near_deadline',
        params: {},
      });
    }
  }

  if (upcomingWorkload.hasEnoughData && upcomingWorkload.loadLevel !== 'heavy') {
    insights.push({
      id: 'upcoming_workload',
      tone: upcomingWorkload.loadLevel === 'light' ? 'positive' : 'neutral',
      key: upcomingWorkload.dueNext7Days === 0 ? 'insight_upcoming_clear' : 'insight_upcoming_normal',
      params: {
        count: upcomingWorkload.dueNext7Days,
        typical: upcomingWorkload.typicalWeeklyLoad,
      },
    });
  }

  return {
    windowDays,
    weeklyMomentum,
    netCatchUpRate,
    watchTimeBacklog,
    courseBottleneck,
    recentGrades,
    submissionHabits,
    upcomingWorkload,
    insights,
  };
}
