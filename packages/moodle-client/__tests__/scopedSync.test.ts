import { runSync } from '../src/syncEngine.js';
import type { SyncProgressState } from '../src/syncProgress.js';
import type { Assignment, SyncResult } from '../src/types.js';
import { calculateGradesSummary } from '../src/gradesCalculation.js';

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

  it('prevents shortname mangling for numeric TAU catalog codes, preserves 5900-* GPA exclusion, normalizes links, avoids subsection self-parenting, and passes lang to cleanMoodleString', async () => {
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
          json: async () => [
            {
              id: 101,
              shortname: '0368-1111-01-2026-1',
              idnumber: '0368-1111-01-2026-1',
              fullname: '03681111 - אלגוריתמים',
            },
            {
              id: 901,
              shortname: '59004350-01-2026-0',
              idnumber: '59004350-01-2026-0',
              fullname: '59004350 - Lab Safety Training',
            },
          ],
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
                  {
                    id: 501,
                    cmid: 1501,
                    course: 101,
                    name: '<span class="multilang" lang="he">מטלה 1</span><span class="multilang" lang="en">HW 1</span>',
                    duedate: 1790000000,
                  },
                ],
              },
              {
                id: 901,
                assignments: [
                  {
                    id: 502,
                    cmid: 1502,
                    course: 901,
                    name: 'Safety Quiz',
                    duedate: 1790000000,
                  },
                ],
              },
            ],
          }),
        };
      }
      if (hasFn('mod_quiz_get_quizzes_by_courses')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            quizzes: [
              {
                id: 701,
                course: 101,
                coursemodule: 1701,
                name: '<span class="multilang" lang="he">בוחן</span><span class="multilang" lang="en">Quiz 1</span>',
                timeclose: 1790000000,
                sumgrades: 100,
              },
            ],
          }),
        };
      }
      if (hasFn('mod_quiz_get_user_attempts')) {
        return { ok: true, status: 200, json: async () => ({ attempts: [] }) };
      }
      if (hasFn('gradereport_user_get_grade_items')) {
        const isSafety = body.includes('courseid=901');
        return {
          ok: true,
          status: 200,
          json: async () => ({
            usergrades: [
              {
                courseid: isSafety ? 901 : 101,
                gradeitems: isSafety
                  ? [
                      {
                        itemtype: 'mod',
                        itemmodule: 'assign',
                        cmid: 1502,
                        itemname: 'Safety Quiz',
                        gradeformatted: '100',
                        graderaw: 100,
                        grademax: 100,
                        gradeishidden: false,
                      },
                    ]
                  : [
                      {
                        itemtype: 'mod',
                        itemmodule: 'assign',
                        cmid: 1501,
                        itemname: '<span class="multilang" lang="he">מטלה</span><span class="multilang" lang="en">HW 1 Grade</span>',
                        gradeformatted: '90',
                        graderaw: 90,
                        grademax: 100,
                        gradeishidden: false,
                        feedback: '<span class="multilang" lang="he">יפה</span><span class="multilang" lang="en">Nice work</span>',
                      },
                    ],
              },
            ],
          }),
        };
      }
      if (hasFn('mod_assign_get_submission_status')) {
        return { ok: true, status: 200, json: async () => ({ lastattempt: { submission: { status: 'submitted' } } }) };
      }
      if (hasFn('core_course_get_contents')) {
        if (body.includes('courseid=101')) {
          return {
            ok: true,
            status: 200,
            json: async () => [
              {
                id: 10,
                section: 1,
                name: '<span class="multilang" lang="he">שבוע 1</span><span class="multilang" lang="en">Week 1</span>',
                modules: [
                  { id: 100, modname: 'subsection', name: '<span class="multilang" lang="he">שבוע 1</span><span class="multilang" lang="en">Week 1</span>' },
                  { id: 101, modname: 'subsection', name: '<span></span>' },
                  {
                    id: 102,
                    modname: 'folder',
                    name: '<span class="multilang" lang="he">תיקייה</span><span class="multilang" lang="en">Slides Folder</span>',
                    contents: [],
                  },
                ],
              },
              {
                id: 11,
                section: 2,
                name: '',
                modules: [],
              },
            ],
          };
        }
        return { ok: true, status: 200, json: async () => [] };
      }
      return { ok: true, status: 200, json: async () => ({}) };
    });

    const res = await runSync(
      'tok',
      [101, 901],
      () => {},
      'https://moodle.tau.ac.il/',
      undefined,
      undefined,
      undefined,
      undefined,
      { lang: 'en' }
    );

    const hw1 = res.assignments.find((a) => a.id === 501)!;
    const safety = res.assignments.find((a) => a.id === 502)!;
    const quiz1 = res.assignments.find((a) => a.id === 701)!;

    // Numeric TAU shortname no longer mangled to '0368 - 1'
    expect(hw1.courseName).toBe('03681111 - אלגוריתמים');
    expect(hw1.name).toBe('HW 1');
    expect(hw1.feedback).toBe('Nice work');
    expect(hw1.link).toBe('https://moodle.tau.ac.il/mod/assign/view.php?id=1501');
    expect(hw1.link).not.toContain('//mod/');
    expect(quiz1.name).toBe('Quiz 1');
    expect(quiz1.link).toBe('https://moodle.tau.ac.il/mod/quiz/view.php?id=1701');
    expect(quiz1.link).not.toContain('//mod/');

    // 5900-* course preserves code in courseName so calculateGradesSummary excludes it from GPA
    expect(safety.courseName).toBe('59004350 - Lab Safety Training');
    const gpa = calculateGradesSummary({ assignments: res.assignments });
    expect(gpa.courseGroups[901]).toBeUndefined();
    expect(gpa.overallGpa).toBe('90.00');

    // Multilang lang='en' respected for grades, sections, folders, and no self-parenting / empty-title matching
    expect(res.gradeSummaries?.[101]?.items[0].itemName).toBe('HW 1 Grade');
    expect(res.gradeSummaries?.[101]?.items[0].feedback).toBe('Nice work');
    const sec10 = res.sections?.find((s) => s.id === 10)!;
    const sec11 = res.sections?.find((s) => s.id === 11)!;
    expect(sec10.name).toBe('Week 1');
    expect(sec10.parentSectionId).toBeNull();
    expect(sec10.level).toBe(0);
    expect(sec10.sectionUrl).toBe('https://moodle.tau.ac.il/course/view.php?id=101&section=1');
    expect(sec11.parentSectionId).toBeNull();
    expect(res.folders?.[0].name).toBe('Slides Folder');
  });

  it('gates Stage 2 onPartialSync assignments and gradeSummaries independently on fetch errors', async () => {
    let failGrades = true;
    const partials: Array<Partial<SyncResult>> = [];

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
          json: async () => [{ id: 101, shortname: '0368111101', fullname: 'Algorithms' }],
        };
      }
      if (hasFn('core_course_get_contents')) {
        return { ok: true, status: 200, json: async () => [] };
      }
      if (hasFn('mod_assign_get_assignments')) {
        if (!failGrades) {
          return { ok: true, status: 200, json: async () => ({ exception: 'err', message: 'Assign failed' }) };
        }
        return {
          ok: true,
          status: 200,
          json: async () => ({
            courses: [{ id: 101, assignments: [{ id: 1, cmid: 11, name: 'HW 1', duedate: 0 }] }],
          }),
        };
      }
      if (hasFn('mod_assign_get_submission_status')) {
        return { ok: true, status: 200, json: async () => ({ lastattempt: { submission: { status: 'new' } } }) };
      }
      if (hasFn('mod_quiz_get_quizzes_by_courses')) {
        return { ok: true, status: 200, json: async () => ({ quizzes: [] }) };
      }
      if (hasFn('gradereport_user_get_grade_items')) {
        if (failGrades) {
          return { ok: true, status: 200, json: async () => ({ exception: 'err', message: 'Grades failed' }) };
        }
        return {
          ok: true,
          status: 200,
          json: async () => ({
            usergrades: [{ courseid: 101, gradeitems: [] }],
          }),
        };
      }
      return { ok: true, status: 200, json: async () => ({}) };
    });

    await runSync('tok', [101], () => {}, 'https://moodle.tau.ac.il', undefined, undefined, undefined, (p) => partials.push(p));
    const stage2WhenGradesFailed = partials[partials.length - 1];
    expect(stage2WhenGradesFailed.assignments).toHaveLength(1);
    expect(stage2WhenGradesFailed.gradeSummaries).toBeUndefined();

    partials.length = 0;
    failGrades = false;
    await runSync('tok', [101], () => {}, 'https://moodle.tau.ac.il', undefined, undefined, undefined, (p) => partials.push(p));
    const stage2WhenAssignFailed = partials[partials.length - 1];
    expect(stage2WhenAssignFailed.assignments).toBeUndefined();
    expect(stage2WhenAssignFailed.gradeSummaries).toBeDefined();
  });

  it('wires onInvalidCredentials per-sync to skip repeated NIDP attempts, handles concurrent Tier 3 re-auth race, and uses course instanceUrl + activeBlockSesskey in scope="recordings"', async () => {
    const requestedUrls: string[] = [];
    let nidpAttempts = 0;
    let onInvalidCredsCalls = 0;

    fetchMock.mockImplementation(async (url: string | URL, init?: RequestInit) => {
      const urlStr = url.toString();
      const body = init?.body?.toString() || '';
      requestedUrls.push(urlStr);

      if (body.includes('core_webservice_get_site_info')) {
        return { ok: true, status: 200, json: async () => ({ userid: 10, fullname: 'Student' }) };
      }
      if (body.includes('core_enrol_get_users_courses')) {
        return {
          ok: true,
          status: 200,
          json: async () => [
            { id: 101, shortname: '0368111101', fullname: 'Course 101', instanceUrl: 'https://moodle.tau.ac.il/2025/' },
            { id: 102, shortname: '0368222201', fullname: 'Course 102', instanceUrl: 'https://moodle.tau.ac.il/2025/' },
          ],
        };
      }
      if (body.includes('core_enrol_get_enrolled_users')) {
        return { ok: true, status: 200, json: async () => [] };
      }
      if (urlStr.includes('/my/')) {
        return {
          ok: true,
          status: 200,
          url: urlStr,
          headers: new Headers(),
          text: async () => '<html><script>M.cfg={"sesskey":"sess_from_my"}</script></html>',
        };
      }
      if (urlStr.includes('/user/index.php') || urlStr.includes('/login/index.php')) {
        return {
          ok: true,
          status: 200,
          url: 'https://nidp.tau.ac.il/nidp/saml2/sso?sid=0',
          headers: new Headers(),
          text: async () => '<form action="https://nidp.tau.ac.il/nidp/saml2/sso?sid=1"><input name="x" value="1"></form>',
        };
      }
      if (urlStr.includes('nidp.tau.ac.il')) {
        if (body.includes('Ecom_Password')) {
          nidpAttempts += 1;
          return {
            ok: true,
            status: 200,
            url: urlStr,
            headers: new Headers(),
            text: async () => JSON.stringify({ isError: true, errorCode: 'WRONG_USERNAME_OR_PASSWORD' }),
          };
        }
        return {
          ok: true,
          status: 200,
          url: urlStr,
          headers: new Headers(),
          text: async () => '{}',
        };
      }
      return { ok: true, status: 200, headers: new Headers(), text: async () => '{}', json: async () => ({}) };
    });

    await runSync(
      'tok',
      [101, 102],
      () => {},
      'https://moodle.tau.ac.il/2025/',
      { username: 'u', idNumber: '123456789', password: 'bad' },
      undefined,
      undefined,
      undefined,
      {
        scope: 'recordings',
        enablePanopto: true,
        useNativeCookies: true,
        onInvalidCredentials: () => {
          onInvalidCredsCalls += 1;
        },
        cachedDiscoveredPanoptoFolders: {
          101: '11111111-1111-1111-1111-111111111111',
          102: '22222222-2222-2222-2222-222222222222',
        },
        onEnsurePanoptoAuth: async () => true,
      }
    );

    expect(onInvalidCredsCalls).toBe(1);
    expect(nidpAttempts).toBe(1);
    expect(requestedUrls.some((u) => u.startsWith('https://moodle.tau.ac.il/2025/user/index.php?id=101'))).toBe(true);

    // Verify concurrent Panopto Tier 3 re-auth race: Course 1 finishes initial browse (null) while Course 2 triggers force re-auth
    let reauthed = false;
    let resolveBrowse1!: (v: any) => void;
    const browse1Gate = new Promise((r) => {
      resolveBrowse1 = r;
    });
    let alphaHeldOnLastQuery = false;

    fetchMock.mockImplementation(async (url: string | URL, init?: RequestInit) => {
      const urlStr = url.toString();
      const body = init?.body?.toString() || '';
      if (urlStr.includes('core_webservice_get_site_info') || body.includes('core_webservice_get_site_info')) {
        return { ok: true, status: 200, json: async () => ({ userid: 10, fullname: 'Student' }) };
      }
      if (urlStr.includes('core_enrol_get_users_courses') || body.includes('core_enrol_get_users_courses')) {
        return {
          ok: true,
          status: 200,
          json: async () => [
            { id: 101, shortname: '0368111101', fullname: 'Alpha Course' },
            { id: 102, shortname: '0368222201', fullname: 'Beta Course' },
          ],
        };
      }
      if (urlStr.includes('GetSessions')) {
        const parsedBody = body ? JSON.parse(body) : {};
        const qp = parsedBody?.queryParameters || {};
        if (qp.folderID) {
          return {
            ok: true,
            status: 200,
            text: async () =>
              JSON.stringify({
                d: {
                  Results: [
                    {
                      DeliveryID: `del-${qp.folderID}`,
                      SessionName: 'Lecture 1',
                      StartTime: '/Date(1764500000000)/',
                      Duration: 600,
                    },
                  ],
                },
              }),
          };
        }

        const q = String(qp.query || '');
        const isAlpha = q.includes('03681111') || q.includes('alpha');
        const isBeta = q.includes('03682222') || q.includes('beta');

        // Hold Alpha's last query of its pre-reauth search until Beta triggers force re-auth,
        // then return empty so Alpha's first discoverCourseFolderFromBrowse returns null despite panoptoSessionVerified=true.
        if (q === 'alpha course' && !alphaHeldOnLastQuery) {
          alphaHeldOnLastQuery = true;
          await browse1Gate;
          return {
            ok: true,
            status: 200,
            text: async () => JSON.stringify({ d: { Subfolders: [], Results: [] } }),
            json: async () => ({ d: { Subfolders: [], Results: [] } }),
          };
        }
        if (!reauthed) {
          return {
            ok: true,
            status: 200,
            text: async () => JSON.stringify({ d: { Subfolders: [], Results: [] } }),
            json: async () => ({ d: { Subfolders: [], Results: [] } }),
          };
        }
        if (isAlpha) {
          return {
            ok: true,
            status: 200,
            text: async () =>
              JSON.stringify({
                d: {
                  Subfolders: [{ ID: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', Name: '0368111101 - Alpha Course' }],
                  Results: [],
                },
              }),
            json: async () => ({
              d: {
                Subfolders: [{ ID: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', Name: '0368111101 - Alpha Course' }],
                Results: [],
              },
            }),
          };
        }
        if (isBeta) {
          return {
            ok: true,
            status: 200,
            text: async () =>
              JSON.stringify({
                d: {
                  Subfolders: [{ ID: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', Name: '0368222201 - Beta Course' }],
                  Results: [],
                },
              }),
            json: async () => ({
              d: {
                Subfolders: [{ ID: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', Name: '0368222201 - Beta Course' }],
                Results: [],
              },
            }),
          };
        }
        return {
          ok: true,
          status: 200,
          text: async () => JSON.stringify({ d: { Subfolders: [], Results: [] } }),
          json: async () => ({ d: { Subfolders: [], Results: [] } }),
        };
      }
      return { ok: true, status: 200, headers: new Headers(), text: async () => '{}', json: async () => ({}) };
    });

    const raceRes = await runSync(
      'tok',
      [101, 102],
      () => {},
      'https://moodle.tau.ac.il',
      undefined,
      undefined,
      undefined,
      undefined,
      {
        scope: 'recordings',
        enablePanopto: true,
        cachedCourseStaff: { 101: [], 102: [] },
        onEnsurePanoptoAuth: async (force?: boolean) => {
          if (force) {
            reauthed = true;
            resolveBrowse1(undefined);
            return true;
          }
          return true;
        },
      }
    );

    expect(raceRes.discoveredPanoptoFolders?.[101]).toBe('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa');
    expect(raceRes.discoveredPanoptoFolders?.[102]).toBe('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb');
  });

  it('uses root https://moodle.tau.ac.il (never /webservice/rest/server.php/mod/...) when baseUrl is omitted or defaults to rest server.php', async () => {
    const requestedUrls: string[] = [];
    fetchMock.mockImplementation(async (url: string | URL, init?: RequestInit) => {
      const urlStr = url.toString();
      const body = init?.body?.toString() || '';
      requestedUrls.push(urlStr);

      if (body.includes('core_webservice_get_site_info') || urlStr.includes('core_webservice_get_site_info')) {
        return { ok: true, status: 200, json: async () => ({ userid: 10, fullname: 'Student' }) };
      }
      if (body.includes('core_enrol_get_users_courses') || urlStr.includes('core_enrol_get_users_courses')) {
        return {
          ok: true,
          status: 200,
          json: async () => [
            { id: 101, shortname: '0368111101', fullname: 'Algorithms' },
          ],
        };
      }
      if (body.includes('mod_assign_get_assignments') || urlStr.includes('mod_assign_get_assignments')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            courses: [
              {
                id: 101,
                assignments: [{ id: 501, cmid: 1501, course: 101, name: 'HW 1', duedate: 1900000000 }],
              },
            ],
          }),
        };
      }
      if (body.includes('mod_assign_get_submission_status')) {
        return { ok: true, status: 200, json: async () => ({ lastattempt: { submission: { status: 'new' } } }) };
      }
      if (body.includes('mod_quiz_get_quizzes_by_courses')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            quizzes: [{ id: 701, coursemodule: 1701, course: 101, name: 'Quiz 1', timeclose: 1900000000 }],
          }),
        };
      }
      if (body.includes('mod_quiz_get_user_attempts')) {
        return { ok: true, status: 200, json: async () => ({ attempts: [] }) };
      }
      if (body.includes('core_course_get_contents')) {
        return {
          ok: true,
          status: 200,
          json: async () => [
            {
              id: 10,
              section: 1,
              name: 'Week 1',
              modules: [
                { id: 102, modname: 'folder', name: 'Slides', contents: [] },
                { id: 103, modname: 'lti', name: 'Zoom LTI' },
              ],
            },
          ],
        };
      }
      return { ok: true, status: 200, json: async () => ({}) };
    });

    const res = await runSync('tok', [101], () => {}, undefined);
    expect(res.assignments[0].link).toBe('https://moodle.tau.ac.il/mod/assign/view.php?id=1501');
    expect(res.assignments[1]?.link ?? res.assignments.find((a) => a.id === -701)?.link).toBe(
      'https://moodle.tau.ac.il/mod/quiz/view.php?id=1701'
    );
    expect(res.folders?.[0]?.moodleUrl).toBe('https://moodle.tau.ac.il/mod/folder/view.php?id=102');
    expect(res.links?.[0]?.targetUrl).toBe('https://moodle.tau.ac.il/mod/lti/view.php?id=103');
    expect(res.sections?.[0]?.sectionUrl).toBe('https://moodle.tau.ac.il/course/view.php?id=101&section=1');
    expect(requestedUrls.some((u) => u.includes('/webservice/rest/server.php/'))).toBe(false);

    // Also when explicit default server.php baseUrl is passed
    const resExplicit = await runSync('tok', [101], () => {}, 'https://moodle.tau.ac.il/webservice/rest/server.php');
    expect(resExplicit.assignments[0].link).toBe('https://moodle.tau.ac.il/mod/assign/view.php?id=1501');
  });

  it('preserves cached recordings by omitting recordings from Stage 3 onPartialSync when Panopto fails with 0 recordings', async () => {
    const partials: Array<Partial<SyncResult>> = [];
    let panoptoMode: 'tier3AuthFail' | 'manualAuthFail' | 'emptyOk' = 'tier3AuthFail';

    fetchMock.mockImplementation(async (url: string | URL, init?: RequestInit) => {
      const urlStr = url.toString();
      const body = init?.body?.toString() || '';

      if (urlStr.includes('core_webservice_get_site_info') || body.includes('core_webservice_get_site_info')) {
        return { ok: true, status: 200, json: async () => ({ userid: 10, fullname: 'Student' }) };
      }
      if (urlStr.includes('core_enrol_get_users_courses') || body.includes('core_enrol_get_users_courses')) {
        return {
          ok: true,
          status: 200,
          json: async () => [{ id: 101, shortname: '0368111101', fullname: 'Algorithms' }],
        };
      }
      if (body.includes('core_enrol_get_enrolled_users')) {
        return {
          ok: true,
          status: 200,
          json: async () => [
            { id: 1, fullname: 'Prof. Ada', roles: [{ shortname: 'editingteacher', name: 'Teacher' }] },
          ],
        };
      }
      if (body.includes('core_block_get_course_blocks') || urlStr.includes('core_block_get_course_blocks')) {
        return { ok: true, status: 200, json: async () => ({ blocks: [] }) };
      }
      if (urlStr.includes('Data.svc/GetSessions')) {
        if (panoptoMode !== 'emptyOk') {
          return { ok: false, status: 401, text: async () => 'Unauthorized' };
        }
        return { ok: true, status: 200, json: async () => ({ d: { Results: [], Subfolders: [] } }) };
      }
      return { ok: true, status: 200, json: async () => ({}) };
    });

    const runCase = async (mode: 'tier3AuthFail' | 'manualAuthFail' | 'emptyOk') => {
      partials.length = 0;
      panoptoMode = mode;
      return await runSync(
        'tok',
        [101],
        () => {},
        'https://moodle.tau.ac.il',
        undefined,
        undefined,
        undefined,
        (p) => partials.push(p),
        {
          scope: 'recordings',
          enablePanopto: true,
          ...(mode === 'tier3AuthFail' ? {} : { coursesPanoptoMap: { 101: '11111111-1111-4111-8111-111111111111' } }),
          useNativeCookies: true,
          onEnsurePanoptoAuth: async () => mode === 'emptyOk',
        }
      );
    };

    const resTier3Fail = await runCase('tier3AuthFail');
    expect(resTier3Fail.errors.some((e) => e.context === 'Panopto Authentication')).toBe(true);
    const stage3Tier3Failed = partials[partials.length - 1];
    expect(stage3Tier3Failed.courseStaff?.[101]).toHaveLength(1);
    expect('recordings' in stage3Tier3Failed).toBe(false);

    const resManualFail = await runCase('manualAuthFail');
    expect(resManualFail.errors.some((e) => e.context === 'Panopto Authentication')).toBe(true);
    const stage3ManualFailed = partials[partials.length - 1];
    expect(stage3ManualFailed.courseStaff?.[101]).toHaveLength(1);
    expect('recordings' in stage3ManualFailed).toBe(false);

    const resEmptyOk = await runCase('emptyOk');
    expect(resEmptyOk.errors.some((e) => e.context === 'Panopto Authentication')).toBe(false);
    const stage3EmptyOk = partials[partials.length - 1];
    expect(stage3EmptyOk.courseStaff?.[101]).toHaveLength(1);
    expect(stage3EmptyOk.recordings).toEqual([]);
  });

  it('prevents subsectionParentByTitle false nesting when customdata resolves sectionid or section.component is non-subsection', async () => {
    fetchMock.mockImplementation(async (url: string | URL, init?: RequestInit) => {
      const urlStr = url.toString();
      const body = init?.body?.toString() || '';

      if (urlStr.includes('core_webservice_get_site_info') || body.includes('core_webservice_get_site_info')) {
        return { ok: true, status: 200, json: async () => ({ userid: 10, fullname: 'Student' }) };
      }
      if (urlStr.includes('core_enrol_get_users_courses') || body.includes('core_enrol_get_users_courses')) {
        return {
          ok: true,
          status: 200,
          json: async () => [{ id: 101, shortname: '0368111101', fullname: 'Algorithms' }],
        };
      }
      if (body.includes('core_course_get_contents')) {
        return {
          ok: true,
          status: 200,
          json: async () => [
            {
              id: 10,
              section: 1,
              name: 'Topic 1',
              modules: [
                // Has valid customdata -> sectionid 20: must NOT populate title map for "Shared Name"
                { id: 100, modname: 'subsection', name: 'Shared Name', customdata: JSON.stringify({ sectionid: 20 }) },
                // No customdata -> populates title map for "Legacy Name"
                { id: 101, modname: 'subsection', name: 'Legacy Name' },
              ],
            },
            { id: 20, section: 2, name: 'Shared Name', component: 'mod_subsection', modules: [] },
            { id: 30, section: 3, name: 'Shared Name', modules: [] },
            // Explicitly non-subsection section with same title as "Legacy Name" -> must NOT nest
            { id: 40, section: 4, name: 'Legacy Name', component: 'core_course', modules: [] },
            // Real legacy subsection without component -> should still nest by title
            { id: 50, section: 5, name: 'Legacy Name', modules: [] },
          ],
        };
      }
      return { ok: true, status: 200, json: async () => ({}) };
    });

    const res = await runSync('tok', [101], () => {}, 'https://moodle.tau.ac.il');
    const sec20 = res.sections?.find((s) => s.id === 20);
    const sec30 = res.sections?.find((s) => s.id === 30);
    const sec40 = res.sections?.find((s) => s.id === 40);
    const sec50 = res.sections?.find((s) => s.id === 50);

    expect(sec20?.parentSectionId).toBe(10);
    expect(sec30?.parentSectionId).toBeNull();
    expect(sec40?.parentSectionId).toBeNull();
    expect(sec50?.parentSectionId).toBe(10);
  });

  it('preserves submittedAt and does not lock cached late-submission boxes on scope: assignments', async () => {
    let subCalls = 0;
    fetchMock.mockImplementation(async (url: string | URL, init?: RequestInit) => {
      const urlStr = url.toString();
      const body = init?.body?.toString() || '';

      if (urlStr.includes('core_webservice_get_site_info') || body.includes('core_webservice_get_site_info')) {
        return { ok: true, status: 200, json: async () => ({ userid: 10, fullname: 'Student' }) };
      }
      if (urlStr.includes('core_enrol_get_users_courses') || body.includes('core_enrol_get_users_courses')) {
        return {
          ok: true,
          status: 200,
          json: async () => [{ id: 101, shortname: '0368111101', fullname: 'Algorithms' }],
        };
      }
      if (urlStr.includes('mod_assign_get_assignments') || body.includes('mod_assign_get_assignments')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            courses: [
              {
                id: 101,
                assignments: [
                  { id: 1, cmid: 11, course: 101, name: 'HW 1', duedate: 1900000000, completion: 1 },
                  { id: 2, cmid: 12, course: 101, name: 'הגשה באיחור HW 1', duedate: 1900500000 },
                ],
              },
            ],
          }),
        };
      }
      if (urlStr.includes('mod_assign_get_submission_status') || body.includes('mod_assign_get_submission_status')) {
        subCalls++;
        if (body.includes('assignid=2')) {
          return { ok: true, status: 200, json: async () => ({ lastattempt: { submission: { status: 'submitted', timemodified: 1899999000 } } }) };
        }
        return { ok: true, status: 200, json: async () => ({ lastattempt: { submission: { status: 'new' } } }) };
      }
      return { ok: true, status: 200, json: async () => ({}) };
    });

    const cachedSubmittedAt = '2026-12-01T10:00:00.000Z';
    const res = await runSync('tok', [101], () => {}, 'https://moodle.tau.ac.il', undefined, undefined, undefined, undefined, {
      scope: 'assignments',
      enablePanopto: false,
      cachedAssignments: [
        {
          id: 1,
          cmid: 11,
          uid: 'assign:1',
          activityType: 'assign',
          courseId: 101,
          courseName: 'Algorithms',
          name: 'HW 1',
          status: 'Submitted',
          deadline: null,
          cutoffDate: null,
          opened: null,
          submittedAt: cachedSubmittedAt,
          link: '',
          grade: null,
          gradeMax: null,
          attachments: [],
          requiresManualCompletion: true,
          isManualCompletionDone: true,
          completionTracking: 1,
          isCompleted: true,
        },
        {
          id: 2,
          cmid: 12,
          uid: 'assign:2',
          activityType: 'assign',
          courseId: 101,
          courseName: 'Algorithms',
          name: 'הגשה באיחור HW 1',
          status: 'Assigned',
          deadline: null,
          cutoffDate: null,
          opened: null,
          link: '',
          grade: null,
          gradeMax: null,
          attachments: [],
          isHidden: true,
          isLateSubmissionBox: true,
        },
      ],
    });

    const hw1 = res.assignments.find((a) => a.id === 1);
    const lateBox = res.assignments.find((a) => a.id === 2);
    expect(subCalls).toBe(2); // Late box was NOT locked out from getSubmissionStatus
    expect(hw1?.submittedAt).toBe(cachedSubmittedAt);
    expect(lateBox?.status).toBe('Submitted');
  });
});
