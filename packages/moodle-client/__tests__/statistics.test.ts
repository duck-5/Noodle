import {
  Assignment,
  PanoptoRecording,
  calculateRelativeProgress,
  clampRelativeProgressDays,
  computeDashboardStatistics,
  getRelativePaceStatus,
  pruneWatchedRecordingsAt,
  runSync,
} from '../src/index.js';

const DAY_MS = 86_400_000;

function makeAssign(overrides: Partial<Assignment> & { id: number }): Assignment {
  return {
    cmid: overrides.id * 10,
    courseId: 101,
    courseName: 'Algorithms',
    name: `Assignment ${overrides.id}`,
    status: 'Assigned',
    deadline: null,
    opened: null,
    link: `https://moodle.tau.ac.il/mod/assign/view.php?id=${overrides.id * 10}`,
    grade: null,
    gradeMax: 100,
    uid: `assign:${overrides.id}`,
    activityType: 'assign',
    ...overrides,
  };
}

function makeRec(overrides: Partial<PanoptoRecording> & { id: string }): PanoptoRecording {
  return {
    title: `Lecture ${overrides.id}`,
    recordingUrl: `https://tau.cloud.panopto.eu/Panopto/Pages/Viewer.aspx?id=${overrides.id}`,
    publishedDate: '2026-12-28',
    type: 'Lecture',
    courseId: 101,
    courseName: 'Algorithms',
    durationSeconds: 3600,
    ...overrides,
  };
}

