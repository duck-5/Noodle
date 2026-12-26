import * as RN from 'react-native';
import type { Assignment } from '@tautracker/moodle-client';

declare const __dirname: string;
// eslint-disable-next-line @typescript-eslint/no-require-imports
const nodeFs = require('fs') as { readFileSync: (p: string, enc: string) => string };
// eslint-disable-next-line @typescript-eslint/no-require-imports
const nodePath = require('path') as { resolve: (...parts: string[]) => string };

const mockPrefs = new Map<string, string>();
const mockScheduledNotifications: { identifier?: string; content: any; trigger: any }[] = [];

const mockCancelAll = jest.fn(async () => {
  mockScheduledNotifications.length = 0;
});
const mockGetAllScheduled = jest.fn(async () =>
  mockScheduledNotifications.map((n) => ({
    identifier: n.identifier || 'notif-id',
    content: n.content,
    trigger: n.trigger,
  }))
);
const mockCancelScheduled = jest.fn(async (id: string) => {
  for (let i = mockScheduledNotifications.length - 1; i >= 0; i--) {
    if (mockScheduledNotifications[i].identifier === id) {
      mockScheduledNotifications.splice(i, 1);
    }
  }
});
const mockScheduleNotificationAsync = jest.fn(async (req: any) => {
  mockScheduledNotifications.push(req);
  return req?.identifier || 'notif-id';
});
let mockPermissionStatus: 'granted' | 'denied' | 'undetermined' = 'granted';
const mockGetPermissionsAsync = jest.fn(async () => ({ status: mockPermissionStatus }));
const mockRequestPermissionsAsync = jest.fn(async () => ({ status: mockPermissionStatus }));
const mockSetNotificationChannelAsync = jest.fn(async () => {});

let registeredTaskCallback: (() => Promise<number>) | null = null;
let mockRegisteredTasks = new Set<string>();
const mockDefineTask = jest.fn((name: string, cb: () => Promise<number>) => {
  if (name === 'NOODLE_BACKGROUND_SYNC') {
    registeredTaskCallback = cb;
  }
});
const mockIsTaskDefined = jest.fn(() => false);
const mockIsTaskRegisteredAsync = jest.fn(async (name: string) => mockRegisteredTasks.has(name));

let mockBackgroundTaskStatus = 2; // Available
const mockBgTaskRegister = jest.fn(async (name: string) => {
  mockRegisteredTasks.add(name);
});
const mockBgTaskUnregister = jest.fn(async (name: string) => {
  mockRegisteredTasks.delete(name);
});
const mockBgTaskGetStatus = jest.fn(async () => mockBackgroundTaskStatus);

const mockBgFetchRegister = jest.fn(async (name: string) => {
  mockRegisteredTasks.add(name);
});
const mockBgFetchUnregister = jest.fn(async (name: string) => {
  mockRegisteredTasks.delete(name);
});

const mockRunSync = jest.fn();
const mockRenewTokenSilently = jest.fn();
let mockStoredToken: string | null = 'valid-token';
let mockDbAssignments: Assignment[] = [];
let mockTrackedCourses: { moodle_id: number; name: string; is_active: number }[] = [
  { moodle_id: 101, name: 'Algorithms', is_active: 1 },
];

jest.mock('@/services/googleTasks', () => ({
  performGoogleTasksSync: jest.fn(async () => {}),
}));

jest.mock('expo-web-browser', () => ({
  openAuthSessionAsync: jest.fn(),
  maybeCompleteAuthSession: jest.fn(),
}));

jest.mock('expo-linking', () => ({
  createURL: jest.fn(() => 'noodle://oauth2redirect'),
}));

jest.mock('expo-notifications', () => ({
  AndroidImportance: { HIGH: 4 },
  SchedulableTriggerInputTypes: { DATE: 'date' },
  setNotificationHandler: jest.fn(),
  setNotificationChannelAsync: (...args: any[]) => (mockSetNotificationChannelAsync as any)(...args),
  getPermissionsAsync: (...args: any[]) => (mockGetPermissionsAsync as any)(...args),
  requestPermissionsAsync: (...args: any[]) => (mockRequestPermissionsAsync as any)(...args),
  cancelAllScheduledNotificationsAsync: (...args: any[]) => (mockCancelAll as any)(...args),
  getAllScheduledNotificationsAsync: (...args: any[]) => (mockGetAllScheduled as any)(...args),
  cancelScheduledNotificationAsync: (...args: any[]) => (mockCancelScheduled as any)(...args),
  scheduleNotificationAsync: (...args: any[]) => (mockScheduleNotificationAsync as any)(...args),
}));

