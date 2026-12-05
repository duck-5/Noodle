import { describe, it, expect } from '@jest/globals';
import type { SyncResult } from '@tautracker/moodle-client';
import {
  normalizeSearchText,
  searchNoodleItems,
  type SearchNoodleItemsInput,
} from '../src/shared/globalSearch.js';

function createFixtureSyncResult(): SyncResult {
  return {
    courses: [
      {
        id: 101,
        courseId: '0368111801',
        shortname: '0368111801-2026a',
        fullname: 'מבוא לאלגוריתמים',
        semester: 'SemesterA',
        year: '2026',
      },
      {
        id: 202,
        courseId: '0368215801',
        shortname: '0368215801-2026a',
        fullname: 'מערכות הפעלה',
        semester: 'SemesterA',
        year: '2026',
      },
    ],
    assignments: [
      {
        id: 1,
        cmid: 1001,
        courseId: 101,
        courseName: 'מבוא לאלגוריתמים',
        name: "תרגיל מס' 4 — עצי חיפוש",
        status: 'Not submitted',
        deadline: '2026-12-10T23:59:00Z',
        opened: null,
        link: 'https://moodle.tau.ac.il/mod/assign/view.php?id=1001',
        grade: null,
        gradeMax: 100,
        sectionName: 'שבוע 4',
        activityType: 'assign',
        uid: 'assign:1',
      },
      {
        id: 2,
        cmid: 1002,
        courseId: 101,
        courseName: 'מבוא לאלגוריתמים',
        name: 'בוחן אמצע 1',
        status: 'Submitted',
        deadline: '2026-11-20T12:00:00Z',
        opened: null,
        link: 'https://moodle.tau.ac.il/mod/quiz/view.php?id=1002',
        grade: 92,
        gradeMax: 100,
        sectionName: 'בחנים',
        activityType: 'quiz',
        uid: 'quiz:2',
      },
      {
        id: 3,
        cmid: 1003,
        courseId: 202,
        courseName: 'מערכות הפעלה',
        name: "תרגיל מס' 4",
        status: 'Not submitted',
        deadline: '2026-12-15T23:59:00Z',
        opened: null,
        link: 'https://moodle.tau.ac.il/mod/assign/view.php?id=1003',
        grade: null,
        gradeMax: 100,
        sectionName: 'תרגילים',
        activityType: 'assign',
        uid: 'assign:3',
      },
      {
        id: 4,
        cmid: 1004,
        courseId: 101,
        courseName: 'מבוא לאלגוריתמים',
        name: 'תרגיל מוסתר',
        status: 'Not submitted',
        deadline: '2026-12-12T23:59:00Z',
        opened: null,
        link: 'https://moodle.tau.ac.il/mod/assign/view.php?id=1004',
        grade: null,
        gradeMax: 100,
        activityType: 'assign',
        uid: 'assign:4',
      },
    ],
    files: [
      {
        id: 301,
        fileName: 'Lecture_04_Heaps.pdf',
        fileUrl: 'https://moodle.tau.ac.il/webservice/pluginfile.php/1/Lecture_04_Heaps.pdf',
        fileSize: 102400,
        mimeType: 'application/pdf',
        sectionName: 'הרצאות',
        timeModified: 1700000000,
        courseId: 101,
        courseName: 'מבוא לאלגוריתמים',
      },
    ],
    folders: [
      {
        id: 401,
        instanceId: 51,
        courseId: 101,
        courseName: 'מבוא לאלגוריתמים',
        sectionId: 10,
        sectionName: 'בחינות עבר',
        name: 'מבחנים משנים קודמות',
        moodleUrl: 'https://moodle.tau.ac.il/mod/folder/view.php?id=401',
        files: [],
        totalSize: 0,
      },
    ],
    recordings: [
      {
        id: 'rec-abc-1',
        title: 'הרצאה 4 — מיון מהיר',
        recordingUrl: 'https://tau.cloud.panopto.eu/Panopto/Pages/Viewer.aspx?id=rec-abc-1',
        publishedDate: '2026-12-01',
        type: 'Lecture',
        courseId: 101,
        courseName: 'מבוא לאלגוריתמים',
        host: 'Yoav Lahini',
      },
      {
        id: 'rec-hidden-2',
        title: 'הרצאה מוסתרת 99',
        recordingUrl: 'https://tau.cloud.panopto.eu/Panopto/Pages/Viewer.aspx?id=rec-hidden-2',
        publishedDate: '2026-12-02',
        type: 'Lecture',
        courseId: 101,
        courseName: 'מבוא לאלגוריתמים',
        host: 'Yoav Lahini',
      },
    ],
    meetings: [],
    errors: [],
    syncedAt: '2026-12-05T00:00:00Z',
  };
}