function formatDateDaysAgo(nowMs: number, daysAgo: number): string {
  const d = new Date(nowMs - daysAgo * DAY_MS);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

describe('Statistics, Relative Progress & Timestamp Capture (#76)', () => {
  const nowMs = new Date('2026-12-29T12:00:00Z').getTime();

  describe('clampRelativeProgressDays & pruneWatchedRecordingsAt', () => {
    it('clamps relativeProgressDays to [1, 15] with default 7', () => {
      expect(clampRelativeProgressDays(undefined)).toBe(7);
      expect(clampRelativeProgressDays(null)).toBe(7);
      expect(clampRelativeProgressDays('bad')).toBe(7);
      expect(clampRelativeProgressDays(0)).toBe(1);
      expect(clampRelativeProgressDays(-5)).toBe(1);
      expect(clampRelativeProgressDays(7.4)).toBe(7);
      expect(clampRelativeProgressDays(15)).toBe(15);
      expect(clampRelativeProgressDays(30)).toBe(15);
    });

    it('prunes watchedRecordingsAt to rolling 90-day window and active IDs', () => {
      const nowSec = Math.floor(nowMs / 1000);
      const map: Record<string, number> = {
        recent: nowSec - 10 * 86400,
        boundary: nowSec - 89 * 86400,
        stale: nowSec - 95 * 86400,
        unwatched: nowSec - 2 * 86400,
        invalid: -10,
      };
      const pruned = pruneWatchedRecordingsAt(map, nowMs, 90, ['recent', 'boundary', 'stale']);
      expect(pruned).toEqual({
        recent: nowSec - 10 * 86400,
        boundary: nowSec - 89 * 86400,
      });
    });
  });

  describe('calculateRelativeProgress (symmetric assignment window + past-N recording window)', () => {
    it('filters assignments symmetrically [now - N, now + N] and recordings in past N days', () => {
      const assignments: Assignment[] = [
        // Older than N=7 -> semester only
        makeAssign({ id: 1, status: 'Submitted', isCompleted: true, deadline: new Date(nowMs - 20 * DAY_MS).toISOString() }),
        // Within [now - 7, now + 7]
        makeAssign({ id: 2, status: 'Submitted', isCompleted: true, deadline: new Date(nowMs - 3 * DAY_MS).toISOString() }),
        makeAssign({ id: 3, status: 'Assigned', isCompleted: false, deadline: new Date(nowMs + 5 * DAY_MS).toISOString() }),
        // Beyond +7 -> semester only
        makeAssign({ id: 4, status: 'Assigned', isCompleted: false, deadline: new Date(nowMs + 12 * DAY_MS).toISOString() }),
        // No deadline -> semester only
        makeAssign({ id: 5, status: 'Submitted', isCompleted: true, deadline: null }),
      ];

      const recordings: PanoptoRecording[] = [
        makeRec({ id: 'r1', publishedDate: formatDateDaysAgo(nowMs, 20) }),
        makeRec({ id: 'r2', publishedDate: formatDateDaysAgo(nowMs, 3) }),
        makeRec({ id: 'r3', publishedDate: formatDateDaysAgo(nowMs, 1) }),
      ];

      const res = calculateRelativeProgress({
        assignments,
        recordings,
        watchedRecordings: ['r1', 'r2'],
        windowDays: 7,
        now: nowMs,
      });

      expect(res.windowDays).toBe(7);
      // Semester assignments: 3/5 (60%); Relative: id 2 & 3 -> 1/2 (50%)
      expect(res.semester.assignments).toEqual({ done: 3, total: 5, percent: 60, remaining: 2 });
      expect(res.assignments).toEqual({ done: 1, total: 2, percent: 50, remaining: 1 });
      // Semester recordings: 2/3 (67%); Relative: r2 & r3 -> 1/2 (50%)
      expect(res.semester.recordings).toEqual({ done: 2, total: 3, percent: 67, remaining: 1 });
      expect(res.recordings).toEqual({ done: 1, total: 2, percent: 50, remaining: 1 });
      // Total: Semester 5/8 (63%); Relative 2/4 (50%)
      expect(res.semester.total).toEqual({ done: 5, total: 8, percent: 63, remaining: 3 });
      expect(res.total).toEqual({ done: 2, total: 4, percent: 50, remaining: 2 });
      expect(res.pace.total).toBe('behind');
    });

    it('expands symmetric window up to N=15 (~30-day span) and classifies pace states', () => {
      expect(getRelativePaceStatus(0, 80, 0)).toBe('empty');
      expect(getRelativePaceStatus(60, 80, 5)).toBe('behind');
      expect(getRelativePaceStatus(80, 80, 5)).toBe('on_pace');
      expect(getRelativePaceStatus(90, 80, 5)).toBe('ahead');

      const assignments = [
        makeAssign({ id: 0, status: 'Not submitted', isCompleted: false, deadline: new Date(nowMs - 20 * DAY_MS).toISOString() }),
        makeAssign({ id: 1, status: 'Submitted', isCompleted: true, deadline: new Date(nowMs - 14 * DAY_MS).toISOString() }),
        makeAssign({ id: 2, status: 'Submitted', isCompleted: true, deadline: new Date(nowMs + 14 * DAY_MS).toISOString() }),
      ];
      const res = calculateRelativeProgress({
        assignments,
        recordings: [],
        windowDays: 30, // clamped to 15
        now: nowMs,
      });
      expect(res.windowDays).toBe(15);
      expect(res.assignments).toEqual({ done: 2, total: 2, percent: 100, remaining: 0 });
      expect(res.pace.assignments).toBe('ahead');
    });
  });

  describe('computeDashboardStatistics (7 v1 stats & minimum sample guards)', () => {
    it('hides noisy insights below minimum sample sizes on sparse data', () => {
      const stats = computeDashboardStatistics({
        assignments: [makeAssign({ id: 1, status: 'Assigned', deadline: new Date(nowMs + 2 * DAY_MS).toISOString() })],
        recordings: [],
        now: nowMs,
      });

      expect(stats.weeklyMomentum.hasEnoughData).toBe(false);
      expect(stats.netCatchUpRate.hasEnoughData).toBe(false);
      expect(stats.watchTimeBacklog.hasEnoughData).toBe(false);
      expect(stats.courseBottleneck.hasEnoughData).toBe(false);
      expect(stats.recentGrades.hasEnoughData).toBe(false);
      expect(stats.submissionHabits.hasEnoughData).toBe(false);
      expect(stats.upcomingWorkload.hasEnoughData).toBe(false);
      expect(stats.insights).toHaveLength(0);
    });

    it('computes all 7 statistics accurately, excludes bonus grades, and omits early-vs-late correlation', () => {
      const nowSec = Math.floor(nowMs / 1000);
      // Wednesday = 2026-12-23, 2 days before Friday deadline
      const assignments: Assignment[] = [
        makeAssign({
          id: 1,
          courseId: 101,
          courseName: 'Waves',
          status: 'Submitted',
          isCompleted: true,
          deadline: new Date(nowMs - 25 * DAY_MS).toISOString(),
          submittedAt: new Date(nowMs - 27 * DAY_MS).toISOString(),
          grade: 90,
          gradeMax: 100,
          gradedAt: nowSec - 24 * 86400,
        }),
        makeAssign({
          id: 2,
          courseId: 101,
          courseName: 'Waves',
          status: 'Submitted',
          isCompleted: true,
          deadline: new Date(nowMs - 18 * DAY_MS).toISOString(),
          submittedAt: new Date(nowMs - 20 * DAY_MS).toISOString(),
          grade: 88,
          gradeMax: 100,
          gradedAt: nowSec - 17 * 86400,
        }),
        makeAssign({
          id: 3,
          courseId: 102,
          courseName: 'Algebra',
          status: 'Submitted',
          isCompleted: true,
          deadline: new Date(nowMs - 10 * DAY_MS).toISOString(),
          submittedAt: new Date(nowMs - 12 * DAY_MS).toISOString(),
          grade: 40,
          gradeMax: 50, // 80%
          gradedAt: nowSec - 9 * 86400,
        }),
        makeAssign({
          id: 4,
          courseId: 102,
          courseName: 'Algebra',
          status: 'Submitted',
          isCompleted: true,
          deadline: new Date(nowMs - 3 * DAY_MS).toISOString(),
          submittedAt: new Date(nowMs - 5 * DAY_MS).toISOString(),
          grade: 70,
          gradeMax: 100,
          gradedAt: nowSec - 2 * 86400,
        }),
        // Bonus item must be excluded from recentGrades average
        makeAssign({
          id: 5,
          courseId: 101,
          courseName: 'Waves',
          status: 'Submitted',
          isCompleted: true,
          isBonus: true,
          deadline: new Date(nowMs - 2 * DAY_MS).toISOString(),
          submittedAt: new Date(nowMs - 3 * DAY_MS).toISOString(),
          grade: 10,
          gradeMax: 10,
          gradedAt: nowSec - 86400,
        }),
        // Unfinished recent items driving bottleneck & upcoming workload
        makeAssign({ id: 6, courseId: 101, courseName: 'Waves', status: 'Assigned', isCompleted: false, deadline: new Date(nowMs + 2 * DAY_MS).toISOString() }),
        makeAssign({ id: 7, courseId: 101, courseName: 'Waves', status: 'Assigned', isCompleted: false, deadline: new Date(nowMs + 4 * DAY_MS).toISOString() }),
        makeAssign({ id: 8, courseId: 102, courseName: 'Algebra', status: 'Assigned', isCompleted: false, deadline: new Date(nowMs + 5 * DAY_MS).toISOString() }),
      ];

      const recordings: PanoptoRecording[] = [
        makeRec({ id: 'r1', courseId: 101, courseName: 'Waves', publishedDate: formatDateDaysAgo(nowMs, 2), durationSeconds: 3600 }),
        makeRec({ id: 'r2', courseId: 101, courseName: 'Waves', publishedDate: formatDateDaysAgo(nowMs, 1), durationSeconds: 1800 }),
        makeRec({ id: 'r3', courseId: 102, courseName: 'Algebra', publishedDate: formatDateDaysAgo(nowMs, 10), durationSeconds: 3600 }),
      ];

      const watchedRecordingsAt = {
        r3: nowSec - 8 * 86400, // last week
        r1: nowSec - 1 * 86400, // this week
      };

      const stats = computeDashboardStatistics({
        assignments,
        recordings,
        watchedRecordings: ['r1', 'r3'],
        watchedRecordingsAt,
        windowDays: 7,
        now: nowMs,
      });

      // 1. Weekly momentum: this week = assign 4, assign 5, r1 = 3; last week = assign 3, r3 = 2
      expect(stats.weeklyMomentum.hasEnoughData).toBe(true);
      expect(stats.weeklyMomentum.thisWeek).toBe(3);
      expect(stats.weeklyMomentum.lastWeek).toBe(2);
      expect(stats.weeklyMomentum.buckets).toHaveLength(8);

      // 2. Net catch-up: completed 3 vs inflow (assign 4, assign 5, r1, r2 = 4) -> -1
      expect(stats.netCatchUpRate.hasEnoughData).toBe(true);
      expect(stats.netCatchUpRate.completedThisWeek).toBe(3);
      expect(stats.netCatchUpRate.inflowThisWeek).toBe(4);
      expect(stats.netCatchUpRate.netDelta).toBe(-1);

      // 3. Watch-time backlog: r2 is unwatched (1800s = 0.5h)
      expect(stats.watchTimeBacklog.hasEnoughData).toBe(true);
      expect(stats.watchTimeBacklog.totalUnwatchedSeconds).toBe(1800);
      expect(stats.watchTimeBacklog.recentUnwatchedSeconds).toBe(1800);
      expect(stats.watchTimeBacklog.dailyMinutesForRecentWindow).toBe(5);

      // 4. Bottleneck: Waves has 3 recent unfinished (assign 6, 7, r2), Algebra has 1 (assign 8)
      expect(stats.courseBottleneck.hasEnoughData).toBe(true);
      expect(stats.courseBottleneck.spotlight?.courseId).toBe(101);
      expect(stats.courseBottleneck.spotlight?.recentUnfinishedCount).toBe(3);
      expect(stats.courseBottleneck.spotlight?.shareOfRecentUnfinishedPercent).toBe(75);

      // 5. Recent grades: [90, 88, 80, 70] -> prior [90, 88] (89) vs recent [80, 70] (75) => -14 pts
      expect(stats.recentGrades.hasEnoughData).toBe(true);
      expect(stats.recentGrades.hasComparison).toBe(true);
      expect(stats.recentGrades.totalGraded).toBe(4);
      expect(stats.recentGrades.recentAvg).toBe(75);
      expect(stats.recentGrades.priorAvg).toBe(89);
      expect(stats.recentGrades.deltaPoints).toBe(-14);

      // 6. Submission habits: 5 timestamped submissions, typical lead time 48h (2 days)
      expect(stats.submissionHabits.hasEnoughData).toBe(true);
      expect(stats.submissionHabits.timestampedCount).toBe(5);
      expect(stats.submissionHabits.typicalLeadTimeHours).toBe(48);

      // 7. Upcoming workload: 3 assignments due in next 7 days
      expect(stats.upcomingWorkload.hasEnoughData).toBe(true);
      expect(stats.upcomingWorkload.dueNext7Days).toBe(3);
      expect(stats.upcomingWorkload.dailyCounts).toHaveLength(7);

      // Ensure no early-vs-late correlation key exists anywhere
      expect((stats as any).gradeCorrelation).toBeUndefined();
      expect(stats.insights.length).toBeGreaterThanOrEqual(5);
    });
  });

  describe('syncEngine timestamp capture (submittedAt & gradedAt)', () => {
    const originalFetch = global.fetch;

    afterEach(() => {
      global.fetch = originalFetch;
      jest.restoreAllMocks();
    });

    it('captures submittedAt and gradedAt from Moodle REST responses without extra API calls', async () => {
      const subTs = 1766000000;
      const gradeTs = 1766100000;
      const quizFinishTs = 1766200000;

      global.fetch = jest.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const urlStr = String(input);
        const parsed = new URL(urlStr);
        let fn = parsed.searchParams.get('wsfunction');
        if (!fn && init?.body instanceof URLSearchParams) {
          fn = init.body.get('wsfunction');
        } else if (!fn && typeof init?.body === 'string') {
          fn = new URLSearchParams(init.body).get('wsfunction');
        }
        const json = (payload: any) =>
          new Response(JSON.stringify(payload), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });

        if (fn === 'core_webservice_get_site_info') {
          return json({ userid: 42, username: 'stu', fullname: 'Student', sitename: 'TAU' });
        }
        if (fn === 'core_enrol_get_users_courses') {
          return json([{ id: 101, shortname: '0368111801-2026-Algorithms', fullname: 'Algorithms', idnumber: '2026-01-03681118-01' }]);
        }
        if (fn === 'mod_assign_get_assignments') {
          return json({
            courses: [
              {
                id: 101,
                fullname: 'Algorithms',
                shortname: '0368111801',
                assignments: [
                  { id: 1, cmid: 11, course: 101, name: 'HW1', duedate: subTs + 86400, cutoffdate: 0, allowsubmissionsfromdate: 0 },
                ],
              },
            ],
          });
        }
        if (fn === 'mod_quiz_get_quizzes_by_courses') {
          return json({
            quizzes: [
              { id: 2, course: 101, coursemodule: 22, name: 'Quiz1', timeopen: 0, timeclose: quizFinishTs + 3600, timelimit: 0, attempts: 1 },
            ],
          });
        }
        if (fn === 'mod_assign_get_submission_status') {
          return json({
            lastattempt: {
              submission: { status: 'submitted', timemodified: subTs },
            },
          });
        }
        if (fn === 'mod_quiz_get_user_attempts') {
          return json({
            attempts: [{ id: 9, quiz: 2, userid: 42, attempt: 1, state: 'finished', timestart: quizFinishTs - 600, timefinish: quizFinishTs, timemodified: quizFinishTs }],
          });
        }
        if (fn === 'gradereport_user_get_grade_items') {
          return json({
            usergrades: [
              {
                courseid: 101,
                userid: 42,
                gradeitems: [
                  { itemtype: 'mod', itemmodule: 'assign', cmid: 11, gradeformatted: '95.00', graderaw: 95, grademax: 100, gradeishidden: false, gradedategraded: gradeTs },
                ],
              },
            ],
          });
        }
        if (fn === 'core_course_get_contents') {
          return json([]);
        }
        return json({});
      }) as any;

      const res = await runSync('tok', [101], () => {}, 'https://moodle.tau.ac.il', undefined, undefined, undefined, undefined, {
        enablePanopto: false,
        enableScraping: false,
      });

      const hw1 = res.assignments.find((a) => a.uid === 'assign:1');
      const quiz1 = res.assignments.find((a) => a.uid === 'quiz:2');

      expect(hw1?.submittedAt).toBe(new Date(subTs * 1000).toISOString());
      expect(hw1?.gradedAt).toBe(gradeTs);
      expect(quiz1?.submittedAt).toBe(new Date(quizFinishTs * 1000).toISOString());
      expect(res.gradeSummaries?.[101]?.items[0]?.gradedAt).toBe(gradeTs);
    });

    it('honors completedAssignments/uncompletedAssignments overrides when isCompleted is set, scopes gradeItemDateByCmid by courseId, and respects sourceCourseId in excludedCourseIds', () => {
      const now = new Date('2026-12-20T12:00:00.000Z');
      const nowSec = Math.floor(now.getTime() / 1000);
      const res = computeDashboardStatistics({
        now,
        assignments: [
          // Real synced assignment has isCompleted: true, but user marked it uncompleted
          {
            id: 1,
            cmid: 10,
            uid: 'assign:1',
            activityType: 'assign',
            courseId: 101,
            courseName: 'Algorithms',
            name: 'HW 1',
            status: 'Submitted',
            deadline: new Date(now.getTime() + 86400 * 1000).toISOString(),
            cutoffDate: null,
            opened: null,
            submittedAt: new Date(now.getTime() - 86400 * 1000).toISOString(),
            link: '',
            grade: 90,
            gradeMax: 100,
            attachments: [],
            isCompleted: true,
          },
          // Assigned with isCompleted: false, but user marked it completed
          {
            id: 2,
            cmid: 20,
            uid: 'assign:2',
            activityType: 'assign',
            courseId: 101,
            courseName: 'Algorithms',
            name: 'HW 2',
            status: 'Assigned',
            deadline: new Date(now.getTime() + 2 * 86400 * 1000).toISOString(),
            cutoffDate: null,
            opened: null,
            link: '',
            grade: null,
            gradeMax: null,
            attachments: [],
            isCompleted: false,
          },
          // Merged assignment whose sourceCourseId is excluded
          {
            id: 3,
            cmid: 30,
            uid: 'assign:3',
            activityType: 'assign',
            courseId: 101,
            sourceCourseId: 999,
            courseName: 'Algorithms',
            name: 'Safety Quiz',
            status: 'Submitted',
            deadline: null,
            cutoffDate: null,
            opened: null,
            link: '',
            grade: 100,
            gradeMax: 100,
            attachments: [],
            isCompleted: true,
          },
        ],
        completedAssignments: ['assign:2'],
        uncompletedAssignments: ['assign:1'],
        excludedCourseIds: new Set([999]),
        gradeSummaries: {
          101: {
            courseId: 101,
            courseTotalFormatted: null,
            courseTotalRaw: null,
            courseTotalMax: null,
            hasCourseTotal: false,
            items: [{ cmid: 10, itemName: 'HW 1', itemType: 'mod', itemModule: 'assign', gradeFormatted: '90', gradeRaw: 90, gradeMax: 100, isBonus: false, gradedAt: nowSec - 100 }],
          },
          202: {
            courseId: 202,
            courseTotalFormatted: null,
            courseTotalRaw: null,
            courseTotalMax: null,
            hasCourseTotal: false,
            items: [{ cmid: 10, itemName: 'Other Course HW', itemType: 'mod', itemModule: 'assign', gradeFormatted: '80', gradeRaw: 80, gradeMax: 100, isBonus: false, gradedAt: nowSec - 5000 }],
          },
        },
      });

      const rel = calculateRelativeProgress({
        now,
        assignments: [
          makeAssign({ id: 2, cmid: 20, uid: 'assign:2', deadline: new Date(now.getTime() + 2 * DAY_MS).toISOString(), isCompleted: false }),
        ],
        completedAssignments: ['assign:2'],
      });

      // assign:1 was uncompleted -> excluded from weeklyMomentum; assign:2 was completed -> counted in relativeProgress
      expect(res.weeklyMomentum.thisWeek).toBe(0);
      expect(res.upcomingWorkload.dueNext7Days).toBe(1); // assign:1 is pending again
      expect(rel.assignments.done).toBe(1); // assign:2
      // assign:3 excluded by sourceCourseId, assign:1 included with course 101's gradedAt (not overwritten by 202)
      expect(res.recentGrades.points).toHaveLength(1);
      expect(res.recentGrades.points[0].timestampMs).toBe((nowSec - 100) * 1000);
    });
  });
});
