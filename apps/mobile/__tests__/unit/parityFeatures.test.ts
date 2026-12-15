import { Colors } from '@/constants/theme';
import {
  clearUserTablesOnLogout,
  getPreference,
  loadSyncResultFromDatabase,
  pruneRecordingsByStartDate,
  removePreference,
  saveSyncResultToDatabase,
  setPreference,
} from '@/services/database';
import {
  getCachedDiscoveredPanoptoFolders,
  migrateLegacyDiscoveredPanoptoFolders,
} from '@/services/backgroundSync';
import {
  DEFAULT_MOBILE_SETTINGS,
  getLocalSettingsSnapshot,
} from '@/services/settingsSyncService';
import type { SyncResult } from '@tautracker/moodle-client';

describe('Mobile Parity Features (Coffee Overhaul, Scoped Sync & Defaults)', () => {
  it('uses overhauled Coffee theme tokens matching extension with high-contrast on* tokens', () => {
    expect(Colors.coffee.background).toBe('#15100c');
    expect(Colors.coffee.backgroundElement).toBe('#221914');
    expect(Colors.coffee.backgroundSelected).toBe('#2e231c');
    expect(Colors.coffee.primary).toBe('#e09f5a');
    expect(Colors.coffee.onPrimary).toBe('#1a120c');
    expect(Colors.coffee.secondary).toBe('#22c55e');
    expect(Colors.coffee.onSecondary).toBe('#0b2615');
    expect(Colors.coffee.warning).toBe('#fbbf24');
    expect(Colors.coffee.danger).toBe('#f87171');
    expect(Colors.coffee.onDanger).toBe('#1f0b0b');
  });

  it('defaults googleTasksListName to Noodle for new users while preserving University for legacy enabled users', () => {
    expect(DEFAULT_MOBILE_SETTINGS.googleTasksListName).toBe('Noodle');
    removePreference('google_tasks_list_name');
    setPreference('google_tasks_enabled', 'false');
    expect(getLocalSettingsSnapshot().googleTasksListName).toBe('Noodle');

    setPreference('google_tasks_enabled', 'true');
    expect(getLocalSettingsSnapshot().googleTasksListName).toBe('University');
    removePreference('google_tasks_enabled');
  });

  it('preserves unrelated tables on assignments-only and recordings-only scoped saves', () => {
    setPreference('panopto_enabled', 'true');
    const initial: SyncResult = {
      courses: [
        {
          id: 101,
          courseId: '0368111801',
          shortname: 'algo',
          fullname: 'Algorithms',
          semester: 'SemesterA',
          year: '2026',
        },
      ],
      assignments: [
        {
          id: 1,
          cmid: 1001,
          courseId: 101,
          courseName: 'Algorithms',
          name: 'HW 1',
          status: 'Not submitted',
          deadline: '2026-12-20T23:59:00Z',
          opened: null,
          link: 'https://moodle.tau.ac.il/mod/assign/view.php?id=1001',
          grade: null,
          gradeMax: 100,
          uid: 'assign:1',
        },
      ],
      files: [
        {
          id: 501,
          courseId: 101,
          courseName: 'Algorithms',
          sectionName: 'Week 1',
          fileName: 'Syllabus.pdf',
          fileUrl: 'https://moodle.tau.ac.il/pluginfile.php/1/Syllabus.pdf',
          fileSize: 1024,
          mimeType: 'application/pdf',
          timeModified: 1,
        },
      ],
      meetings: [],
      recordings: [
        {
          id: 'rec-1',
          title: 'Lecture 1',
          recordingUrl: 'https://panopto/rec-1',
          publishedDate: '2026-12-01',
          type: 'Lecture',
          courseId: 101,
          courseName: 'Algorithms',
          durationSeconds: 3600,
        },
      ],
      errors: [],
      syncedAt: '2026-12-12T10:00:00Z',
    };

    saveSyncResultToDatabase(initial, { panoptoEnabled: true, activeCourseIds: [101], scope: 'all' });

    // Assignments-only sync must keep cached files and recordings untouched
    saveSyncResultToDatabase(
      {
        courses: [],
        assignments: [
          {
            id: 2,
            cmid: 1002,
            courseId: 101,
            courseName: 'Algorithms',
            name: 'HW 2',
            status: 'Not submitted',
            deadline: '2026-12-25T23:59:00Z',
            opened: null,
            link: 'https://moodle.tau.ac.il/mod/assign/view.php?id=1002',
            grade: null,
            gradeMax: 100,
            uid: 'assign:2',
          },
        ],
        files: [],
        meetings: [],
        recordings: [],
        errors: [],
        syncedAt: '2026-12-12T11:00:00Z',
      },
      { panoptoEnabled: true, activeCourseIds: [101], scope: 'assignments' }
    );

    const afterAssignments = loadSyncResultFromDatabase();
    expect(afterAssignments.assignments.map((a) => a.name)).toEqual(['HW 2']);
    expect(afterAssignments.files).toHaveLength(1);
    expect(afterAssignments.recordings).toHaveLength(1);

    // Recordings-only sync must keep cached assignments and files untouched
    saveSyncResultToDatabase(
      {
        courses: [],
        assignments: [],
        files: [],
        meetings: [],
        recordings: [
          {
            id: 'rec-2',
            title: 'Lecture 2',
            recordingUrl: 'https://panopto/rec-2',
            publishedDate: '2026-12-08',
            type: 'Lecture',
            courseId: 101,
            courseName: 'Algorithms',
            durationSeconds: 2700,
          },
        ],
        errors: [],
        syncedAt: '2026-12-12T12:00:00Z',
      },
      { panoptoEnabled: true, activeCourseIds: [101], scope: 'recordings' }
    );

    const afterRecordings = loadSyncResultFromDatabase();
    expect((afterRecordings.recordings || []).map((r) => r.id)).toEqual(['rec-2']);
    expect(afterRecordings.assignments.map((a) => a.name)).toEqual(['HW 2']);
    expect(afterRecordings.files).toHaveLength(1);
  });

  it('persists fresh gradeSummaries on assignments scope and prunes cached recordings on cutoff narrowing', () => {
    saveSyncResultToDatabase(
      {
        courses: [],
        assignments: [],
        files: [],
        meetings: [],
        recordings: [
          {
            id: 'old-rec',
            title: 'Old Lecture',
            recordingUrl: 'https://panopto/old',
            publishedDate: '2026-10-01',
            type: 'Lecture',
            courseId: 101,
            courseName: 'Algorithms',
          },
          {
            id: 'new-rec',
            title: 'New Lecture',
            recordingUrl: 'https://panopto/new',
            publishedDate: '2026-12-10',
            type: 'Lecture',
            courseId: 101,
            courseName: 'Algorithms',
          },
        ],
        gradeSummaries: {
          101: {
            courseId: 101,
            courseTotalFormatted: '95.00',
            courseTotalRaw: 95,
            courseTotalMax: 100,
            hasCourseTotal: true,
            items: [],
          },
        },
        errors: [],
        syncedAt: '2026-12-12T13:00:00Z',
      },
      { panoptoEnabled: true, activeCourseIds: [101], syncedCourseIds: [101], scope: 'all' }
    );

    // Update grade summary via assignments-only sync
    saveSyncResultToDatabase(
      {
        courses: [],
        assignments: [],
        files: [],
        meetings: [],
        recordings: [],
        gradeSummaries: {
          101: {
            courseId: 101,
            courseTotalFormatted: '98.00',
            courseTotalRaw: 98,
            courseTotalMax: 100,
            hasCourseTotal: true,
            items: [],
          },
        },
        errors: [],
        syncedAt: '2026-12-12T14:00:00Z',
      },
      { panoptoEnabled: true, activeCourseIds: [101], syncedCourseIds: [101], scope: 'assignments' }
    );

    const afterGrades = loadSyncResultFromDatabase();
    expect(afterGrades.gradeSummaries?.[101]?.courseTotalRaw).toBe(98);

    // Narrow cutoff date and verify pre-cutoff recordings are removed immediately
    const removed = pruneRecordingsByStartDate('2026-12-01');
    expect(removed).toBe(1);
    expect((loadSyncResultFromDatabase().recordings || []).map((r) => r.id)).toEqual(['new-rec']);
  });

  it('migrates untimestamped legacy courses_panopto_map entries to discovered cache while preserving timestamped manual overrides', () => {
    removePreference('panopto_discovered_cache_migrated_v1');
    removePreference('discovered_panopto_folders_cache');
    removePreference('courses_panopto_map');
    removePreference('settings_timestamps');

    // Case 1: legacy v4.2.4 auto-discovered map (no coursesPanoptoMap timestamp)
    setPreference(
      'courses_panopto_map',
      JSON.stringify({ 101: '11111111-2222-3333-4444-555555555555', bad: 'ignored', 102: '  ' })
    );
    setPreference('settings_timestamps', JSON.stringify({ theme: 123456 }));

    expect(migrateLegacyDiscoveredPanoptoFolders()).toBe(true);
    expect(getCachedDiscoveredPanoptoFolders()).toEqual({
      101: '11111111-2222-3333-4444-555555555555',
    });
    expect(getPreference('courses_panopto_map')).toBe('{}');
    expect(getLocalSettingsSnapshot().coursesPanoptoMap).toEqual({});
    expect(getPreference('panopto_discovered_cache_migrated_v1')).toBe('true');

    // Second invocation is a no-op once migration flag is set
    setPreference('courses_panopto_map', JSON.stringify({ 103: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee' }));
    expect(migrateLegacyDiscoveredPanoptoFolders()).toBe(false);
    expect(getLocalSettingsSnapshot().coursesPanoptoMap).toEqual({
      103: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',
    });

    // Case 2: timestamped manual override is preserved and not moved to discovered cache
    removePreference('panopto_discovered_cache_migrated_v1');
    removePreference('discovered_panopto_folders_cache');
    setPreference('courses_panopto_map', JSON.stringify({ 201: 'ffffffff-1111-2222-3333-444444444444' }));
    setPreference('settings_timestamps', JSON.stringify({ coursesPanoptoMap: 1700000000000 }));

    expect(migrateLegacyDiscoveredPanoptoFolders()).toBe(false);
    expect(getCachedDiscoveredPanoptoFolders()).toEqual({});
    expect(getLocalSettingsSnapshot().coursesPanoptoMap).toEqual({
      201: 'ffffffff-1111-2222-3333-444444444444',
    });
    expect(getPreference('panopto_discovered_cache_migrated_v1')).toBe('true');
  });

  it('does not delete cached meetings, announcements, or files for empty syncedCourseIds while still pruning ghost assignments and recordings', () => {
    clearUserTablesOnLogout();
    setPreference('panopto_enabled', 'true');

    saveSyncResultToDatabase(
      {
        courses: [
          {
            id: 101,
            courseId: '0368111801',
            shortname: 'algo',
            fullname: 'Algorithms',
            semester: 'SemesterA',
            year: '2026',
          },
        ],
        assignments: [
          {
            id: 10,
            cmid: 2010,
            courseId: 101,
            courseName: 'Algorithms',
            name: 'Ghost HW',
            status: 'Not submitted',
            deadline: '2026-12-20T23:59:00Z',
            opened: null,
            link: 'https://moodle.tau.ac.il/mod/assign/view.php?id=2010',
            grade: null,
            gradeMax: 100,
            uid: 'assign:10',
          },
        ],
        files: [
          {
            id: 601,
            courseId: 101,
            courseName: 'Algorithms',
            sectionName: 'Week 1',
            fileName: 'Notes.pdf',
            fileUrl: 'https://moodle.tau.ac.il/pluginfile.php/101/Notes.pdf',
            fileSize: 2048,
            mimeType: 'application/pdf',
            timeModified: 1,
          },
        ],
        meetings: [
          {
            courseId: 101,
            courseName: 'Algorithms',
            title: 'Lecture Zoom',
            meetingUrl: 'https://tau-ac-il.zoom.us/j/123456',
            sectionName: 'General',
          },
        ],
        announcements: [
          {
            id: 701,
            courseId: 101,
            name: 'Course Announcements',
            moodleUrl: 'https://moodle.tau.ac.il/mod/forum/view.php?id=701',
          },
        ],
        recordings: [
          {
            id: 'ghost-rec',
            title: 'Ghost Recording',
            recordingUrl: 'https://panopto/ghost',
            publishedDate: '2026-12-02',
            type: 'Lecture',
            courseId: 101,
            courseName: 'Algorithms',
          },
        ],
        errors: [],
        syncedAt: '2026-12-12T10:00:00Z',
      },
      { panoptoEnabled: true, activeCourseIds: [101], syncedCourseIds: [101], scope: 'all' }
    );

    // Subsequent sync returns empty payload for course 101 while passing syncedCourseIds: [101]
    saveSyncResultToDatabase(
      {
        courses: [],
        assignments: [],
        files: [],
        meetings: [],
        sections: [],
        folders: [],
        links: [],
        announcements: [],
        recordings: [],
        errors: [],
        syncedAt: '2026-12-12T11:00:00Z',
      },
      { panoptoEnabled: true, activeCourseIds: [101], syncedCourseIds: [101], scope: 'all' }
    );

    const afterEmptySync = loadSyncResultFromDatabase();
    expect(afterEmptySync.files).toHaveLength(1);
    expect(afterEmptySync.meetings).toHaveLength(1);
    expect(afterEmptySync.announcements).toHaveLength(1);
    expect(afterEmptySync.assignments).toHaveLength(0);
    expect(afterEmptySync.recordings).toHaveLength(0);

    // Error guards: when course 101 is present in result.courses but Zoom/forum errors occurred, preserve meetings/announcements
    saveSyncResultToDatabase(
      {
        courses: [
          {
            id: 101,
            courseId: '0368111801',
            shortname: 'algo',
            fullname: 'Algorithms',
            semester: 'SemesterA',
            year: '2026',
          },
        ],
        assignments: [],
        files: [],
        meetings: [],
        announcements: [],
        recordings: [],
        errors: [
          { context: 'SSO Login for Zoom/Panopto Scraping', message: 'Network timeout' },
          { context: 'Fetching forum announcements for course 101', message: 'Timeout' },
        ],
        syncedAt: '2026-12-12T12:00:00Z',
      },
      { panoptoEnabled: true, activeCourseIds: [101], syncedCourseIds: [101], scope: 'all' }
    );

    const afterErroredSync = loadSyncResultFromDatabase();
    expect(afterErroredSync.meetings).toHaveLength(1);
    expect(afterErroredSync.announcements).toHaveLength(1);
  });
});