function makeInput(overrides: Partial<SearchNoodleItemsInput> = {}): SearchNoodleItemsInput {
  return {
    syncResult: createFixtureSyncResult(),
    trackedCourseIds: [101],
    getCourseDisplayName: (courseId, fallback) =>
      courseId === 101 ? 'אלגוריתמים' : fallback || `Course ${courseId}`,
    getCourseColor: (courseId) => (courseId === 101 ? '#6366f1' : '#e07a5f'),
    hiddenAssignments: ['assign:4'],
    hiddenRecordings: ['rec-hidden-2'],
    nowMs: new Date('2026-12-05T00:00:00Z').getTime(),
    ...overrides,
  };
}

describe('globalSearch', () => {
  describe('normalizeSearchText', () => {
    it('strips Hebrew niqqud and cantillation marks', () => {
      expect(normalizeSearchText('שָׁלוֹם עוֹלָם')).toBe('שלום עולם');
    });

    it('normalizes quotes, geresh, gershayim, dashes, case, and whitespace', () => {
      expect(normalizeSearchText('  ד״ר   תרגיל–מס\' 4 — "Heaps"  ')).toBe('דר תרגיל מס 4 heaps');
      expect(normalizeSearchText('תרגיל-4')).toBe('תרגיל 4');
      expect(normalizeSearchText("תרגיל מס׳ 4")).toBe('תרגיל מס 4');
    });

    it('decodes HTML entities and handles empty strings', () => {
      expect(normalizeSearchText('')).toBe('');
      expect(normalizeSearchText('A &amp; B &quot;C&quot;')).toBe('a & b c');
    });
  });

  describe('searchNoodleItems', () => {
    it('returns empty array for empty query or missing syncResult', () => {
      expect(searchNoodleItems('', makeInput())).toEqual([]);
      expect(searchNoodleItems('   ', makeInput())).toEqual([]);
      expect(searchNoodleItems('תרגיל', makeInput({ syncResult: null }))).toEqual([]);
    });

    it('supports out-of-order multi-token matching across Hebrew punctuation', () => {
      const forward = searchNoodleItems('תרגיל 4', makeInput());
      const reversed = searchNoodleItems('4 תרגיל', makeInput());

      expect(forward.some((r) => r.id === 'assign:1')).toBe(true);
      expect(reversed.some((r) => r.id === 'assign:1')).toBe(true);
      expect(forward.some((r) => r.id === 'assign:3')).toBe(true);
    });

    it('matches across title, courseName, sectionName, and hostName', () => {
      const byHostAndTitle = searchNoodleItems('lahini מיון', makeInput());
      expect(byHostAndTitle).toHaveLength(1);
      expect(byHostAndTitle[0].type).toBe('recording');
      expect(byHostAndTitle[0].id).toBe('recording:rec-abc-1');
      expect(byHostAndTitle[0].hostName).toBe('Yoav Lahini');

      const byCourseAndFile = searchNoodleItems('אלגוריתמים heaps', makeInput());
      expect(byCourseAndFile).toHaveLength(1);
      expect(byCourseAndFile[0].type).toBe('file');
      expect(byCourseAndFile[0].title).toBe('Lecture_04_Heaps.pdf');

      const bySectionAndFolder = searchNoodleItems('בחינות עבר מבחנים', makeInput());
      expect(bySectionAndFolder).toHaveLength(1);
      expect(bySectionAndFolder[0].type).toBe('folder');

      const byQuiz = searchNoodleItems('בוחן אמצע', makeInput());
      expect(byQuiz).toHaveLength(1);
      expect(byQuiz[0].type).toBe('quiz');

      const byCourseCode = searchNoodleItems('0368111801', makeInput());
      expect(byCourseCode).toHaveLength(1);
      expect(byCourseCode[0].type).toBe('course');
      expect(byCourseCode[0].courseId).toBe(101);
    });

    it('excludes hidden assignments and hidden recordings', () => {
      const hiddenAssignRes = searchNoodleItems('תרגיל מוסתר', makeInput());
      expect(hiddenAssignRes).toHaveLength(0);

      const hiddenRecRes = searchNoodleItems('הרצאה מוסתרת', makeInput());
      expect(hiddenRecRes).toHaveLength(0);
    });

    it('ranks exact/prefix title matches highest', () => {
      const syncResult = createFixtureSyncResult();
      syncResult.assignments.push(
        {
          id: 10,
          cmid: 1010,
          courseId: 101,
          courseName: 'מבוא לאלגוריתמים',
          name: 'מבחן',
          status: 'Submitted',
          deadline: null,
          opened: null,
          link: 'https://moodle.tau.ac.il/mod/assign/view.php?id=1010',
          grade: 90,
          gradeMax: 100,
          activityType: 'assign',
          uid: 'assign:10',
        },
        {
          id: 11,
          cmid: 1011,
          courseId: 101,
          courseName: 'מבוא לאלגוריתמים',
          name: 'מבחן לדוגמה',
          status: 'Submitted',
          deadline: null,
          opened: null,
          link: 'https://moodle.tau.ac.il/mod/assign/view.php?id=1011',
          grade: 90,
          gradeMax: 100,
          activityType: 'assign',
          uid: 'assign:11',
        },
        {
          id: 12,
          cmid: 1012,
          courseId: 101,
          courseName: 'מבוא לאלגוריתמים',
          name: 'הכנה לקראת מבחן',
          status: 'Submitted',
          deadline: null,
          opened: null,
          link: 'https://moodle.tau.ac.il/mod/assign/view.php?id=1012',
          grade: 90,
          gradeMax: 100,
          activityType: 'assign',
          uid: 'assign:12',
        }
      );

      const results = searchNoodleItems('מבחן', makeInput({ syncResult }));
      const ids = results.map((r) => r.id);
      expect(ids.indexOf('assign:10')).toBeLessThan(ids.indexOf('assign:11'));
      expect(ids.indexOf('assign:11')).toBeLessThan(ids.indexOf('assign:12'));
    });

    it('boosts tracked courses over untracked courses for identical titles', () => {
      const syncResult = createFixtureSyncResult();
      syncResult.assignments = [
        {
          id: 21,
          cmid: 2021,
          courseId: 202, // untracked
          courseName: 'מערכות הפעלה',
          name: 'עבודה 1',
          status: 'Submitted',
          deadline: null,
          opened: null,
          link: 'https://moodle.tau.ac.il/mod/assign/view.php?id=2021',
          grade: 100,
          gradeMax: 100,
          activityType: 'assign',
          uid: 'assign:21',
        },
        {
          id: 22,
          cmid: 2022,
          courseId: 101, // tracked
          courseName: 'מבוא לאלגוריתמים',
          name: 'עבודה 1',
          status: 'Submitted',
          deadline: null,
          opened: null,
          link: 'https://moodle.tau.ac.il/mod/assign/view.php?id=2022',
          grade: 100,
          gradeMax: 100,
          activityType: 'assign',
          uid: 'assign:22',
        },
      ];

      const results = searchNoodleItems('עבודה 1', makeInput({ syncResult, trackedCourseIds: [101] }));
      expect(results[0].id).toBe('assign:22');
      expect(results[0].score).toBeGreaterThan(results[1].score);
    });

    it('boosts upcoming unsubmitted deadlines over submitted assignments', () => {
      const syncResult = createFixtureSyncResult();
      syncResult.assignments = [
        {
          id: 31,
          cmid: 3031,
          courseId: 101,
          courseName: 'מבוא לאלגוריתמים',
          name: 'מטלה 5',
          status: 'Submitted',
          deadline: '2026-12-08T23:59:00Z',
          opened: null,
          link: 'https://moodle.tau.ac.il/mod/assign/view.php?id=3031',
          grade: 95,
          gradeMax: 100,
          activityType: 'assign',
          uid: 'assign:31',
        },
        {
          id: 32,
          cmid: 3032,
          courseId: 101,
          courseName: 'מבוא לאלגוריתמים',
          name: 'מטלה 5',
          status: 'Not submitted',
          deadline: '2026-12-08T23:59:00Z',
          opened: null,
          link: 'https://moodle.tau.ac.il/mod/assign/view.php?id=3032',
          grade: null,
          gradeMax: 100,
          activityType: 'assign',
          uid: 'assign:32',
        },
      ];

      const results = searchNoodleItems('מטלה 5', makeInput({ syncResult }));
      expect(results[0].id).toBe('assign:32');
      expect(results[0].score).toBeGreaterThan(results[1].score);
    });

    it('enforces the limit parameter', () => {
      const results = searchNoodleItems('אלגוריתמים', makeInput(), 2);
      expect(results).toHaveLength(2);
    });
  });
});
