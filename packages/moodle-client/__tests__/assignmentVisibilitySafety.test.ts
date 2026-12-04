import { runSync } from '../src/syncEngine.js';
import { isActivityHidden, isActivityCompleted } from '../src/activityState.js';
import { fetchCourseFormatState } from '../src/courseFormatState.js';
import { aggregateUnifiedCourseItems, type UnifiedCourse } from '../src/courseGrouping.js';
import { syncAssignmentsToGoogleTasks } from '../src/googleTasksSync.js';
import type { Assignment, SyncResult } from '../src/types.js';

describe('Assignment Visibility Safety Regressions', () => {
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

  it('weekly course publishing 2 assignments (1 hidden, 1 completed) NEVER auto-hides newly published assignments', async () => {
    let week = 2;

    fetchMock.mockImplementation(async (url: string | URL, init?: RequestInit) => {
      const urlStr = url.toString();
      const body = init?.body?.toString() || '';

      if (body.includes('wsfunction=core_webservice_get_site_info') || urlStr.includes('wsfunction=core_webservice_get_site_info')) {
        return { ok: true, status: 200, json: async () => ({ userid: 10, fullname: 'Student' }) };
      }
      if (body.includes('wsfunction=core_enrol_get_users_courses') || urlStr.includes('wsfunction=core_enrol_get_users_courses')) {
        return {
          ok: true,
          status: 200,
          json: async () => [
            { id: 101, shortname: '0368-1111-01 - Weekly Course', fullname: 'Weekly Course', idnumber: '0368111101' },
          ],
        };
      }
      if (body.includes('wsfunction=mod_assign_get_assignments') || urlStr.includes('wsfunction=mod_assign_get_assignments')) {
        const weeklyAssigns = [
          { id: 101, cmid: 1101, name: 'Week 1 Optional', duedate: 1790000000 },
          { id: 102, cmid: 1102, name: 'Week 1 Mandatory', duedate: 1790000000 },
          { id: 201, cmid: 1201, name: 'Week 2 Optional', duedate: 1790600000 },
          { id: 202, cmid: 1202, name: 'Week 2 Mandatory', duedate: 1790600000 },
        ];
        if (week >= 3) {
          weeklyAssigns.push(
            { id: 301, cmid: 1301, name: 'Week 3 Optional', duedate: 1791200000 },
            { id: 302, cmid: 1302, name: 'Week 3 Mandatory', duedate: 1791200000 }
          );
        }
        return {
          ok: true,
          status: 200,
          json: async () => ({ courses: [{ id: 101, assignments: weeklyAssigns }] }),
        };
      }
      if (body.includes('wsfunction=mod_quiz_get_quizzes_by_courses')) {
        return { ok: true, status: 200, json: async () => ({ quizzes: [] }) };
      }
      if (body.includes('wsfunction=gradereport_user_get_grade_items')) {
        return { ok: true, status: 200, json: async () => ({ usergrades: [{ courseid: 101, gradeitems: [] }] }) };
      }
      if (body.includes('wsfunction=mod_assign_get_submission_status')) {
        const submitted = body.includes('assignid=102') || body.includes('assignid=202');
        return {
          ok: true,
          status: 200,
          json: async () => ({ lastattempt: { submission: { status: submitted ? 'submitted' : 'new' } } }),
        };
      }
      if (body.includes('wsfunction=core_course_get_contents')) {
        return { ok: true, status: 200, json: async () => [] };
      }
      return { ok: true, status: 200, json: async () => ({}) };
    });

    const hiddenAssignments: Array<string | number> = ['assign:101', 'assign:201'];

    const sync2 = await runSync('tok', [101], () => {}, 'https://moodle.tau.ac.il', undefined, undefined, undefined, undefined, {
      enableScraping: false,
    });
    expect(isActivityCompleted(sync2.assignments.find((a) => a.id === 102)!)).toBe(true);
    expect(isActivityHidden(sync2.assignments.find((a) => a.id === 101)!, hiddenAssignments)).toBe(true);
    expect(isActivityHidden(sync2.assignments.find((a) => a.id === 201)!, hiddenAssignments)).toBe(true);

    // Week 3 publishes 2 new assignments; user only hid assign:101 and assign:201
    week = 3;
    const sync3 = await runSync('tok', [101], () => {}, 'https://moodle.tau.ac.il', undefined, undefined, undefined, undefined, {
      enableScraping: false,
    });

    const w3a = sync3.assignments.find((a) => a.id === 301)!;
    const w3b = sync3.assignments.find((a) => a.id === 302)!;
    expect(w3a).toBeDefined();
    expect(w3b).toBeDefined();
    expect(w3a.isHidden).toBeFalsy();
    expect(w3b.isHidden).toBeFalsy();
    expect(isActivityHidden(w3a, hiddenAssignments)).toBe(false);
    expect(isActivityHidden(w3b, hiddenAssignments)).toBe(false);
  });

  it('does NOT auto-hide an unlocked assignment or quiz when a locked sibling shares the same name', async () => {
    fetchMock.mockImplementation(async (url: string | URL, init?: RequestInit) => {
      const urlStr = url.toString();
      const body = init?.body?.toString() || '';

      if (body.includes('wsfunction=core_webservice_get_site_info') || urlStr.includes('wsfunction=core_webservice_get_site_info')) {
        return { ok: true, status: 200, json: async () => ({ userid: 10, fullname: 'Student' }) };
      }
      if (body.includes('wsfunction=core_enrol_get_users_courses') || urlStr.includes('wsfunction=core_enrol_get_users_courses')) {
        return {
          ok: true,
          status: 200,
          json: async () => [{ id: 101, shortname: '0368-2222-01 - Algorithms', fullname: 'Algorithms' }],
        };
      }
      if (body.includes('wsfunction=mod_assign_get_assignments') || urlStr.includes('wsfunction=mod_assign_get_assignments')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            courses: [
              {
                id: 101,
                assignments: [
                  { id: 501, cmid: 2001, course: 101, name: 'תרגיל בית 5', duedate: 1800000000 },
                ],
              },
            ],
          }),
        };
      }
      if (body.includes('wsfunction=mod_quiz_get_quizzes_by_courses') || urlStr.includes('wsfunction=mod_quiz_get_quizzes_by_courses')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            quizzes: [
              { id: 601, course: 101, coursemodule: 2101, name: 'בוחן שבועי', timeopen: 1700000000, timeclose: 1800000000, timelimit: 0, attempts: 1 },
            ],
          }),
        };
      }
      if (body.includes('wsfunction=gradereport_user_get_grade_items')) {
        return { ok: true, status: 200, json: async () => ({ usergrades: [{ courseid: 101, gradeitems: [] }] }) };
      }
      if (body.includes('wsfunction=mod_assign_get_submission_status')) {
        return { ok: true, status: 200, json: async () => ({ lastattempt: { submission: { status: 'new' } } }) };
      }
      if (body.includes('wsfunction=mod_quiz_get_user_attempts')) {
        return { ok: true, status: 200, json: async () => ({ attempts: [] }) };
      }
      if (body.includes('wsfunction=core_course_get_contents')) {
        return {
          ok: true,
          status: 200,
          json: async () => [
            {
              id: 50,
              name: 'Weekly',
              section: 1,
              visible: 1,
              modules: [
                {
                  id: 2001,
                  instance: 501,
                  name: 'תרגיל בית 5',
                  modname: 'assign',
                  uservisible: true,
                  url: 'https://moodle.tau.ac.il/mod/assign/view.php?id=2001',
                },
                {
                  // Locked sibling for another group with IDENTICAL name
                  id: 2002,
                  instance: 502,
                  name: 'תרגיל בית 5',
                  modname: 'assign',
                  uservisible: false,
                  availabilityinfo: 'זמין רק למי ש: שייך ל קבוצה 2',
                },
                {
                  id: 2101,
                  instance: 601,
                  name: 'בוחן שבועי',
                  modname: 'quiz',
                  uservisible: true,
                  url: 'https://moodle.tau.ac.il/mod/quiz/view.php?id=2101',
                },
                {
                  // Locked sibling quiz with IDENTICAL name
                  id: 2102,
                  instance: 602,
                  name: 'בוחן שבועי',
                  modname: 'quiz',
                  uservisible: false,
                  availabilityinfo: 'זמין רק למי ש: שייך ל קבוצה 2',
                },
              ],
            },
          ],
        };
      }
      return { ok: true, status: 200, json: async () => ({}) };
    });

    const result = await runSync('tok', [101], () => {}, 'https://moodle.tau.ac.il', undefined, undefined, undefined, undefined, {
      enableScraping: false,
    });

    const userAssign = result.assignments.find((a) => a.cmid === 2001);
    const lockedAssign = result.assignments.find((a) => a.cmid === 2002);
    expect(userAssign).toBeDefined();
    expect(userAssign?.isHidden).toBeFalsy();
    expect(lockedAssign?.isHidden).toBe(true);

    const userQuiz = result.assignments.find((a) => a.cmid === 2101);
    const lockedQuiz = result.assignments.find((a) => a.cmid === 2102);
    expect(userQuiz).toBeDefined();
    expect(userQuiz?.isHidden).toBeFalsy();
    expect(lockedQuiz?.isHidden).toBe(true);
  });

  it('keeps BOTH unlocked assignments in the same course when they have the same name', async () => {
    fetchMock.mockImplementation(async (url: string | URL, init?: RequestInit) => {
      const urlStr = url.toString();
      const body = init?.body?.toString() || '';
      if (body.includes('wsfunction=core_webservice_get_site_info') || urlStr.includes('wsfunction=core_webservice_get_site_info')) {
        return { ok: true, status: 200, json: async () => ({ userid: 10, fullname: 'Student' }) };
      }
      if (body.includes('wsfunction=core_enrol_get_users_courses')) {
        return { ok: true, status: 200, json: async () => [{ id: 101, shortname: '0368-1000-01 - Lab', fullname: 'Lab' }] };
      }
      if (body.includes('wsfunction=mod_assign_get_assignments')) {
        return { ok: true, status: 200, json: async () => ({ courses: [{ id: 101, assignments: [] }] }) };
      }
      if (body.includes('wsfunction=mod_quiz_get_quizzes_by_courses')) {
        return { ok: true, status: 200, json: async () => ({ quizzes: [] }) };
      }
      if (body.includes('wsfunction=gradereport_user_get_grade_items')) {
        return { ok: true, status: 200, json: async () => ({ usergrades: [{ courseid: 101, gradeitems: [] }] }) };
      }
      if (body.includes('wsfunction=mod_assign_get_submission_status')) {
        return { ok: true, status: 200, json: async () => ({ lastattempt: { submission: { status: 'new' } } }) };
      }
      if (body.includes('wsfunction=core_course_get_contents')) {
        return {
          ok: true,
          status: 200,
          json: async () => [
            {
              id: 1,
              name: 'Week 1',
              section: 1,
              modules: [
                { id: 3001, instance: 701, name: 'הגשת מטלה', modname: 'assign', uservisible: true, url: 'https://moodle.tau.ac.il/mod/assign/view.php?id=3001' },
                { id: 3002, instance: 702, name: 'הגשת מטלה', modname: 'assign', uservisible: true, url: 'https://moodle.tau.ac.il/mod/assign/view.php?id=3002' },
              ],
            },
          ],
        };
      }
      return { ok: true, status: 200, json: async () => ({}) };
    });

    const result = await runSync('tok', [101], () => {}, 'https://moodle.tau.ac.il', undefined, undefined, undefined, undefined, {
      enableScraping: false,
    });
    expect(result.assignments.filter((a) => a.name === 'הגשת מטלה')).toHaveLength(2);
    expect(result.assignments.every((a) => !a.isHidden)).toBe(true);
  });

  it('does NOT hide synthesized modules with uservisible=true even when availabilityinfo is present or url is omitted', async () => {
    fetchMock.mockImplementation(async (url: string | URL, init?: RequestInit) => {
      const urlStr = url.toString();
      const body = init?.body?.toString() || '';
      if (body.includes('wsfunction=core_webservice_get_site_info') || urlStr.includes('wsfunction=core_webservice_get_site_info')) {
        return { ok: true, status: 200, json: async () => ({ userid: 10, fullname: 'Student' }) };
      }
      if (body.includes('wsfunction=core_enrol_get_users_courses')) {
        return { ok: true, status: 200, json: async () => [{ id: 101, shortname: '0368-1000-01 - Physics', fullname: 'Physics' }] };
      }
      if (body.includes('wsfunction=mod_assign_get_assignments')) {
        return { ok: true, status: 200, json: async () => ({ courses: [{ id: 101, assignments: [] }] }) };
      }
      if (body.includes('wsfunction=mod_quiz_get_quizzes_by_courses')) {
        return { ok: true, status: 200, json: async () => ({ quizzes: [] }) };
      }
      if (body.includes('wsfunction=gradereport_user_get_grade_items')) {
        return { ok: true, status: 200, json: async () => ({ usergrades: [{ courseid: 101, gradeitems: [] }] }) };
      }
      if (body.includes('wsfunction=mod_assign_get_submission_status')) {
        return { ok: true, status: 200, json: async () => ({ lastattempt: { submission: { status: 'new' } } }) };
      }
      if (body.includes('wsfunction=mod_quiz_get_user_attempts')) {
        return { ok: true, status: 200, json: async () => ({ attempts: [] }) };
      }
      if (body.includes('wsfunction=core_course_get_contents')) {
        return {
          ok: true,
          status: 200,
          json: async () => [
            {
              id: 2,
              name: 'Section with info',
              section: 1,
              uservisible: true,
              availabilityinfo: 'זמין לקבוצה 5 (פתוח לך)',
              modules: [
                {
                  id: 4001,
                  instance: 801,
                  name: 'Unlocked Assign With Info',
                  modname: 'assign',
                  uservisible: true,
                  url: 'https://moodle.tau.ac.il/mod/assign/view.php?id=4001',
                  availabilityinfo: 'זמין למי ששייך לקבוצה 5',
                },
                {
                  id: 4002,
                  instance: 802,
                  name: 'Unlocked Assign Without URL',
                  modname: 'assign',
                  uservisible: true,
                  availabilityinfo: 'זמין למי ששייך לקבוצה 5',
                },
                {
                  id: 4003,
                  instance: 803,
                  name: 'Unlocked Quiz With Info',
                  modname: 'quiz',
                  uservisible: true,
                  url: 'https://moodle.tau.ac.il/mod/quiz/view.php?id=4003',
                  availabilityinfo: 'זמין למי ששייך לקבוצה 5',
                },
              ],
            },
          ],
        };
      }
      return { ok: true, status: 200, json: async () => ({}) };
    });

    const result = await runSync('tok', [101], () => {}, 'https://moodle.tau.ac.il', undefined, undefined, undefined, undefined, {
      enableScraping: false,
    });

    for (const cmid of [4001, 4002, 4003]) {
      const item = result.assignments.find((a) => a.cmid === cmid);
      expect(item).toBeDefined();
      expect(item?.isHidden).toBeFalsy();
    }
  });

  it('courseFormatState does not mark cm as locked when cm.uservisible is true even if accessvisible is false', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => [
        {
          error: false,
          data: JSON.stringify({
            course: { id: 101, format: 'topics' },
            section: [{ id: '10', section: 1, levelsan: 1 }],
            cm: [
              { id: 901, uservisible: true, accessvisible: false },
              { id: 902, uservisible: false, accessvisible: false },
            ],
          }),
        },
      ],
    } as any);

    const state = await fetchCourseFormatState({
      instanceBaseUrl: 'https://moodle.tau.ac.il',
      courseId: 101,
      sesskey: 'SK',
    });

    expect(state?.lockedCmids?.has(901)).toBe(false);
    expect(state?.lockedCmids?.has(902)).toBe(true);
  });

  it('Late Submission Box heuristic does NOT falsely hide unrelated numbered boxes', async () => {
    fetchMock.mockImplementation(async (url: string | URL, init?: RequestInit) => {
      const urlStr = url.toString();
      const body = init?.body?.toString() || '';
      if (body.includes('wsfunction=core_webservice_get_site_info') || urlStr.includes('wsfunction=core_webservice_get_site_info')) {
        return { ok: true, status: 200, json: async () => ({ userid: 10, fullname: 'Student' }) };
      }
      if (body.includes('wsfunction=core_enrol_get_users_courses') || urlStr.includes('wsfunction=core_enrol_get_users_courses')) {
        return { ok: true, status: 200, json: async () => [{ id: 101, shortname: '0368-1000-01 - CS', fullname: 'CS' }] };
      }
      if (body.includes('wsfunction=mod_assign_get_assignments') || urlStr.includes('wsfunction=mod_assign_get_assignments')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            courses: [
              {
                id: 101,
                assignments: [
                  { id: 1, cmid: 101, course: 101, name: 'תרגיל', duedate: 1762000000 },
                  { id: 2, cmid: 102, course: 101, name: 'תרגיל 2 - הגשה באיחור', duedate: 1762500000 },
                  { id: 3, cmid: 103, course: 101, name: 'מטלה 1', duedate: 1762100000 },
                  { id: 4, cmid: 104, course: 101, name: 'מטלה 1 חלק 2 - מועד מיוחד', duedate: 1762600000 },
                  { id: 5, cmid: 105, course: 101, name: 'מטלה 5 - עצי חיפוש', duedate: 1762200000 },
                  { id: 6, cmid: 106, course: 101, name: 'מטלה 5 - הגשה באיחור', duedate: 1762300000 },
                ],
              },
            ],
          }),
        };
      }
      if (body.includes('wsfunction=mod_quiz_get_quizzes_by_courses') || urlStr.includes('wsfunction=mod_quiz_get_quizzes_by_courses')) {
        return { ok: true, status: 200, json: async () => ({ quizzes: [] }) };
      }
      if (body.includes('wsfunction=gradereport_user_get_grade_items') || urlStr.includes('wsfunction=gradereport_user_get_grade_items')) {
        return { ok: true, status: 200, json: async () => ({ usergrades: [{ courseid: 101, gradeitems: [] }] }) };
      }
      if (body.includes('wsfunction=mod_assign_get_submission_status') || urlStr.includes('wsfunction=mod_assign_get_submission_status')) {
        // 1 ("תרגיל"), 3 ("מטלה 1"), 5 ("מטלה 5 - עצי חיפוש") are submitted
        const submitted =
          body.includes('assignid=1') || body.includes('assignid=3') || body.includes('assignid=5');
        return {
          ok: true,
          status: 200,
          json: async () => ({ lastattempt: { submission: { status: submitted ? 'submitted' : 'new' } } }),
        };
      }
      if (body.includes('wsfunction=core_course_get_contents') || urlStr.includes('wsfunction=core_course_get_contents')) {
        return { ok: true, status: 200, json: async () => [] };
      }
      return { ok: true, status: 200, json: async () => ({}) };
    });

    const result = await runSync('tok', [101], () => {}, 'https://moodle.tau.ac.il', undefined, undefined, undefined, undefined, {
      enableScraping: false,
    });

    const late2 = result.assignments.find((a) => a.id === 2);
    const late4 = result.assignments.find((a) => a.id === 4);
    const late6 = result.assignments.find((a) => a.id === 6);
    expect(late2).toBeDefined();
    expect(late4).toBeDefined();
    expect(late6).toBeDefined();
    // "תרגיל 2 - הגשה באיחור" must NOT be hidden by submitted generic "תרגיל"
    expect(late2?.isHidden).toBeFalsy();
    // "מטלה 1 חלק 2 - מועד מיוחד" must NOT be hidden by submitted "מטלה 1"
    expect(late4?.isHidden).toBeFalsy();
    // Legitimate match "מטלה 5 - עצי חיפוש" -> "מטלה 5 - הגשה באיחור" still auto-hides
    expect(late6?.isHidden).toBe(true);
  });

  it('aggregateUnifiedCourseItems keeps two distinct assignments in the same sub-course even if names and deadlines match', () => {
    const unified: UnifiedCourse = {
      id: 101,
      courseCode: '03681111',
      fullname: 'Course',
      shortname: 'C1',
      semester: 'SemesterA',
      year: '2026',
      subCourses: [{ courseId: 101, groupId: '01', shortname: 'C1', fullname: 'Course', isParentPortal: true }],
    };
    const a1: Assignment = {
      id: 1,
      cmid: 11,
      uid: 'assign:1',
      activityType: 'assign',
      courseId: 101,
      courseName: 'Course',
      name: 'הגשת מטלה',
      status: 'Assigned',
      deadline: null,
      opened: null,
      link: 'https://moodle.tau.ac.il/mod/assign/view.php?id=11',
      grade: null,
      gradeMax: null,
    };
    const a2: Assignment = {
      ...a1,
      id: 2,
      cmid: 12,
      uid: 'assign:2',
      link: 'https://moodle.tau.ac.il/mod/assign/view.php?id=12',
    };
    const syncResult: SyncResult = {
      assignments: [a1, a2],
      files: [],
      meetings: [],
      recordings: [],
      errors: [],
      syncedAt: '2026-12-01T00:00:00Z',
    };

    const agg = aggregateUnifiedCourseItems(unified, syncResult);
    expect(agg.assignments).toHaveLength(2);
    expect(agg.assignments.map((a) => a.id)).toEqual([1, 2]);
  });

  it('googleTasksSync does NOT hide quiz:42 when hiddenAssignmentIds contains legacy numeric 42, and does NOT drop same-course same-name items', async () => {
    const createdTitles: string[] = [];
    global.fetch = jest.fn(async (url: string | URL, init?: RequestInit) => {
      const urlStr = url.toString();
      const method = (init?.method || 'GET').toUpperCase();
      if (urlStr.includes('/users/@me/lists') && method === 'GET') {
        return { ok: true, status: 200, json: async () => ({ items: [{ id: 'list-1', title: 'Noodle' }] }) } as any;
      }
      if (urlStr.includes('/lists/list-1/tasks') && method === 'GET') {
        return { ok: true, status: 200, json: async () => ({ items: [] }) } as any;
      }
      if (urlStr.includes('/lists/list-1/tasks') && method === 'POST') {
        const body = JSON.parse(String(init?.body || '{}'));
        createdTitles.push(body.title);
        return { ok: true, status: 200, json: async () => ({ id: `t-${createdTitles.length}`, ...body }) } as any;
      }
      return { ok: true, status: 200, json: async () => ({}) } as any;
    }) as any;

    const base = {
      courseId: 101,
      courseName: 'Course',
      status: 'Assigned' as const,
      deadline: '2026-12-10T10:00:00Z',
      opened: null,
      grade: null,
      gradeMax: null,
    };
    const assignments: Assignment[] = [
      { ...base, id: 42, cmid: 1042, activityType: 'assign', uid: 'assign:42', name: 'Hidden Assign 42', link: 'https://m/1' },
      { ...base, id: 42, cmid: 2042, activityType: 'quiz', uid: 'quiz:42', name: 'Visible Quiz 42', link: 'https://m/2' },
      { ...base, id: 77, cmid: 3077, activityType: 'assign', uid: 'assign:77', name: 'Same Title', link: 'https://m/3' },
      { ...base, id: 78, cmid: 3078, activityType: 'assign', uid: 'assign:78', name: 'Same Title', link: 'https://m/4' },
    ];

    await syncAssignmentsToGoogleTasks('gtok', 'list-1', assignments, {
      hiddenAssignmentIds: [42],
    });

    expect(createdTitles).not.toContain('[Course] Hidden Assign 42');
    expect(createdTitles).toContain('[Course] Visible Quiz 42');
    expect(createdTitles.filter((t) => t === '[Course] Same Title')).toHaveLength(2);
  });
});
