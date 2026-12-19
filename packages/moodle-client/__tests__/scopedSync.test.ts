import { runSync } from '../src/syncEngine.js';
import type { SyncProgressState } from '../src/syncProgress.js';
import type { Assignment } from '../src/types.js';

describe('Scoped Partial Sync (C1)', () => {
  const originalFetch = global.fetch;
  let fetchMock: jest.Mock;

  beforeEach(() => {
    fetchMock = jest.fn();
    global.fetch = fetchMock;
  });

  afterEach(() => {
    global.fetch = originalFetch;
    jest.resetAllMocks();
  });

  function setupMockEndpoints(calledFunctions: string[]) {
    fetchMock.mockImplementation(async (url: string | URL, init?: RequestInit) => {
      const urlStr = url.toString();
      const body = init?.body?.toString() || '';

      const trackWsFn = (name: string) => {
        if (body.includes(`wsfunction=${name}`) || urlStr.includes(`wsfunction=${name}`)) {
          calledFunctions.push(name);
          return true;
        }
        return false;
      };

      if (trackWsFn('core_webservice_get_site_info')) {
        return { ok: true, status: 200, json: async () => ({ userid: 10, fullname: 'Student' }) };
      }
      if (trackWsFn('core_enrol_get_users_courses')) {
        return {
          ok: true,
          status: 200,
          json: async () => [
            { id: 101, shortname: '0368-1111-01 - Algorithms', fullname: 'Algorithms', idnumber: '0368111101' },
          ],
        };
      }
      if (trackWsFn('mod_assign_get_assignments')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            courses: [
              {
                id: 101,
                assignments: [
                  { id: 501, cmid: 1501, name: 'HW 1', duedate: 1790000000 },
                ],
              },
            ],
          }),
        };
      }
      if (trackWsFn('mod_quiz_get_quizzes_by_courses')) {
        return { ok: true, status: 200, json: async () => ({ quizzes: [] }) };
      }
      if (trackWsFn('gradereport_user_get_grade_items')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            usergrades: [
              {
                courseid: 101,
                gradeitems: [
                  {
                    itemtype: 'mod',
                    itemmodule: 'assign',
                    cmid: 1501,
                    itemname: 'HW 1',
                    gradeformatted: '95',
                    graderaw: 95,
                    grademax: 100,
                    gradeishidden: false,
                  },
                ],
              },
            ],
          }),
        };
      }
      if (trackWsFn('mod_assign_get_submission_status')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ lastattempt: { submission: { status: 'submitted' } } }),
        };
      }
      if (trackWsFn('core_course_get_contents')) {
        return { ok: true, status: 200, json: async () => [] };
      }
      if (urlStr.includes('/Panopto/Api/v1/users/me')) {
        calledFunctions.push('panopto_me');
        return { ok: true, status: 200, text: async () => JSON.stringify({ UserId: 'u1' }), json: async () => ({ UserId: 'u1' }) };
      }
      if (urlStr.includes('GetSessions')) {
        calledFunctions.push('panopto_sessions');
        return {
          ok: true,
          status: 200,
          text: async () =>
            JSON.stringify({
              d: {
                Results: [
                  {
                    DeliveryID: 'rec-abc',
                    SessionName: 'Lecture 1 - Trees',
                    StartTime: '/Date(1764500000000)/',
                    Duration: 3600,
                    PresenterFirstNames: ['Alice'],
                    PresenterLastNames: ['Smith'],
                  },
                ],
              },
            }),
          json: async () => ({
            d: {
              Results: [
                {
                  DeliveryID: 'rec-abc',
                  SessionName: 'Lecture 1 - Trees',
                  StartTime: '/Date(1764500000000)/',
                  Duration: 3600,
                  PresenterFirstNames: ['Alice'],
                  PresenterLastNames: ['Smith'],
                },
              ],
            },
          }),
        };
      }
      if (body.includes('core_enrol_get_enrolled_users')) {
        calledFunctions.push('core_enrol_get_enrolled_users');
        return { ok: true, status: 200, json: async () => [] };
      }
      return { ok: true, status: 200, text: async () => '{}', json: async () => ({}) };
    });
  }

  it('scope="assignments" skips course contents and Panopto while preserving cached section metadata', async () => {
    const called: string[] = [];
    setupMockEndpoints(called);

    const progressEvents: SyncProgressState[] = [];
    const cachedAssignments: Assignment[] = [
      {
        id: 501,
        cmid: 1501,
        courseId: 101,
        courseName: 'Algorithms',
        name: 'HW 1',
        status: 'Assigned',
        deadline: null,
        opened: null,
        grade: null,
        gradeMax: null,
        link: 'https://moodle.tau.ac.il/mod/assign/view.php?id=1501',
        sectionId: 42,
        sectionName: 'Week 2 — Greedy',
      },
    ];

    const res = await runSync(
      'tok',
      [101],
      (_msg, state) => {
        if (state && typeof state === 'object') progressEvents.push(state);
      },
      'https://moodle.tau.ac.il',
      undefined,
      undefined,
      undefined,
      undefined,
      {
        scope: 'assignments',
        enablePanopto: true,
        cachedAssignments,
      }
    );

    expect(called).toContain('mod_assign_get_assignments');
    expect(called).toContain('mod_assign_get_submission_status');
    expect(called).toContain('gradereport_user_get_grade_items');
    expect(called).not.toContain('core_course_get_contents');
    expect(called).not.toContain('panopto_me');
    expect(called).not.toContain('panopto_sessions');

    expect(res.assignments).toHaveLength(1);
    expect(res.assignments[0].sectionId).toBe(42);
    expect(res.assignments[0].sectionName).toBe('Week 2 — Greedy');
    expect(res.gradeSummaries?.[101]).toBeDefined();
    expect(res.recordings).toHaveLength(0);
    expect(progressEvents.every((p) => p.scope === 'assignments')).toBe(true);
    expect(progressEvents[progressEvents.length - 1]?.percent).toBe(100);
  });

  it('scope="recordings" skips assignments, quizzes, grades, and course contents and runs Stage 3 Panopto only', async () => {
    const called: string[] = [];
    setupMockEndpoints(called);

    const progressEvents: SyncProgressState[] = [];

    const res = await runSync(
      'tok',
      [101],
      (_msg, state) => {
        if (state && typeof state === 'object') progressEvents.push(state);
      },
      'https://moodle.tau.ac.il',
      undefined,
      undefined,
      undefined,
      undefined,
      {
        scope: 'recordings',
        enablePanopto: true,
        cachedDiscoveredPanoptoFolders: {
          101: '11111111-1111-1111-1111-111111111111',
        },
        cachedCourseStaff: { 101: [] },
        onEnsurePanoptoAuth: async () => true,
      }
    );

    expect(called).toContain('core_webservice_get_site_info');
    expect(called).toContain('core_enrol_get_users_courses');
    expect(called).toContain('panopto_sessions');
    expect(called).not.toContain('mod_assign_get_assignments');
    expect(called).not.toContain('mod_quiz_get_quizzes_by_courses');
    expect(called).not.toContain('gradereport_user_get_grade_items');
    expect(called).not.toContain('core_course_get_contents');

    expect(res.assignments).toHaveLength(0);
    const recordings = res.recordings || [];
    expect(recordings.length).toBe(1);
    expect(recordings[0].title).toBe('Lecture 1 - Trees');
    expect(recordings[0].durationSeconds).toBe(3600);
    expect(progressEvents.every((p) => p.scope === 'recordings')).toBe(true);
    expect(progressEvents[progressEvents.length - 1]?.percent).toBe(100);
  });

  it('default scope (omitted) runs full sync including course contents, assignments, and recordings', async () => {
    const called: string[] = [];
    setupMockEndpoints(called);

    const res = await runSync(
      'tok',
      [101],
      () => {},
      'https://moodle.tau.ac.il',
      undefined,
      undefined,
      undefined,
      undefined,
      {
        enablePanopto: true,
        cachedDiscoveredPanoptoFolders: {
          101: '11111111-1111-1111-1111-111111111111',
        },
        cachedCourseStaff: { 101: [] },
        onEnsurePanoptoAuth: async () => true,
      }
    );

    expect(called).toContain('core_course_get_contents');
    expect(called).toContain('mod_assign_get_assignments');
    expect(called).toContain('panopto_sessions');
    expect(res.assignments).toHaveLength(1);
    expect(res.recordings).toHaveLength(1);
  });

  it('preserves hidden/completion metadata during scope="assignments" and hides gradeishidden items', async () => {
    fetchMock.mockImplementation(async (url: string | URL, init?: RequestInit) => {
      const urlStr = url.toString();
      const body = init?.body?.toString() || '';
      const hasFn = (fn: string) => body.includes(`wsfunction=${fn}`) || urlStr.includes(`wsfunction=${fn}`);
      if (hasFn('core_webservice_get_site_info')) {
        return { ok: true, status: 200, json: async () => ({ userid: 10, fullname: 'Student' }) };
      }
      if (hasFn('core_enrol_get_users_courses')) {
        return {
          ok: true,
          status: 200,
          json: async () => [{ id: 101, shortname: '0368-1111-01', fullname: 'Algorithms', idnumber: '0368111101' }],
        };
      }
      if (hasFn('mod_assign_get_assignments')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            courses: [
              {
                id: 101,
                assignments: [
                  { id: 601, cmid: 1601, name: 'Restricted Task', duedate: 1790000000 },
                  { id: 602, cmid: 1602, name: 'Manual Checkbox Task', duedate: 1790000000 },
                ],
              },
            ],
          }),
        };
      }
      if (hasFn('mod_quiz_get_quizzes_by_courses')) {
        return { ok: true, status: 200, json: async () => ({ quizzes: [] }) };
      }
      if (hasFn('gradereport_user_get_grade_items')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            usergrades: [
              {
                courseid: 101,
                gradeitems: [
                  {
                    itemtype: 'mod',
                    itemmodule: 'assign',
                    cmid: 1601,
                    itemname: 'Restricted Task',
                    gradeformatted: '88',
                    graderaw: 88,
                    grademax: 100,
                    gradeishidden: true,
                  },
                ],
              },
            ],
          }),
        };
      }
      if (hasFn('mod_assign_get_submission_status')) {
        return { ok: true, status: 200, json: async () => ({ lastattempt: { submission: { status: 'new' } } }) };
      }
      return { ok: true, status: 200, json: async () => ({}) };
    });

    const cachedAssignments: Assignment[] = [
      {
        id: 601,
        cmid: 1601,
        courseId: 101,
        courseName: 'Algorithms',
        name: 'Restricted Task',
        status: 'Assigned',
        deadline: null,
        opened: null,
        grade: null,
        gradeMax: 100,
        link: 'https://moodle.tau.ac.il/mod/assign/view.php?id=1601',
        isHidden: true,
      },
      {
        id: 602,
        cmid: 1602,
        courseId: 101,
        courseName: 'Algorithms',
        name: 'Manual Checkbox Task',
        status: 'Submitted',
        deadline: null,
        opened: null,
        grade: null,
        gradeMax: 100,
        link: 'https://moodle.tau.ac.il/mod/assign/view.php?id=1602',
        requiresManualCompletion: true,
        isManualCompletionDone: true,
        completionTracking: 1,
      },
    ];

    const res = await runSync(
      'tok',
      [101],
      () => {},
      'https://moodle.tau.ac.il',
      undefined,
      undefined,
      undefined,
      undefined,
      { scope: 'assignments', cachedAssignments }
    );

    const restricted = res.assignments.find((a) => a.id === 601);
    const manual = res.assignments.find((a) => a.id === 602);
    expect(restricted?.isHidden).toBe(true);
    expect(manual?.isManualCompletionDone).toBe(true);
    expect(manual?.status).toBe('Submitted');
    expect(res.gradeSummaries?.[101]?.items).toHaveLength(0);
  });
});
