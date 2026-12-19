import type { GroupedCoursesResult, SyncResult } from '@tautracker/moodle-client';

const mockPrefs = new Map<string, string>();
let mockStoredToken: string | null = 'mock-token';
let mockSyncFn: ((localShared: any) => Promise<any>) | null = null;

jest.mock('@tautracker/moodle-client', () => {
  const actual = jest.requireActual('@tautracker/moodle-client');
  return {
    ...actual,
    SettingsSyncManager: jest.fn().mockImplementation(() => ({
      sync: (localShared: any) => (mockSyncFn ? mockSyncFn(localShared) : Promise.resolve(localShared)),
    })),
  };
});

jest.mock('@/services/auth', () => ({
  getStoredToken: jest.fn(async () => mockStoredToken),
  saveToken: jest.fn(async (tok: string | null) => {
    mockStoredToken = tok;
  }),
  getStoredSesskey: jest.fn(async () => null),
}));

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn(), replace: jest.fn(), back: jest.fn() }),
  usePathname: () => '/',
  useLocalSearchParams: () => ({}),
  useSegments: () => [],
  useFocusEffect: jest.fn(),
}));

jest.mock('expo-sqlite', () => ({
  openDatabaseSync: () => {
    throw new Error('use memory fallback in unit test');
  },
}));

import {
  clearUserTablesOnLogout,
  getAssignments,
  loadSyncResultFromDatabase,
  removePreference,
  saveSyncResultToDatabase,
  saveTrackedCourses,
  setPreference,
  getPreference,
} from '@/services/database';
import {
  applyLocalSettingsPatch,
  getLocalSettingsSnapshot,
  performSettingsSync,
} from '@/services/settingsSyncService';
import { buildTrackedUnifiedCourses, getDeadlineSortBucket } from '@/components/TrackedCoursesSection';

