import { describe, it, expect, beforeEach } from '@jest/globals';
import type { SyncResult } from '@tautracker/moodle-client';
import {
  getLastSeenSnapshot,
  setLastSeenSnapshot,
} from '../src/shared/storage.js';
import {
  buildSyncSnapshot,
  computeWhatsNewDiff,
  getCourseFileSignature,
  mergeNewCoursesIntoSnapshot,
  mergeSyncSnapshots,
} from '../src/shared/whatsNew.js';
import { resetAllExtensionMocks } from './__mocks__/webextensionPolyfill.js';

function createBaseSyncResult(): SyncResult {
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
    ],
    assignments: [
      {
        id: 1,
        cmid: 1001,
        courseId: 101,
        courseName: 'מבוא לאלגוריתמים',
        name: 'תרגיל 1',
        status: 'Submitted',
        deadline: '2026-11-15T23:59:00Z',
        opened: null,
        link: 'https://moodle.tau.ac.il/mod/assign/view.php?id=1001',
        grade: 90,
        gradeMax: 100,
        activityType: 'assign',
        uid: 'assign:1',
      },
      {
        id: 2,
        cmid: 1002,
        courseId: 101,
        courseName: 'מבוא לאלגוריתמים',
        name: 'תרגיל 2',
        status: 'Not submitted',
        deadline: '2026-12-10T23:59:00Z',
        opened: null,
        link: 'https://moodle.tau.ac.il/mod/assign/view.php?id=1002',
        grade: null,
        gradeMax: 100,
        activityType: 'assign',
        uid: 'assign:2',
      },
    ],
    gradeSummaries: {
      101: {
        courseId: 101,
        courseTotalFormatted: '90',
        courseTotalRaw: 90,
        courseTotalMax: 100,
        hasCourseTotal: true,
        items: [
          {
            // Same cmid as assign:1 — must NOT double-count
            cmid: 1001,
            itemName: 'תרגיל 1',
            itemType: 'mod',
            itemModule: 'assign',
            gradeFormatted: '90',
            gradeRaw: 90,
            gradeMax: 100,
          },
          {
            // Standalone exam gradebook item (no cmid)
            cmid: null,
            itemName: 'מבחן מועד א',
            itemType: 'manual',
            itemModule: '',
            gradeFormatted: '-',
            gradeRaw: null,
            gradeMax: 100,
          },
        ],
      },
    },
    files: [
      {
        id: 301,
        fileName: 'Lecture_01.pdf',
        fileUrl: 'https://moodle.tau.ac.il/webservice/pluginfile.php/1/Lecture_01.pdf?token=abc',
        fileSize: 50000,
        mimeType: 'application/pdf',
        sectionName: 'הרצאות',
        timeModified: 1700000000,
        courseId: 101,
        courseName: 'מבוא לאלגוריתמים',
      },
    ],
    recordings: [
      {
        id: 'rec-1',
        title: 'הרצאה 1',
        recordingUrl: 'https://tau.cloud.panopto.eu/Panopto/Pages/Viewer.aspx?id=rec-1',
        publishedDate: '2026-11-01',
        type: 'Lecture',
        courseId: 101,
        courseName: 'מבוא לאלגוריתמים',
      },
    ],
    meetings: [],
    errors: [],
    syncedAt: '2026-12-01T10:00:00Z',
  };
}