jest.mock('expo-task-manager', () => ({
  defineTask: (...args: any[]) => (mockDefineTask as any)(...args),
  isTaskDefined: (...args: any[]) => (mockIsTaskDefined as any)(...args),
  isTaskRegisteredAsync: (...args: any[]) => (mockIsTaskRegisteredAsync as any)(...args),
}));

jest.mock('expo-background-task', () => ({
  BackgroundTaskStatus: { Restricted: 1, Available: 2 },
  BackgroundTaskResult: { Success: 1, Failed: 2 },
  registerTaskAsync: (...args: any[]) => (mockBgTaskRegister as any)(...args),
  unregisterTaskAsync: (...args: any[]) => (mockBgTaskUnregister as any)(...args),
  getStatusAsync: (...args: any[]) => (mockBgTaskGetStatus as any)(...args),
}));

jest.mock('expo-background-fetch', () => ({
  BackgroundFetchResult: { NoData: 1, NewData: 2, Failed: 3 },
  registerTaskAsync: (...args: any[]) => (mockBgFetchRegister as any)(...args),
  unregisterTaskAsync: (...args: any[]) => (mockBgFetchUnregister as any)(...args),
}));

jest.mock('@/services/database', () => {
  const actual = jest.requireActual('@/services/database');
  return {
    ...actual,
    getPreference: jest.fn((key: string) => (mockPrefs.has(key) ? mockPrefs.get(key)! : null)),
    setPreference: jest.fn((key: string, val: string) => {
      mockPrefs.set(key, String(val));
    }),
    removePreference: jest.fn((key: string) => {
      mockPrefs.delete(key);
    }),
    getAllPreferences: jest.fn(() => Object.fromEntries(mockPrefs.entries())),
    getTrackedCourses: jest.fn(() => mockTrackedCourses),
    getAssignments: jest.fn(() => mockDbAssignments),
    getCourseStaffMap: jest.fn(() => ({})),
    saveSyncResultToDatabase: jest.fn((res: any) => {
      if (Array.isArray(res?.assignments)) mockDbAssignments = res.assignments;
    }),
    runInTransaction: jest.fn((fn: () => any) => fn()),
  };
});

jest.mock('@/services/auth', () => ({
  getStoredToken: jest.fn(async () => mockStoredToken),
  saveToken: jest.fn(async (t: string | null) => {
    mockStoredToken = t;
  }),
  getStoredCredentials: jest.fn(async () => null),
  getStoredSesskey: jest.fn(async () => null),
  saveSesskey: jest.fn(async () => {}),
  clearCredentials: jest.fn(async () => {}),
  renewTokenSilently: (...args: any[]) => (mockRenewTokenSilently as any)(...args),
}));

jest.mock('@/services/settingsSyncService', () => {
  const actual = jest.requireActual('@/services/settingsSyncService');
  return {
    ...actual,
    performSettingsSync: jest.fn(async () => false),
    getLocalSettingsSnapshot: jest.fn(() => ({
      ...actual.DEFAULT_MOBILE_SETTINGS,
      syncIntervalMinutes: Number(mockPrefs.get('sync_interval_minutes') || 60),
      notificationsEnabled: mockPrefs.get('notifications_enabled') !== 'false',
      notifyNewAssignments: mockPrefs.get('notify_new_assignments') !== 'false',
      deadlineNotificationMode: actual.normalizeDeadlineNotificationMode(
        mockPrefs.get('deadline_notification_mode')
      ),
      dueDateGreenDays: Number(mockPrefs.get('due_date_green_days') || 7),
      dueDateYellowDays: Number(mockPrefs.get('due_date_yellow_days') || 3),
      panoptoEnabled: mockPrefs.get('panopto_enabled') !== 'false',
      language: (mockPrefs.get('language') as 'he' | 'en') || 'en',
      trackedCourseIds: mockTrackedCourses.map((c) => c.moodle_id),
      hiddenAssignments: [],
      completedAssignments: [],
      uncompletedAssignments: [],
      hiddenRecordings: [],
      coursesCustomNames: {},
      coursesPanoptoMap: {},
      coursesPanoptoStaff: {},
    })),
  };
});