describe('Mobile Assignment Visibility Safety', () => {
  beforeEach(() => {
    mockPrefs.clear();
    mockStoredToken = 'mock-token';
    mockSyncFn = null;
    clearUserTablesOnLogout();
    removePreference('hidden_assignments');
    removePreference('settings_timestamps');
    removePreference('tracked_course_ids');
  });

  it('saveSyncResultToDatabase preserves cached assignments when result.errors reports assignment/quiz fetch failure', () => {
    saveTrackedCourses([{ moodle_id: 101, name: 'Algorithms', color: '#3b82f6', is_active: true }]);

    const initialSync: SyncResult = {
      courses: [{ id: 101, courseId: '0368', shortname: 'C1', fullname: 'Algorithms', semester: 'SemesterA', year: '2026' }],
      assignments: [
        {
          id: 501,
          cmid: 1501,
          uid: 'assign:501',
          activityType: 'assign',
          courseId: 101,
          courseName: 'Algorithms',
          name: 'HW 1',
          status: 'Assigned',
          deadline: '2026-12-10T10:00:00Z',
          opened: null,
          link: 'https://moodle.tau.ac.il/mod/assign/view.php?id=1501',
          grade: null,
          gradeMax: null,
        },
      ],
      files: [],
      meetings: [],
      recordings: [],
      errors: [],
      syncedAt: '2026-12-01T10:00:00Z',
    };
    saveSyncResultToDatabase(initialSync, { activeCourseIds: [101] });
    expect(getAssignments(101)).toHaveLength(1);

    // Next sync fails to fetch assignments for course 101 while courses/grades still populate syncedCourseIds
    const failedAssignSync: SyncResult = {
      courses: [{ id: 101, courseId: '0368', shortname: 'C1', fullname: 'Algorithms', semester: 'SemesterA', year: '2026' }],
      assignments: [],
      files: [],
      meetings: [],
      recordings: [],
      errors: [{ context: 'Processing assignments', message: 'Timeout' }],
      syncedAt: '2026-12-01T11:00:00Z',
    };
    saveSyncResultToDatabase(failedAssignSync, { activeCourseIds: [101] });

    expect(getAssignments(101)).toHaveLength(1);
    expect(getAssignments(101)[0].name).toBe('HW 1');
  });

  it('performSettingsSync does NOT overwrite local hiddenAssignments modified while a sync is in flight', async () => {
    setPreference('hidden_assignments', JSON.stringify(['assign:10']));
    setPreference('settings_timestamps', JSON.stringify({ hiddenAssignments: 1000 }));

    let resolveInFlight!: (val: any) => void;
    let syncCallCount = 0;

    mockSyncFn = (localShared: any) => {
      syncCallCount++;
      if (syncCallCount === 1) {
        return new Promise((resolve) => {
          resolveInFlight = () =>
            resolve({
              ...localShared,
              hiddenAssignments: { value: ['assign:10'], updatedAt: 1000, deviceId: 'mobile-app' },
            });
        });
      }
      return Promise.resolve(localShared);
    };

    // Start first settings sync
    const p1 = performSettingsSync('mock-token', { force: true });

    // User unhides assign:10 (and hides nothing else) while sync is in flight
    await new Promise((r) => setTimeout(r, 10));
    applyLocalSettingsPatch({ hiddenAssignments: [] }, false);
    const tsAfterLocalEdit = JSON.parse(getPreference('settings_timestamps') || '{}');
    tsAfterLocalEdit.hiddenAssignments = Date.now() + 5000;
    setPreference('settings_timestamps', JSON.stringify(tsAfterLocalEdit));

    // Trigger concurrent pushLocal while first sync is still in flight
    const p2 = performSettingsSync('mock-token', { pushLocal: true });

    // Resolve first (stale) sync
    resolveInFlight(undefined);
    await Promise.all([p1, p2]);
    // Allow follow-up push microtasks to settle
    await new Promise((r) => setTimeout(r, 20));

    expect(getLocalSettingsSnapshot().hiddenAssignments).toEqual([]);
    expect(syncCallCount).toBeGreaterThanOrEqual(2);
  });

  it('buildTrackedUnifiedCourses keeps all subCourses when parent unified course ID is tracked', () => {
    const grouped: GroupedCoursesResult = {
      academicCourses: [
        {
          id: 100,
          courseCode: '03681111',
          fullname: 'Course',
          shortname: 'C100',
          semester: 'SemesterA',
          year: '2026',
          subCourses: [
            { courseId: 100, groupId: '01', shortname: 'C100', fullname: 'Course 01', isParentPortal: true },
            { courseId: 101, groupId: '02', shortname: 'C101', fullname: 'Course 02', isParentPortal: false },
          ],
        },
      ],
      administrativeUmbrella: null,
    };

    const emptySync: SyncResult = {
      assignments: [],
      files: [],
      meetings: [],
      recordings: [],
      errors: [],
      syncedAt: '2026-12-01T10:00:00Z',
    };

    // Only parent ID 100 is in trackedCourseIds (e.g. synced from settings)
    const built = buildTrackedUnifiedCourses([100], grouped, emptySync, [], {});
    expect(built).toHaveLength(1);
    expect(built[0].subCourses.map((s) => s.courseId)).toEqual([100, 101]);
  });

  it('deduplicates Zoom meetings on hasMeetingError, preserves cross-scope errors, and keeps grace-period tasks urgent', () => {
    saveTrackedCourses([{ moodle_id: 101, name: 'Algorithms', color: '#4f46e5', is_active: true }]);
    saveSyncResultToDatabase(
      {
        courses: [{ id: 101, courseId: '03681111', shortname: 'Algo', fullname: 'Algorithms', semester: 'SemesterA', year: '2026' }],
        assignments: [],
        files: [],
        meetings: [
          {
            title: 'Lecture Zoom',
            meetingUrl: 'https://tau-ac-il.zoom.us/j/123456789',
            sectionName: 'Zoom',
            courseId: 101,
            courseName: 'Algorithms',
            meetingNumber: '123456789',
          },
        ],
        recordings: [],
        errors: [{ context: 'Panopto Authentication', message: 'Panopto sign-in required to load course recordings.' }],
        syncedAt: '2026-12-19T10:00:00.000Z',
      },
      { activeCourseIds: [101], syncedCourseIds: [101], scope: 'all', panoptoEnabled: true }
    );

    saveSyncResultToDatabase(
      {
        courses: [{ id: 101, courseId: '03681111', shortname: 'Algo', fullname: 'Algorithms', semester: 'SemesterA', year: '2026' }],
        assignments: [],
        files: [],
        meetings: [
          {
            title: 'Lecture Zoom',
            meetingUrl: 'https://tau-ac-il.zoom.us/j/123456789',
            sectionName: 'Zoom',
            courseId: 101,
            courseName: 'Algorithms',
            meetingNumber: '123456789',
          },
        ],
        recordings: [],
        errors: [
          { context: 'Scraping Zoom meetings for 101', message: 'timeout' },
          { context: 'Panopto Authentication', message: 'Panopto sign-in required to load course recordings.' },
        ],
        syncedAt: '2026-12-19T10:05:00.000Z',
      },
      { activeCourseIds: [101], syncedCourseIds: [101], scope: 'all', panoptoEnabled: true }
    );

    const afterZoomErr = loadSyncResultFromDatabase();
    expect(afterZoomErr.meetings).toHaveLength(1);

    saveSyncResultToDatabase(
      {
        assignments: [],
        files: [],
        meetings: [],
        errors: [],
        syncedAt: '2026-12-19T10:06:00.000Z',
      },
      { activeCourseIds: [101], syncedCourseIds: [101], scope: 'assignments', panoptoEnabled: true }
    );
    const afterAssignScope = loadSyncResultFromDatabase();
    expect(afterAssignScope.errors?.some((e) => e.context === 'Panopto Authentication')).toBe(true);

    const nowMs = new Date('2026-12-19T12:00:00.000Z').getTime();
    expect(
      getDeadlineSortBucket('2026-12-19T11:00:00.000Z', nowMs, '2026-12-20T12:00:00.000Z').bucket
    ).toBe(0);
    expect(
      getDeadlineSortBucket('2026-12-19T11:00:00.000Z', nowMs, null).bucket
    ).toBe(2);
  });
});