describe('whatsNew', () => {
  beforeEach(() => {
    resetAllExtensionMocks();
  });

  it('buildSyncSnapshot captures compact grades, files (token-stripped), recordings, and deadlines without double-counting', () => {
    const syncResult = createBaseSyncResult();
    const snapshot = buildSyncSnapshot(syncResult);

    expect(snapshot.capturedAt).toBe('2026-12-01T10:00:00Z');
    expect(snapshot.courseIds).toEqual([101]);
    // Only assign:1 has a grade; gradeSummary item with cmid 1001 is deduplicated
    expect(snapshot.grades).toEqual({ 'assign:1': 90 });
    expect(snapshot.files).toEqual([
      '101:https://moodle.tau.ac.il/pluginfile.php/1/Lecture_01.pdf',
    ]);
    expect(snapshot.recordings).toEqual(['rec-1']);
    expect(snapshot.deadlines).toEqual({
      'assign:1': '2026-11-15T23:59:00Z',
      'assign:2': '2026-12-10T23:59:00Z',
    });
  });

  it('computeWhatsNewDiff returns null on first sync (prevSnapshot === null)', () => {
    const current = createBaseSyncResult();
    expect(computeWhatsNewDiff(null, current)).toBeNull();
  });

  it('computeWhatsNewDiff returns null when nothing changed (ignoring token rotation and equivalent ISO timestamps)', () => {
    const prev = createBaseSyncResult();
    const snapshot = buildSyncSnapshot(prev);

    const next = createBaseSyncResult();
    next.files[0].fileUrl =
      'https://moodle.tau.ac.il/webservice/pluginfile.php/1/Lecture_01.pdf?token=rotated_token_xyz';
    next.assignments[1].deadline = '2026-12-10T23:59:00.000+00:00';

    expect(getCourseFileSignature(prev.files[0])).toBe(getCourseFileSignature(next.files[0]));
    expect(computeWhatsNewDiff(snapshot, next)).toBeNull();
  });

  it('detects new grades, updated grades, new files, new recordings, and deadline changes', () => {
    const prev = createBaseSyncResult();
    const snapshot = buildSyncSnapshot(prev);

    const next = createBaseSyncResult();
    // 1. New grade on assign:2 + standalone exam grade published
    next.assignments[1].grade = 98;
    next.gradeSummaries![101].items[1].gradeRaw = 87;
    next.gradeSummaries![101].items[1].gradeFormatted = '87';

    // 2. Updated grade on assign:1 (appeal succeeded!)
    next.assignments[0].grade = 95;

    // 3. New file uploaded
    next.files.push({
      id: 302,
      fileName: 'Lecture_02.pdf',
      fileUrl: 'https://moodle.tau.ac.il/webservice/pluginfile.php/1/Lecture_02.pdf',
      fileSize: 60000,
      mimeType: 'application/pdf',
      sectionName: 'הרצאות',
      timeModified: 1700100000,
      courseId: 101,
      courseName: 'מבוא לאלגוריתמים',
    });

    // 4. New Panopto recording
    next.recordings!.push({
      id: 'rec-2',
      title: 'הרצאה 2',
      recordingUrl: 'https://tau.cloud.panopto.eu/Panopto/Pages/Viewer.aspx?id=rec-2',
      publishedDate: '2026-12-03',
      type: 'Lecture',
      courseId: 101,
      courseName: 'מבוא לאלגוריתמים',
    });

    // 5. Deadline extended on assign:2
    next.assignments[1].deadline = '2026-12-14T23:59:00Z';

    // 6. Brand-new assignment added (should NOT be reported as a deadlineChange)
    next.assignments.push({
      id: 3,
      cmid: 1003,
      courseId: 101,
      courseName: 'מבוא לאלגוריתמים',
      name: 'תרגיל 3',
      status: 'Not submitted',
      deadline: '2026-12-20T23:59:00Z',
      opened: null,
      link: 'https://moodle.tau.ac.il/mod/assign/view.php?id=1003',
      grade: null,
      gradeMax: 100,
      activityType: 'assign',
      uid: 'assign:3',
    });

    const diff = computeWhatsNewDiff(snapshot, next);
    expect(diff).not.toBeNull();
    expect(diff!.newGrades).toHaveLength(3);
    expect(diff!.newGrades.find((g) => g.key === 'assign:1')).toMatchObject({
      gradeRaw: 95,
      prevGradeRaw: 90,
    });
    expect(diff!.newGrades.find((g) => g.key === 'assign:2')).toMatchObject({
      gradeRaw: 98,
      prevGradeRaw: null,
    });
    expect(diff!.newGrades.find((g) => g.key === 'grade:101:מבחן מועד א')).toMatchObject({
      gradeRaw: 87,
      prevGradeRaw: null,
    });

    expect(diff!.newFiles).toHaveLength(1);
    expect(diff!.newFiles[0].fileName).toBe('Lecture_02.pdf');

    expect(diff!.newRecordings).toHaveLength(1);
    expect(diff!.newRecordings[0].id).toBe('rec-2');

    expect(diff!.deadlineChanges).toHaveLength(1);
    expect(diff!.deadlineChanges[0]).toMatchObject({
      uid: 'assign:2',
      previousDeadline: '2026-12-10T23:59:00Z',
      newDeadline: '2026-12-14T23:59:00Z',
    });

    expect(diff!.totalCount).toBe(6);
  });

  it('persists and clears LastSeenSnapshot via storage helpers', async () => {
    expect(await getLastSeenSnapshot()).toBeNull();

    const snapshot = buildSyncSnapshot(createBaseSyncResult());
    await setLastSeenSnapshot(snapshot);
    expect(await getLastSeenSnapshot()).toEqual(snapshot);

    await setLastSeenSnapshot(null);
    expect(await getLastSeenSnapshot()).toBeNull();
  });

  it('ignores URL format drift (/webservice/pluginfile.php vs /pluginfile.php, content revision bumps, legacy snapshots) and numeric/string grade equivalence', () => {
    const prev = createBaseSyncResult();
    prev.files[0].fileUrl =
      'https://moodle.tau.ac.il/webservice/pluginfile.php/123/mod_resource/content/1/Lecture%2001.pdf?token=old';
    // Simulate a legacy stored snapshot (pre-normalization) without courseIds
    const legacySnapshot = {
      capturedAt: prev.syncedAt,
      grades: { 'assign:1': '90.00' },
      files: [
        '101:https://moodle.tau.ac.il/webservice/pluginfile.php/123/mod_resource/content/1/Lecture%2001.pdf',
      ],
      recordings: ['REC-1'],
      deadlines: {
        'assign:1': '2026-11-15T23:59:00Z',
        'assign:2': '2026-12-10T23:59:00Z',
      },
    };

    const next = createBaseSyncResult();
    next.files[0].fileUrl =
      'https://moodle.tau.ac.il/pluginfile.php/123/mod_resource/content/4/Lecture 01.pdf?forcedownload=1';
    next.assignments[0].grade = 90;
    next.recordings![0].id = 'rec-1';

    expect(computeWhatsNewDiff(legacySnapshot, next)).toBeNull();
  });

  it('does not report existing content from a newly tracked course as "new"', () => {
    const prev = createBaseSyncResult();
    const snapshot = buildSyncSnapshot(prev);

    const next = createBaseSyncResult();
    next.courses!.push({
      id: 202,
      courseId: '0368200001',
      shortname: '0368200001-2026a',
      fullname: 'מבני נתונים',
      semester: 'SemesterA',
      year: '2026',
    });
    next.files.push({
      id: 901,
      fileName: 'Syllabus.pdf',
      fileUrl: 'https://moodle.tau.ac.il/pluginfile.php/9/Syllabus.pdf',
      fileSize: 10000,
      mimeType: 'application/pdf',
      sectionName: 'כללי',
      timeModified: 1700000000,
      courseId: 202,
      courseName: 'מבני נתונים',
    });
    next.recordings!.push({
      id: 'rec-202-1',
      title: 'הרצאה 1',
      recordingUrl: 'https://tau.cloud.panopto.eu/Panopto/Pages/Viewer.aspx?id=rec-202-1',
      publishedDate: '2026-10-20',
      type: 'Lecture',
      courseId: 202,
      courseName: 'מבני נתונים',
    });

    expect(computeWhatsNewDiff(snapshot, next)).toBeNull();
  });

  it('mergeSyncSnapshots preserves previously seen items across transient sync drops (no false positives on recovery)', () => {
    const initial = createBaseSyncResult();
    const snap1 = buildSyncSnapshot(initial);

    // Transient failure: Panopto recordings temporarily empty on a degraded sync
    const degraded = createBaseSyncResult();
    degraded.recordings = [];
    const mergedAfterDegraded = mergeSyncSnapshots(snap1, degraded);

    // Recovery: Panopto comes back with the same recording
    const recovered = createBaseSyncResult();
    expect(computeWhatsNewDiff(mergedAfterDegraded, recovered)).toBeNull();
  });

  it('mergeSyncSnapshots with categories only acknowledges the chosen category', () => {
    const prev = createBaseSyncResult();
    const snap = buildSyncSnapshot(prev);

    const next = createBaseSyncResult();
    next.assignments[1].grade = 96;
    next.files.push({
      id: 302,
      fileName: 'Lecture_02.pdf',
      fileUrl: 'https://moodle.tau.ac.il/pluginfile.php/1/Lecture_02.pdf',
      fileSize: 60000,
      mimeType: 'application/pdf',
      sectionName: 'הרצאות',
      timeModified: 1700100000,
      courseId: 101,
      courseName: 'מבוא לאלגוריתמים',
    });

    const afterFilesAck = mergeSyncSnapshots(snap, next, { files: true });
    const remainingDiff = computeWhatsNewDiff(afterFilesAck, next);
    expect(remainingDiff).not.toBeNull();
    expect(remainingDiff!.newFiles).toHaveLength(0);
    expect(remainingDiff!.newGrades).toHaveLength(1);
  });

  it('skips course and category gradebook total items in extractPublishedGrades so totals are not double/triple-counted', () => {
    const prev = createBaseSyncResult();
    prev.gradeSummaries![101].items.push(
      {
        cmid: null,
        itemName: 'קטגוריית תרגילים',
        itemType: 'category',
        itemModule: '',
        gradeFormatted: '90',
        gradeRaw: 90,
        gradeMax: 100,
      },
      {
        cmid: null,
        itemName: 'ציון סופי בקורס',
        itemType: 'course',
        itemModule: '',
        gradeFormatted: '90',
        gradeRaw: 90,
        gradeMax: 100,
      }
    );

    const snapshot = buildSyncSnapshot(prev);
    expect(snapshot.grades).toEqual({ 'assign:1': 90 });

    const next = createBaseSyncResult();
    next.assignments[1].grade = 100;
    next.gradeSummaries![101].items.push(
      {
        cmid: null,
        itemName: 'קטגוריית תרגילים',
        itemType: 'category',
        itemModule: '',
        gradeFormatted: '95',
        gradeRaw: 95,
        gradeMax: 100,
      },
      {
        cmid: null,
        itemName: 'ציון סופי בקורס',
        itemType: 'course',
        itemModule: '',
        gradeFormatted: '95',
        gradeRaw: 95,
        gradeMax: 100,
      }
    );

    const diff = computeWhatsNewDiff(snapshot, next);
    expect(diff).not.toBeNull();
    expect(diff!.newGrades).toHaveLength(1);
    expect(diff!.newGrades[0].key).toBe('assign:2');
  });

  it('mergeNewCoursesIntoSnapshot baselines newly added courses without swallowing existing course diffs and tracks subsequent changes', () => {
    const prev = createBaseSyncResult();
    const snap1 = buildSyncSnapshot(prev);

    const syncWithNewCourse = createBaseSyncResult();
    // Existing course 101 has a new file (must still be reported!)
    syncWithNewCourse.files.push({
      id: 302,
      fileName: 'Lecture_02.pdf',
      fileUrl: 'https://moodle.tau.ac.il/pluginfile.php/1/Lecture_02.pdf',
      fileSize: 60000,
      mimeType: 'application/pdf',
      sectionName: 'הרצאות',
      timeModified: 1700100000,
      courseId: 101,
      courseName: 'מבוא לאלגוריתמים',
    });
    // Newly added course 202 already has an initial file & recording
    syncWithNewCourse.courses!.push({
      id: 202,
      courseId: '0368200001',
      shortname: '0368200001-2026a',
      fullname: 'מבני נתונים',
      semester: 'SemesterA',
      year: '2026',
    });
    syncWithNewCourse.files.push({
      id: 901,
      fileName: 'Syllabus.pdf',
      fileUrl: 'https://moodle.tau.ac.il/pluginfile.php/9/Syllabus.pdf',
      fileSize: 10000,
      mimeType: 'application/pdf',
      sectionName: 'כללי',
      timeModified: 1700000000,
      courseId: 202,
      courseName: 'מבני נתונים',
    });

    const baselined = mergeNewCoursesIntoSnapshot(snap1, syncWithNewCourse);
    expect(baselined).not.toBeNull();
    expect(baselined!.courseIds).toEqual([101, 202]);

    // Course 101's new file is still reported; course 202's initial Syllabus.pdf is baselined
    const diff1 = computeWhatsNewDiff(baselined, syncWithNewCourse);
    expect(diff1).not.toBeNull();
    expect(diff1!.newFiles.map((f) => f.fileName)).toEqual(['Lecture_02.pdf']);

    // Now course 202 gets a genuinely new file on the next sync — it IS tracked!
    const nextSync = structuredClone(syncWithNewCourse);
    nextSync.files.push({
      id: 902,
      fileName: 'HW1.pdf',
      fileUrl: 'https://moodle.tau.ac.il/pluginfile.php/9/HW1.pdf',
      fileSize: 20000,
      mimeType: 'application/pdf',
      sectionName: 'תרגילים',
      timeModified: 1700200000,
      courseId: 202,
      courseName: 'מבני נתונים',
    });
    const diff2 = computeWhatsNewDiff(baselined, nextSync);
    expect(diff2).not.toBeNull();
    expect(diff2!.newFiles.map((f) => f.fileName)).toEqual(['Lecture_02.pdf', 'HW1.pdf']);

    // Calling again with no new courses returns null
    expect(mergeNewCoursesIntoSnapshot(baselined, nextSync)).toBeNull();
  });
});