jest.mock('@tautracker/moodle-client', () => {
  const actual = jest.requireActual('@tautracker/moodle-client');
  return {
    ...actual,
    runSync: (...args: any[]) => (mockRunSync as any)(...args),
  };
});

function makeAssignment(overrides: Partial<Assignment> = {}): Assignment {
  return {
    id: 1,
    cmid: 11,
    courseId: 101,
    courseName: 'Algorithms',
    name: 'Homework 1',
    status: 'Assigned',
    deadline: new Date(Date.now() + 72 * 60 * 60 * 1000).toISOString(),
    opened: null,
    link: 'https://moodle.tau.ac.il/mod/assign/view.php?id=11',
    grade: null,
    gradeMax: 100,
    uid: 'assign:1',
    ...overrides,
  };
}

describe('Mobile WorkManager background sync & configurable notifications (#72, TC-MOB-029)', () => {
  const emojiRegex = /\p{Extended_Pictographic}/u;
  const originalPlatformOs = RN.Platform.OS;

  beforeAll(() => {
    RN.Platform.OS = 'android';
  });

  afterAll(() => {
    RN.Platform.OS = originalPlatformOs;
  });

  beforeEach(() => {
    jest.clearAllMocks();
    mockPrefs.clear();
    mockPrefs.set('language', 'en');
    mockScheduledNotifications.length = 0;
    mockRegisteredTasks = new Set<string>();
    mockPermissionStatus = 'granted';
    mockBackgroundTaskStatus = 2;
    mockStoredToken = 'valid-token';
    mockDbAssignments = [];
    mockTrackedCourses = [{ moodle_id: 101, name: 'Algorithms', is_active: 1 }];
    mockRenewTokenSilently.mockResolvedValue(null);
    mockRunSync.mockResolvedValue({
      courses: [],
      assignments: [],
      files: [],
      meetings: [],
      recordings: [],
      errors: [],
      syncedAt: '2026-12-16T08:00:00.000Z',
    });
  });

  it('keeps notifications.ts and backgroundSync.ts free of Unicode emojis', () => {
    const notifSrc = nodeFs.readFileSync(
      nodePath.resolve(__dirname, '../../src/services/notifications.ts'),
      'utf8'
    );
    const bgSrc = nodeFs.readFileSync(
      nodePath.resolve(__dirname, '../../src/services/backgroundSync.ts'),
      'utf8'
    );
    expect(emojiRegex.test(notifSrc)).toBe(false);
    expect(emojiRegex.test(bgSrc)).toBe(false);
  });

  it('registers NOODLE_BACKGROUND_SYNC via expo-background-task in minutes (>= 15m) and migrates off legacy BackgroundFetch', async () => {
    const {
      registerBackgroundSyncTask,
      getBackgroundSyncDiagnostics,
    } = require('@/services/backgroundSync');

    mockPrefs.set('sync_interval_minutes', '10'); // Should clamp to 15m
    await registerBackgroundSyncTask();

    expect(mockBgTaskRegister).toHaveBeenCalledWith('NOODLE_BACKGROUND_SYNC', {
      minimumInterval: 15,
    });
    expect(mockBgFetchRegister).not.toHaveBeenCalled();

    mockBgTaskRegister.mockClear();
    await registerBackgroundSyncTask();
    expect(mockBgTaskRegister).not.toHaveBeenCalled();

    mockPrefs.set('bg_sync_engine_v2', 'background_fetch');
    mockPrefs.set('sync_interval_minutes', '60');
    await registerBackgroundSyncTask();

    expect(mockBgFetchUnregister).toHaveBeenCalledWith('NOODLE_BACKGROUND_SYNC');
    expect(mockBgTaskRegister).toHaveBeenCalledWith('NOODLE_BACKGROUND_SYNC', {
      minimumInterval: 60,
    });

    const diag = await getBackgroundSyncDiagnostics();
    expect(diag.engine).toBe('workmanager');
    expect(diag.isRegistered).toBe(true);
    expect(diag.intervalMinutes).toBe(60);
  });

  it('executes headless background sync with silent token renewal, awaits new-assignment & deadline notifications only, and records status', async () => {
    require('@/services/backgroundSync');
    expect(typeof registeredTaskCallback).toBe('function');

    mockDbAssignments = [makeAssignment({ uid: 'assign:1', name: 'HW 1' })];
    mockStoredToken = null;
    mockRenewTokenSilently.mockResolvedValue('renewed-token');

    mockRunSync.mockResolvedValue({
      courses: [],
      assignments: [
        makeAssignment({ uid: 'assign:1', name: 'HW 1' }),
        makeAssignment({
          uid: 'assign:2',
          id: 2,
          name: 'HW 2',
          deadline: new Date(Date.now() + 10 * 24 * 60 * 60 * 1000).toISOString(),
        }),
      ],
      files: [],
      meetings: [],
      recordings: [],
      errors: [],
      syncedAt: '2026-12-16T09:00:00.000Z',
    });

    const resultCode = await registeredTaskCallback!();
    expect(resultCode).toBe(1);
    expect(mockRenewTokenSilently).toHaveBeenCalledTimes(1);
    expect(mockPrefs.get('last_background_sync_status')).toBe('success');
    expect(mockPrefs.get('last_background_sync_at')).toBeTruthy();

    const titles = mockScheduledNotifications.map((n) => n.content.title);
    expect(titles).toContain('New Moodle Assignment');
    expect(titles).toContain('Approaching deadline (7d left)');
    expect(titles).toContain('Urgent deadline (3d left)');
    expect(titles).toContain('Assignment due tomorrow');
    expect(titles).toContain('Due in 1 hour');
    // Must not emit grade/recording/session-expired alerts
    expect(titles.some((t) => /grade|panopto|recording|expired/i.test(t))).toBe(false);
  });

  it('returns Failed when headless sync has no recoverable token without spamming alerts', async () => {
    require('@/services/backgroundSync');
    expect(typeof registeredTaskCallback).toBe('function');

    mockStoredToken = null;
    mockRenewTokenSilently.mockResolvedValue(null);

    const code = await registeredTaskCallback!();
    expect(code).toBe(2);
    expect(mockPrefs.get('last_background_sync_status')).toBe('no_token');
    expect(mockScheduledNotifications.length).toBe(0);
  });

  it('respects deadlineNotificationMode (all, urgent_only, off) and custom due-date color thresholds', async () => {
    const { scheduleDeadlineNotifications } = require('@/services/notifications');
    const dueIn12Days = makeAssignment({
      uid: 'assign:far',
      deadline: new Date(Date.now() + 12 * 24 * 60 * 60 * 1000).toISOString(),
    });

    mockPrefs.set('due_date_green_days', '9');
    mockPrefs.set('due_date_yellow_days', '4');

    // 1. Warning + Urgent ('all'): 9d, 4d, 24h, 1h
    mockPrefs.set('deadline_notification_mode', 'all');
    await scheduleDeadlineNotifications([dueIn12Days]);
    expect(mockScheduledNotifications.map((n) => n.identifier)).toEqual([
      'deadline_yellow_assign:far',
      'deadline_red_assign:far',
      'deadline_24h_assign:far',
      'deadline_1h_assign:far',
    ]);

    // 2. Urgent only ('urgent_only'): skips Yellow (9d), keeps Red (4d), 24h, 1h
    mockScheduledNotifications.length = 0;
    mockPrefs.set('deadline_notification_mode', 'urgent_only');
    await scheduleDeadlineNotifications([dueIn12Days]);
    expect(mockScheduledNotifications.map((n) => n.identifier)).toEqual([
      'deadline_red_assign:far',
      'deadline_24h_assign:far',
      'deadline_1h_assign:far',
    ]);

    // 3. Off ('off'): 0 deadline reminders scheduled
    mockScheduledNotifications.length = 0;
    mockPrefs.set('deadline_notification_mode', 'off');
    await scheduleDeadlineNotifications([dueIn12Days]);
    expect(mockScheduledNotifications.length).toBe(0);
  });

  it('notifyNewAssignments obeys baseline guard, deduplication, overflow grouping, and notify_new_assignments toggle', async () => {
    const { notifyNewAssignments } = require('@/services/notifications');

    // Initial baseline empty -> silent
    const initialCount = await notifyNewAssignments({
      prevAssignments: [],
      nextAssignments: [makeAssignment({ uid: 'assign:1' })],
    });
    expect(initialCount).toBe(0);

    // Toggle off -> silent
    mockPrefs.set('notify_new_assignments', 'false');
    const mutedCount = await notifyNewAssignments({
      prevAssignments: [makeAssignment({ uid: 'assign:0' })],
      nextAssignments: [makeAssignment({ uid: 'assign:0' }), makeAssignment({ uid: 'assign:1' })],
    });
    expect(mutedCount).toBe(0);

    // Enabled with 4 new assignments -> 2 direct + 1 summary
    mockPrefs.set('notify_new_assignments', 'true');
    const fourNew = [1, 2, 3, 4].map((i) => makeAssignment({ uid: `assign:new-${i}`, id: i, name: `HW ${i}` }));
    const sentCount = await notifyNewAssignments({
      prevAssignments: [makeAssignment({ uid: 'assign:0' })],
      nextAssignments: [makeAssignment({ uid: 'assign:0' }), ...fourNew],
    });
    expect(sentCount).toBe(3);
    expect(mockScheduledNotifications[2].content.title).toContain('2 more new assignments');

    // Re-running with same assignments deduplicates
    mockScheduledNotifications.length = 0;
    const dupCount = await notifyNewAssignments({
      prevAssignments: [makeAssignment({ uid: 'assign:0' })],
      nextAssignments: [makeAssignment({ uid: 'assign:0' }), ...fourNew],
    });
    expect(dupCount).toBe(0);

    // Once baseline is seeded (or last_synced_at exists), empty prevAssignments still notifies
    mockScheduledNotifications.length = 0;
    const postSeedCount = await notifyNewAssignments({
      prevAssignments: [],
      nextAssignments: [makeAssignment({ uid: 'assign:post-seed-empty', id: 99, name: 'Post Seed HW' })],
    });
    expect(postSeedCount).toBe(1);
  });

  it('cancels only deadline_* notifications, sorts reminders ascending by trigger time, and enforces platform caps (60 iOS / 100 Android)', async () => {
    const { scheduleDeadlineNotifications } = require('@/services/notifications');

    // Seed a non-deadline notification that must survive deadline rescheduling
    mockScheduledNotifications.push({
      identifier: 'custom_sync_alert',
      content: { title: 'Sync Update' },
      trigger: null,
    });

    // Generate 35 assignments (each has 4 reminders = 140 candidates) with unsorted deadlines
    const manyAssignments = Array.from({ length: 35 }, (_, idx) =>
      makeAssignment({
        id: 1000 + idx,
        uid: `assign:cap-${35 - idx}`,
        name: `HW ${35 - idx}`,
        deadline: new Date(Date.now() + (10 + (35 - idx)) * 24 * 60 * 60 * 1000).toISOString(),
      })
    );

    mockPrefs.set('deadline_notification_mode', 'all');
    await scheduleDeadlineNotifications(manyAssignments);

    expect(mockCancelAll).not.toHaveBeenCalled();
    expect(mockScheduledNotifications.some((n) => n.identifier === 'custom_sync_alert')).toBe(true);
    const androidDeadlines = mockScheduledNotifications.filter((n) =>
      String(n.identifier || '').startsWith('deadline_')
    );
    expect(androidDeadlines.length).toBe(100);
    // Ascending trigger time order
    for (let i = 1; i < androidDeadlines.length; i++) {
      expect(new Date(androidDeadlines[i].trigger.date).getTime()).toBeGreaterThanOrEqual(
        new Date(androidDeadlines[i - 1].trigger.date).getTime()
      );
    }

    // Verify iOS cap of 60
    const prevOs = RN.Platform.OS;
    RN.Platform.OS = 'ios';
    try {
      await scheduleDeadlineNotifications(manyAssignments);
      const iosDeadlines = mockScheduledNotifications.filter((n) =>
        String(n.identifier || '').startsWith('deadline_')
      );
      expect(iosDeadlines.length).toBe(60);
    } finally {
      RN.Platform.OS = prevOs;
    }
  });
});
