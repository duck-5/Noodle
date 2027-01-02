import {
  MoodleClient,
  SettingsSyncManager,
  SharedSettings,
  TrackedValue,
  CoursePanoptoStaffEntry,
  computePanoptoDateDaysAgo,
  normalizePanoptoSyncFromDate,
  clampRelativeProgressDays,
  pruneWatchedRecordingsAt,
  RELATIVE_PROGRESS_DEFAULT_DAYS,
} from '@tautracker/moodle-client';
import { ThemeMode } from '@/constants/theme';
import { SupportedLanguage } from './i18n';
import {
  getAllPreferences,
  getPreference,
  runInTransaction,
  setPreference,
  getTrackedCourses,
  saveTrackedCourses,
} from './database';
import { getAuthSessionEpoch, getStoredToken, getStoredSesskey, saveToken } from './auth';

export type SemesterProgressMode = 'assignments' | 'recordings' | 'total' | 'all';
export type CoursesViewMode = 'list' | 'cards';
export type StatisticsViewMode = 'cards' | 'list';
export type DeadlineNotificationMode = 'off' | 'all' | 'urgent_only';

export function normalizeDeadlineNotificationMode(raw: unknown): DeadlineNotificationMode {
  if (raw === 'off' || raw === 'urgent_only' || raw === 'all') {
    return raw;
  }
  return 'all';
}

export function normalizeSemesterProgressMode(raw: unknown): SemesterProgressMode {
  if (raw === 'lectures' || raw === 'recitations' || raw === 'recordings') {
    return 'recordings';
  }
  if (raw === 'assignments' || raw === 'total' || raw === 'all') {
    return raw;
  }
  return 'total';
}

function isRecognizedSemesterProgressMode(raw: unknown): boolean {
  return (
    raw === 'assignments' ||
    raw === 'recordings' ||
    raw === 'total' ||
    raw === 'all' ||
    raw === 'lectures' ||
    raw === 'recitations'
  );
}

export interface MobileAppSettings {
  theme: ThemeMode;
  themeTimeDayStart: number;
  themeTimeDayEnd: number;
  language: SupportedLanguage;
  dueDateGreenDays: number;
  dueDateYellowDays: number;
  syncIntervalMinutes: number;
  googleTasksEnabled: boolean;
  googleTasksListName: string;
  syncWithoutDeadline: boolean;
  notificationsEnabled: boolean;
  notifyNewAssignments: boolean;
  deadlineNotificationMode: DeadlineNotificationMode;
  keepSessionsAlive: boolean;
  panoptoEnabled: boolean;
  panoptoSyncFromDate: string | null;
  showPanoptoFolderOverride: boolean;
  showEmptySections: boolean;
  semesterProgressMode: SemesterProgressMode;
  relativeProgressEnabled: boolean;
  relativeProgressDays: number;
  statisticsViewMode: StatisticsViewMode;
  coursesViewMode: CoursesViewMode;
  trackedCourseIds: number[];
  coursesColorMap: Record<number, string>;
  coursesCustomNames: Record<number, string>;
  hiddenAssignments: (number | string)[];
  completedAssignments: (number | string)[];
  uncompletedAssignments: (number | string)[];
  hiddenZoomMeetings: string[];
  watchedRecordings: string[];
  watchedRecordingsAt: Record<string, number>;
  hiddenRecordings: string[];
  trackedPanoptoHosts: Record<number, string[]>;
  coursesPanoptoStaff: Record<number, CoursePanoptoStaffEntry[]>;
  coursesPanoptoMap: Record<number, string>;
}

export const DEFAULT_MOBILE_SETTINGS: MobileAppSettings = {
  theme: 'noodle',
  themeTimeDayStart: 7,
  themeTimeDayEnd: 17,
  language: 'he',
  dueDateGreenDays: 7,
  dueDateYellowDays: 3,
  syncIntervalMinutes: 60,
  googleTasksEnabled: false,
  googleTasksListName: 'Noodle',
  syncWithoutDeadline: false,
  notificationsEnabled: true,
  notifyNewAssignments: true,
  deadlineNotificationMode: 'all',
  keepSessionsAlive: true,
  panoptoEnabled: true,
  panoptoSyncFromDate: null,
  showPanoptoFolderOverride: false,
  showEmptySections: false,
  semesterProgressMode: 'total',
  relativeProgressEnabled: false,
  relativeProgressDays: RELATIVE_PROGRESS_DEFAULT_DAYS,
  statisticsViewMode: 'cards',
  coursesViewMode: 'cards',
  trackedCourseIds: [],
  coursesColorMap: {},
  coursesCustomNames: {},
  hiddenAssignments: [],
  completedAssignments: [],
  uncompletedAssignments: [],
  hiddenZoomMeetings: [],
  watchedRecordings: [],
  watchedRecordingsAt: {},
  hiddenRecordings: [],
  trackedPanoptoHosts: {},
  coursesPanoptoStaff: {},
  coursesPanoptoMap: {},
};

const VALID_THEMES: ReadonlySet<string> = new Set([
  'noodle',
  'coffee',
  'dark',
  'light',
  'time',
  'system',
]);

const SHARED_SETTINGS_KEYS: readonly (keyof MobileAppSettings)[] = [
  'theme',
  'themeTimeDayStart',
  'themeTimeDayEnd',
  'language',
  'dueDateGreenDays',
  'dueDateYellowDays',
  'syncIntervalMinutes',
  'googleTasksEnabled',
  'googleTasksListName',
  'syncWithoutDeadline',
  'notificationsEnabled',
  'panoptoEnabled',
  'panoptoSyncFromDate',
  'showPanoptoFolderOverride',
  'showEmptySections',
  'semesterProgressMode',
  'relativeProgressEnabled',
  'relativeProgressDays',
  'statisticsViewMode',
  'coursesViewMode',
  'trackedCourseIds',
  'coursesColorMap',
  'coursesCustomNames',
  'hiddenAssignments',
  'completedAssignments',
  'uncompletedAssignments',
  'hiddenZoomMeetings',
  'watchedRecordings',
  'watchedRecordingsAt',
  'hiddenRecordings',
  'trackedPanoptoHosts',
  'coursesPanoptoStaff',
  'coursesPanoptoMap',
];

function safeJsonParse<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    const parsed = JSON.parse(raw);
    return (parsed ?? fallback) as T;
  } catch {
    return fallback;
  }
}

function parseNumberPref(raw: string | null, fallback: number, min: number, max: number): number {
  if (raw === null || raw === '') return fallback;
  const n = Number(raw);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.round(n)));
}

function parseBoolPref(raw: string | null, fallback: boolean): boolean {
  if (raw === null || raw === '') return fallback;
  if (raw === 'true' || raw === '1') return true;
  if (raw === 'false' || raw === '0') return false;
  return fallback;
}

function normalizeNumberStringMap(input: unknown): Record<number, string> {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return {};
  const result: Record<number, string> = {};
  for (const [k, v] of Object.entries(input as Record<string, unknown>)) {
    const numKey = Number(k);
    if (Number.isFinite(numKey) && typeof v === 'string' && v.trim().length > 0) {
      result[numKey] = v;
    }
  }
  return result;
}

function normalizeNumberStringArrayMap(input: unknown): Record<number, string[]> {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return {};
  const result: Record<number, string[]> = {};
  for (const [k, v] of Object.entries(input as Record<string, unknown>)) {
    const numKey = Number(k);
    if (Number.isFinite(numKey) && Array.isArray(v)) {
      result[numKey] = v.map((item) => String(item)).filter(Boolean);
    }
  }
  return result;
}

function normalizePanoptoStaffMap(input: unknown): Record<number, CoursePanoptoStaffEntry[]> {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return {};
  const result: Record<number, CoursePanoptoStaffEntry[]> = {};
  for (const [k, v] of Object.entries(input as Record<string, unknown>)) {
    const numKey = Number(k);
    if (Number.isFinite(numKey) && Array.isArray(v)) {
      result[numKey] = v.filter(
        (entry): entry is CoursePanoptoStaffEntry =>
          Boolean(entry && typeof entry === 'object' && typeof (entry as CoursePanoptoStaffEntry).panoptoName === 'string')
      );
    }
  }
  return result;
}

function normalizeIdArray(input: unknown): (number | string)[] {
  if (!Array.isArray(input)) return [];
  const seen = new Set<string>();
  const out: (number | string)[] = [];
  for (const item of input) {
    if (typeof item === 'number' && Number.isFinite(item)) {
      const key = `n:${item}`;
      if (!seen.has(key)) {
        seen.add(key);
        out.push(item);
      }
    } else if (typeof item === 'string' && item.trim().length > 0) {
      const trimmed = item.trim();
      const key = `s:${trimmed}`;
      if (!seen.has(key)) {
        seen.add(key);
        out.push(trimmed);
      }
    }
  }
  return out;
}

function normalizeStringArray(input: unknown): string[] {
  if (!Array.isArray(input)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of input) {
    if (typeof item === 'string' && item.trim().length > 0) {
      const trimmed = item.trim();
      if (!seen.has(trimmed)) {
        seen.add(trimmed);
        out.push(trimmed);
      }
    }
  }
  return out;
}

function normalizeNumericIdArray(input: unknown): number[] {
  if (!Array.isArray(input)) return [];
  const seen = new Set<number>();
  const out: number[] = [];
  for (const item of input) {
    const num = Number(item);
    if (Number.isFinite(num) && !seen.has(num)) {
      seen.add(num);
      out.push(num);
    }
  }
  return out;
}

function readTimestamps(): Record<string, number> {
  return safeJsonParse<Record<string, number>>(getPreference('settings_timestamps'), {});
}

function writeTimestamps(timestamps: Record<string, number>): void {
  setPreference('settings_timestamps', JSON.stringify(timestamps));
}

function syncTrackedCoursesTable(
  activeIds: number[],
  colorMap: Record<number, string>,
  namesMap: Record<number, string>
): void {
  try {
    const activeSet = new Set<number>(activeIds.map(Number).filter((id) => Number.isFinite(id) && id > 0));
    const existingRows = getTrackedCourses(false);
    const existingById = new Map(existingRows.map((r) => [r.moodle_id, r]));
    const allIds = new Set<number>([...existingById.keys(), ...activeSet]);

    const rowsToSave = Array.from(allIds).map((moodleId) => {
      const existing = existingById.get(moodleId);
      return {
        moodle_id: moodleId,
        course_id: existing?.course_id ?? null,
        name: namesMap[moodleId] || existing?.name || `Course ${moodleId}`,
        semester: existing?.semester ?? null,
        year: existing?.year ?? null,
        color: colorMap[moodleId] || existing?.color || '#6366f1',
        is_active: activeSet.has(moodleId) ? 1 : 0,
      };
    });

    saveTrackedCourses(rowsToSave, { merge: false });
  } catch {
    // Non-fatal when database is unavailable (e.g. unit test mocks)
  }
}

export function getLocalSettingsSnapshot(): MobileAppSettings {
  const allPrefs = typeof getAllPreferences === 'function' ? getAllPreferences() : null;
  const readPref = (key: string): string | null => {
    if (allPrefs !== null) {
      return Object.prototype.hasOwnProperty.call(allPrefs, key) ? allPrefs[key] : null;
    }
    return getPreference(key);
  };

  const rawTheme = readPref('theme');
  const theme: ThemeMode = rawTheme && VALID_THEMES.has(rawTheme) ? (rawTheme as ThemeMode) : DEFAULT_MOBILE_SETTINGS.theme;

  const rawLang = readPref('language');
  const language: SupportedLanguage = rawLang === 'en' || rawLang === 'he' ? rawLang : DEFAULT_MOBILE_SETTINGS.language;

  const rawSemesterMode = readPref('semester_progress_mode');
  const semesterProgressMode: SemesterProgressMode =
    rawSemesterMode && isRecognizedSemesterProgressMode(rawSemesterMode)
      ? normalizeSemesterProgressMode(rawSemesterMode)
      : DEFAULT_MOBILE_SETTINGS.semesterProgressMode;

  const rawCoursesViewMode = readPref('courses_view_mode');
  const coursesViewMode: CoursesViewMode =
    rawCoursesViewMode === 'list' || rawCoursesViewMode === 'cards'
      ? rawCoursesViewMode
      : DEFAULT_MOBILE_SETTINGS.coursesViewMode;

  // Read DB rows safely as migration baseline when JSON prefs haven't been created yet
  let dbRows: { moodle_id: number; name?: string | null; color?: string | null; is_active?: number | boolean }[] = [];
  try {
    const rows = getTrackedCourses(false);
    if (Array.isArray(rows)) {
      dbRows = rows;
    }
  } catch {
    dbRows = [];
  }

  const trackedIdsPref = readPref('tracked_course_ids');
  let trackedCourseIds: number[];
  if (trackedIdsPref !== null) {
    trackedCourseIds = normalizeNumericIdArray(safeJsonParse<unknown[]>(trackedIdsPref, []));
  } else {
    trackedCourseIds = dbRows
      .filter((r) => r.is_active === 1 || r.is_active === true)
      .map((r) => Number(r.moodle_id))
      .filter(Number.isFinite);
  }

  const colorMapPref = readPref('courses_color_map');
  let coursesColorMap: Record<number, string>;
  if (colorMapPref !== null) {
    coursesColorMap = normalizeNumberStringMap(safeJsonParse<Record<string, unknown>>(colorMapPref, {}));
  } else {
    coursesColorMap = {};
    for (const row of dbRows) {
      if (row.color) {
        coursesColorMap[Number(row.moodle_id)] = row.color;
      }
    }
  }

  const customNamesPref = readPref('courses_custom_names');
  let coursesCustomNames: Record<number, string>;
  if (customNamesPref !== null) {
    coursesCustomNames = normalizeNumberStringMap(safeJsonParse<Record<string, unknown>>(customNamesPref, {}));
  } else {
    coursesCustomNames = {};
    for (const row of dbRows) {
      if (row.name && row.name !== `Course ${row.moodle_id}`) {
        coursesCustomNames[Number(row.moodle_id)] = row.name;
      }
    }
  }

  return {
    theme,
    themeTimeDayStart: parseNumberPref(readPref('theme_time_day_start'), DEFAULT_MOBILE_SETTINGS.themeTimeDayStart, 0, 23),
    themeTimeDayEnd: parseNumberPref(readPref('theme_time_day_end'), DEFAULT_MOBILE_SETTINGS.themeTimeDayEnd, 0, 23),
    language,
    dueDateGreenDays: parseNumberPref(readPref('due_date_green_days'), DEFAULT_MOBILE_SETTINGS.dueDateGreenDays, 1, 90),
    dueDateYellowDays: parseNumberPref(readPref('due_date_yellow_days'), DEFAULT_MOBILE_SETTINGS.dueDateYellowDays, 1, 60),
    syncIntervalMinutes: parseNumberPref(readPref('sync_interval_minutes'), DEFAULT_MOBILE_SETTINGS.syncIntervalMinutes, 1, 1440),
    googleTasksEnabled: parseBoolPref(readPref('google_tasks_enabled'), DEFAULT_MOBILE_SETTINGS.googleTasksEnabled),
    googleTasksListName:
      readPref('google_tasks_list_name') ||
      (readPref('google_tasks_enabled') === 'true'
        ? 'University'
        : DEFAULT_MOBILE_SETTINGS.googleTasksListName),
    syncWithoutDeadline: parseBoolPref(readPref('sync_without_deadline'), DEFAULT_MOBILE_SETTINGS.syncWithoutDeadline),
    notificationsEnabled: parseBoolPref(readPref('notifications_enabled'), DEFAULT_MOBILE_SETTINGS.notificationsEnabled),
    notifyNewAssignments: parseBoolPref(readPref('notify_new_assignments'), DEFAULT_MOBILE_SETTINGS.notifyNewAssignments),
    deadlineNotificationMode: normalizeDeadlineNotificationMode(readPref('deadline_notification_mode')),
    keepSessionsAlive: parseBoolPref(readPref('keep_sessions_alive'), DEFAULT_MOBILE_SETTINGS.keepSessionsAlive),
    panoptoEnabled: parseBoolPref(readPref('panopto_enabled'), DEFAULT_MOBILE_SETTINGS.panoptoEnabled),
    panoptoSyncFromDate: normalizePanoptoSyncFromDate(readPref('panopto_sync_from_date')),
    showPanoptoFolderOverride: parseBoolPref(
      readPref('show_panopto_folder_override'),
      DEFAULT_MOBILE_SETTINGS.showPanoptoFolderOverride
    ),
    showEmptySections: parseBoolPref(readPref('show_empty_sections'), DEFAULT_MOBILE_SETTINGS.showEmptySections),
    semesterProgressMode,
    relativeProgressEnabled: parseBoolPref(
      readPref('relative_progress_enabled'),
      DEFAULT_MOBILE_SETTINGS.relativeProgressEnabled
    ),
    relativeProgressDays: clampRelativeProgressDays(
      readPref('relative_progress_days') ?? DEFAULT_MOBILE_SETTINGS.relativeProgressDays
    ),
    statisticsViewMode:
      readPref('statistics_view_mode') === 'list' ? 'list' : DEFAULT_MOBILE_SETTINGS.statisticsViewMode,
    coursesViewMode,
    trackedCourseIds,
    coursesColorMap,
    coursesCustomNames,
    hiddenAssignments: normalizeIdArray(safeJsonParse<unknown[]>(readPref('hidden_assignments'), [])),
    completedAssignments: normalizeIdArray(safeJsonParse<unknown[]>(readPref('completed_assignments'), [])),
    uncompletedAssignments: normalizeIdArray(safeJsonParse<unknown[]>(readPref('uncompleted_assignments'), [])),
    hiddenZoomMeetings: normalizeStringArray(safeJsonParse<unknown[]>(readPref('hidden_zoom_meetings'), [])),
    watchedRecordings: normalizeStringArray(safeJsonParse<unknown[]>(readPref('watched_recordings'), [])),
    watchedRecordingsAt: pruneWatchedRecordingsAt(
      safeJsonParse<Record<string, number>>(readPref('watched_recordings_at'), {}),
      Date.now(),
      90,
      normalizeStringArray(safeJsonParse<unknown[]>(readPref('watched_recordings'), []))
    ),
    hiddenRecordings: normalizeStringArray(safeJsonParse<unknown[]>(readPref('hidden_recordings'), [])),
    trackedPanoptoHosts: normalizeNumberStringArrayMap(safeJsonParse<Record<string, unknown>>(readPref('tracked_panopto_hosts'), {})),
    coursesPanoptoStaff: normalizePanoptoStaffMap(safeJsonParse<Record<string, unknown>>(readPref('courses_panopto_staff'), {})),
    coursesPanoptoMap: normalizeNumberStringMap(safeJsonParse<Record<string, unknown>>(readPref('courses_panopto_map'), {})),
  };
}

function writeSettingsToLocalStorage(
  patch: Partial<MobileAppSettings>,
  recordTimestamps: boolean
): string[] {
  const updatedKeys: string[] = [];
  const current = getLocalSettingsSnapshot();

  const runWrites = () => {

  if (patch.theme !== undefined && VALID_THEMES.has(patch.theme)) {
    setPreference('theme', patch.theme);
    updatedKeys.push('theme');
  }
  if (patch.themeTimeDayStart !== undefined && Number.isFinite(patch.themeTimeDayStart)) {
    const val = Math.max(0, Math.min(23, Math.round(patch.themeTimeDayStart)));
    setPreference('theme_time_day_start', String(val));
    updatedKeys.push('themeTimeDayStart');
  }
  if (patch.themeTimeDayEnd !== undefined && Number.isFinite(patch.themeTimeDayEnd)) {
    const val = Math.max(0, Math.min(23, Math.round(patch.themeTimeDayEnd)));
    setPreference('theme_time_day_end', String(val));
    updatedKeys.push('themeTimeDayEnd');
  }
  if (patch.language !== undefined && (patch.language === 'he' || patch.language === 'en')) {
    setPreference('language', patch.language);
    updatedKeys.push('language');
  }
  if (patch.dueDateGreenDays !== undefined && Number.isFinite(patch.dueDateGreenDays)) {
    const val = Math.max(1, Math.min(90, Math.round(patch.dueDateGreenDays)));
    setPreference('due_date_green_days', String(val));
    updatedKeys.push('dueDateGreenDays');
  }
  if (patch.dueDateYellowDays !== undefined && Number.isFinite(patch.dueDateYellowDays)) {
    const val = Math.max(1, Math.min(60, Math.round(patch.dueDateYellowDays)));
    setPreference('due_date_yellow_days', String(val));
    updatedKeys.push('dueDateYellowDays');
  }
  if (patch.syncIntervalMinutes !== undefined && Number.isFinite(patch.syncIntervalMinutes)) {
    const val = Math.max(1, Math.min(1440, Math.round(patch.syncIntervalMinutes)));
    setPreference('sync_interval_minutes', String(val));
    updatedKeys.push('syncIntervalMinutes');
  }
  if (patch.googleTasksEnabled !== undefined) {
    setPreference('google_tasks_enabled', patch.googleTasksEnabled ? 'true' : 'false');
    updatedKeys.push('googleTasksEnabled');
  }
  if (patch.googleTasksListName !== undefined) {
    setPreference('google_tasks_list_name', String(patch.googleTasksListName));
    updatedKeys.push('googleTasksListName');
  }
  if (patch.syncWithoutDeadline !== undefined) {
    setPreference('sync_without_deadline', patch.syncWithoutDeadline ? 'true' : 'false');
    updatedKeys.push('syncWithoutDeadline');
  }
  if (patch.notificationsEnabled !== undefined) {
    setPreference('notifications_enabled', patch.notificationsEnabled ? 'true' : 'false');
    updatedKeys.push('notificationsEnabled');
  }
  if (patch.notifyNewAssignments !== undefined) {
    setPreference('notify_new_assignments', patch.notifyNewAssignments ? 'true' : 'false');
    updatedKeys.push('notifyNewAssignments');
  }
  if (patch.deadlineNotificationMode !== undefined) {
    setPreference('deadline_notification_mode', normalizeDeadlineNotificationMode(patch.deadlineNotificationMode));
    updatedKeys.push('deadlineNotificationMode');
  }
  if (patch.keepSessionsAlive !== undefined) {
    setPreference('keep_sessions_alive', patch.keepSessionsAlive ? 'true' : 'false');
    updatedKeys.push('keepSessionsAlive');
  }
  if (patch.panoptoEnabled !== undefined) {
    setPreference('panopto_enabled', patch.panoptoEnabled ? 'true' : 'false');
    updatedKeys.push('panoptoEnabled');
  }
  if (patch.panoptoSyncFromDate !== undefined) {
    const normalized = normalizePanoptoSyncFromDate(patch.panoptoSyncFromDate);
    setPreference('panopto_sync_from_date', normalized ?? '');
    updatedKeys.push('panoptoSyncFromDate');
  }
  if (patch.showPanoptoFolderOverride !== undefined) {
    setPreference('show_panopto_folder_override', patch.showPanoptoFolderOverride ? 'true' : 'false');
    updatedKeys.push('showPanoptoFolderOverride');
  }
  if (patch.showEmptySections !== undefined) {
    setPreference('show_empty_sections', patch.showEmptySections ? 'true' : 'false');
    updatedKeys.push('showEmptySections');
  }
  if (patch.semesterProgressMode !== undefined && isRecognizedSemesterProgressMode(patch.semesterProgressMode)) {
    setPreference('semester_progress_mode', normalizeSemesterProgressMode(patch.semesterProgressMode));
    updatedKeys.push('semesterProgressMode');
  }
  if (patch.relativeProgressEnabled !== undefined) {
    setPreference('relative_progress_enabled', patch.relativeProgressEnabled ? 'true' : 'false');
    updatedKeys.push('relativeProgressEnabled');
  }
  if (patch.relativeProgressDays !== undefined) {
    setPreference('relative_progress_days', String(clampRelativeProgressDays(patch.relativeProgressDays)));
    updatedKeys.push('relativeProgressDays');
  }
  if (patch.statisticsViewMode === 'cards' || patch.statisticsViewMode === 'list') {
    setPreference('statistics_view_mode', patch.statisticsViewMode);
    updatedKeys.push('statisticsViewMode');
  }
  if (patch.coursesViewMode !== undefined && (patch.coursesViewMode === 'list' || patch.coursesViewMode === 'cards')) {
    setPreference('courses_view_mode', patch.coursesViewMode);
    updatedKeys.push('coursesViewMode');
  }

  let nextTrackedIds = current.trackedCourseIds;
  let nextColorMap = current.coursesColorMap;
  let nextNamesMap = current.coursesCustomNames;
  let shouldSyncTrackedTable = false;

  if (patch.trackedCourseIds !== undefined) {
    nextTrackedIds = normalizeNumericIdArray(patch.trackedCourseIds);
    setPreference('tracked_course_ids', JSON.stringify(nextTrackedIds));
    updatedKeys.push('trackedCourseIds');
    shouldSyncTrackedTable = true;
  }
  if (patch.coursesColorMap !== undefined) {
    nextColorMap = normalizeNumberStringMap(patch.coursesColorMap);
    setPreference('courses_color_map', JSON.stringify(nextColorMap));
    updatedKeys.push('coursesColorMap');
    shouldSyncTrackedTable = true;
  }
  if (patch.coursesCustomNames !== undefined) {
    nextNamesMap = normalizeNumberStringMap(patch.coursesCustomNames);
    setPreference('courses_custom_names', JSON.stringify(nextNamesMap));
    updatedKeys.push('coursesCustomNames');
    shouldSyncTrackedTable = true;
  }

  if (shouldSyncTrackedTable) {
    syncTrackedCoursesTable(nextTrackedIds, nextColorMap, nextNamesMap);
  }

  if (patch.hiddenAssignments !== undefined) {
    setPreference('hidden_assignments', JSON.stringify(normalizeIdArray(patch.hiddenAssignments)));
    updatedKeys.push('hiddenAssignments');
  }
  if (patch.completedAssignments !== undefined) {
    setPreference('completed_assignments', JSON.stringify(normalizeIdArray(patch.completedAssignments)));
    updatedKeys.push('completedAssignments');
  }
  if (patch.uncompletedAssignments !== undefined) {
    setPreference('uncompleted_assignments', JSON.stringify(normalizeIdArray(patch.uncompletedAssignments)));
    updatedKeys.push('uncompletedAssignments');
  }
  if (patch.hiddenZoomMeetings !== undefined) {
    setPreference('hidden_zoom_meetings', JSON.stringify(normalizeStringArray(patch.hiddenZoomMeetings)));
    updatedKeys.push('hiddenZoomMeetings');
  }
  let nextWatchedRecordings = current.watchedRecordings;
  if (patch.watchedRecordings !== undefined) {
    nextWatchedRecordings = normalizeStringArray(patch.watchedRecordings);
    setPreference('watched_recordings', JSON.stringify(nextWatchedRecordings));
    updatedKeys.push('watchedRecordings');
  }
  if (patch.watchedRecordingsAt !== undefined) {
    const prunedAt = pruneWatchedRecordingsAt(patch.watchedRecordingsAt, Date.now(), 90, nextWatchedRecordings);
    setPreference('watched_recordings_at', JSON.stringify(prunedAt));
    updatedKeys.push('watchedRecordingsAt');
  }
  if (patch.hiddenRecordings !== undefined) {
    setPreference('hidden_recordings', JSON.stringify(normalizeStringArray(patch.hiddenRecordings)));
    updatedKeys.push('hiddenRecordings');
  }
  if (patch.trackedPanoptoHosts !== undefined) {
    setPreference('tracked_panopto_hosts', JSON.stringify(normalizeNumberStringArrayMap(patch.trackedPanoptoHosts)));
    updatedKeys.push('trackedPanoptoHosts');
  }
  if (patch.coursesPanoptoStaff !== undefined) {
    setPreference('courses_panopto_staff', JSON.stringify(normalizePanoptoStaffMap(patch.coursesPanoptoStaff)));
    updatedKeys.push('coursesPanoptoStaff');
  }
  if (patch.coursesPanoptoMap !== undefined) {
    setPreference('courses_panopto_map', JSON.stringify(normalizeNumberStringMap(patch.coursesPanoptoMap)));
    updatedKeys.push('coursesPanoptoMap');
  }

  if (recordTimestamps && updatedKeys.length > 0) {
    const timestamps = readTimestamps();
    const now = Date.now();
    for (const key of updatedKeys) {
      timestamps[key] = now;
    }
    writeTimestamps(timestamps);
  }
  };

  if (typeof runInTransaction === 'function') {
    runInTransaction(runWrites);
  } else {
    runWrites();
  }

  return updatedKeys;
}

export function applyLocalSettingsPatch(
  patch: Partial<MobileAppSettings>,
  syncRemote = false
): void {
  const updatedKeys = writeSettingsToLocalStorage(patch, true);
  if (syncRemote && updatedKeys.length > 0) {
    performSettingsSync(undefined, { pushLocal: true }).catch((err) => {
      console.warn('[Mobile Sync] Background settings sync failed:', err);
    });
  }
}

/**
 * Applies a silent 14-day Panopto start-date cutoff for brand-new users ONLY
 * (never synced before and no panopto_sync_from_date preference yet).
 * Preserves existing users' `null` (All past) and any explicit user/remote value.
 */
export function applyDefaultPanoptoStartDateForNewUser(now?: Date): string | null {
  if (getPreference('panopto_sync_from_date') !== null) {
    return null;
  }
  if (getPreference('last_synced_at')) {
    return null;
  }
  const defaultDate = computePanoptoDateDaysAgo(14, now);
  applyLocalSettingsPatch({ panoptoSyncFromDate: defaultDate }, true);
  return defaultDate;
}

function packLocalSharedSettings(timestamps: Record<string, number>): SharedSettings {
  const snapshot = getLocalSettingsSnapshot();
  const localShared: SharedSettings = {};

  for (const key of SHARED_SETTINGS_KEYS) {
    const value = snapshot[key];
    const ts = timestamps[key] || 0;
    const hasNonEmptyCollection = Array.isArray(value)
      ? value.length > 0
      : typeof value === 'object' && value !== null
        ? Object.keys(value).length > 0
        : true;

    if (ts > 0 || hasNonEmptyCollection) {
      (localShared as Record<string, TrackedValue<any>>)[key] = {
        value,
        updatedAt: ts,
        deviceId: 'mobile-app',
      };
    }
  }

  return localShared;
}

function unpackMergedSettings(merged: SharedSettings, newTimestamps: Record<string, number>): void {
  const patch: Partial<MobileAppSettings> = {};

  if (merged.theme?.value !== undefined) {
    patch.theme = merged.theme.value as ThemeMode;
  }
  if (merged.themeTimeDayStart?.value !== undefined) {
    patch.themeTimeDayStart = Number(merged.themeTimeDayStart.value);
  }
  if (merged.themeTimeDayEnd?.value !== undefined) {
    patch.themeTimeDayEnd = Number(merged.themeTimeDayEnd.value);
  }
  if (merged.language?.value !== undefined) {
    patch.language = merged.language.value as SupportedLanguage;
  }

  // Support both mobile dueDate* keys and extension assignment*DaysThreshold keys by newest updatedAt
  const pickNewest = <T,>(a?: TrackedValue<T>, b?: TrackedValue<T>): TrackedValue<T> | undefined => {
    if (a?.value !== undefined && b?.value !== undefined) {
      return (a.updatedAt || 0) >= (b.updatedAt || 0) ? a : b;
    }
    return a?.value !== undefined ? a : b;
  };

  const greenCandidate = pickNewest(merged.dueDateGreenDays, merged.assignmentGreenDaysThreshold);
  if (greenCandidate?.value !== undefined) {
    patch.dueDateGreenDays = Number(greenCandidate.value);
  }
  const yellowCandidate = pickNewest(merged.dueDateYellowDays, merged.assignmentYellowDaysThreshold);
  if (yellowCandidate?.value !== undefined) {
    patch.dueDateYellowDays = Number(yellowCandidate.value);
  }

  if (merged.syncIntervalMinutes?.value !== undefined) {
    patch.syncIntervalMinutes = Number(merged.syncIntervalMinutes.value);
  }
  // Intentionally skip googleTasksEnabled on remote pull (device-local OAuth token, matches extension)
  if (merged.googleTasksListName?.value !== undefined) {
    patch.googleTasksListName = String(merged.googleTasksListName.value);
  }
  if (merged.syncWithoutDeadline?.value !== undefined) {
    patch.syncWithoutDeadline = Boolean(merged.syncWithoutDeadline.value);
  }
  if (merged.notificationsEnabled?.value !== undefined) {
    patch.notificationsEnabled = Boolean(merged.notificationsEnabled.value);
  }
  if (merged.panoptoEnabled?.value !== undefined) {
    patch.panoptoEnabled = Boolean(merged.panoptoEnabled.value);
  }
  if (merged.panoptoSyncFromDate !== undefined) {
    patch.panoptoSyncFromDate = normalizePanoptoSyncFromDate(
      typeof merged.panoptoSyncFromDate.value === 'string' ? merged.panoptoSyncFromDate.value : null
    );
  }
  if (merged.showPanoptoFolderOverride?.value !== undefined) {
    patch.showPanoptoFolderOverride = Boolean(merged.showPanoptoFolderOverride.value);
  }
  if (merged.showEmptySections?.value !== undefined) {
    patch.showEmptySections = Boolean(merged.showEmptySections.value);
  }
  if (merged.semesterProgressMode?.value !== undefined && isRecognizedSemesterProgressMode(merged.semesterProgressMode.value)) {
    patch.semesterProgressMode = normalizeSemesterProgressMode(merged.semesterProgressMode.value);
  }
  if (merged.relativeProgressEnabled?.value !== undefined) {
    patch.relativeProgressEnabled = Boolean(merged.relativeProgressEnabled.value);
  }
  if (merged.relativeProgressDays?.value !== undefined) {
    patch.relativeProgressDays = clampRelativeProgressDays(merged.relativeProgressDays.value);
  }
  if (merged.statisticsViewMode?.value === 'cards' || merged.statisticsViewMode?.value === 'list') {
    patch.statisticsViewMode = merged.statisticsViewMode.value;
  }
  if (merged.coursesViewMode?.value !== undefined) {
    patch.coursesViewMode = merged.coursesViewMode.value as CoursesViewMode;
  }
  if (merged.trackedCourseIds?.value !== undefined) {
    patch.trackedCourseIds = normalizeNumericIdArray(merged.trackedCourseIds.value);
  }
  if (merged.coursesColorMap?.value !== undefined) {
    patch.coursesColorMap = normalizeNumberStringMap(merged.coursesColorMap.value);
  }
  if (merged.coursesCustomNames?.value !== undefined) {
    patch.coursesCustomNames = normalizeNumberStringMap(merged.coursesCustomNames.value);
  }
  if (merged.hiddenAssignments?.value !== undefined) {
    patch.hiddenAssignments = normalizeIdArray(merged.hiddenAssignments.value);
  }
  if (merged.completedAssignments?.value !== undefined) {
    patch.completedAssignments = normalizeIdArray(merged.completedAssignments.value);
  }
  if (merged.uncompletedAssignments?.value !== undefined) {
    patch.uncompletedAssignments = normalizeIdArray(merged.uncompletedAssignments.value);
  }
  if (merged.hiddenZoomMeetings?.value !== undefined) {
    patch.hiddenZoomMeetings = normalizeStringArray(merged.hiddenZoomMeetings.value);
  }
  if (merged.watchedRecordings?.value !== undefined) {
    patch.watchedRecordings = normalizeStringArray(merged.watchedRecordings.value);
  }
  if (merged.watchedRecordingsAt?.value !== undefined) {
    patch.watchedRecordingsAt = pruneWatchedRecordingsAt(
      merged.watchedRecordingsAt.value,
      Date.now(),
      90,
      patch.watchedRecordings ?? getLocalSettingsSnapshot().watchedRecordings
    );
  }
  if (merged.hiddenRecordings?.value !== undefined) {
    patch.hiddenRecordings = normalizeStringArray(merged.hiddenRecordings.value);
  }
  if (merged.trackedPanoptoHosts?.value !== undefined) {
    patch.trackedPanoptoHosts = normalizeNumberStringArrayMap(merged.trackedPanoptoHosts.value);
  }
  if (merged.coursesPanoptoStaff?.value !== undefined) {
    patch.coursesPanoptoStaff = normalizePanoptoStaffMap(merged.coursesPanoptoStaff.value);
  }
  if (merged.coursesPanoptoMap?.value !== undefined) {
    patch.coursesPanoptoMap = normalizeNumberStringMap(merged.coursesPanoptoMap.value);
  }

  writeSettingsToLocalStorage(patch, false);
  writeTimestamps(newTimestamps);
}

const SETTINGS_SYNC_TTL_MS = 30_000;
const SETTINGS_SYNC_DEBOUNCE_MS = 500;
const isJestEnv =
  typeof process !== 'undefined' && Boolean(process.env?.JEST_WORKER_ID);

let lastSettingsSyncTimestamp = 0;
let lastHasRemoteTrackedResult = false;
let inFlightSettingsSync: Promise<boolean> | null = null;
let inFlightSettingsSyncEpoch = 0;
let pendingFollowUpPush = false;
let pendingDebounceTimer: ReturnType<typeof setTimeout> | null = null;
let pendingDebouncePromise: Promise<boolean> | null = null;
let pendingDebounceResolvers: ((val: boolean) => void)[] = [];
let pendingDebounceToken: string | undefined = undefined;

function readAuthSessionEpoch(): number {
  return typeof getAuthSessionEpoch === 'function' ? getAuthSessionEpoch() : 0;
}

export function resetSettingsSyncThrottle(): void {
  lastSettingsSyncTimestamp = 0;
  lastHasRemoteTrackedResult = false;
  inFlightSettingsSync = null;
  inFlightSettingsSyncEpoch = 0;
  pendingFollowUpPush = false;
  pendingDebounceToken = undefined;
  if (pendingDebounceTimer !== null) {
    clearTimeout(pendingDebounceTimer);
    pendingDebounceTimer = null;
  }
  const resolvers = pendingDebounceResolvers;
  pendingDebounceResolvers = [];
  pendingDebouncePromise = null;
  for (const resolve of resolvers) {
    resolve(false);
  }
}

async function executeSettingsSyncNow(providedToken?: string): Promise<boolean> {
  const currentEpoch = readAuthSessionEpoch();
  if (inFlightSettingsSync && inFlightSettingsSyncEpoch === currentEpoch) {
    return inFlightSettingsSync;
  }

  let run!: Promise<boolean>;
  run = (async () => {
    try {
      const token = providedToken || (await getStoredToken());
      if (!token || readAuthSessionEpoch() !== currentEpoch) return false;

      const sesskey = await getStoredSesskey();
      if (readAuthSessionEpoch() !== currentEpoch) return false;

      const client = new MoodleClient(token, undefined, {
        sesskey: sesskey || undefined,
        devMode: false,
        enableScraping: false,
      });
      const syncManager = new SettingsSyncManager(client, 'mobile-app');

      const timestamps = readTimestamps();
      const localShared = packLocalSharedSettings(timestamps);

      const merged = await syncManager.sync(localShared);
      if (readAuthSessionEpoch() !== currentEpoch) return false;

      const latestTimestamps = readTimestamps();
      const newTimestamps: Record<string, number> = { ...timestamps };
      const mergedForUnpack: SharedSettings = {};
      let hasRemoteTrackedCourses = false;

      for (const [key, tracked] of Object.entries(merged)) {
        if (!tracked) continue;
        // Never overwrite a key whose local timestamp advanced while sync was in flight
        if ((latestTimestamps[key] || 0) > (timestamps[key] || 0)) {
          newTimestamps[key] = latestTimestamps[key];
          pendingFollowUpPush = true;
          continue;
        }
        mergedForUnpack[key] = tracked;
        newTimestamps[key] = tracked.updatedAt;
        if (
          key === 'trackedCourseIds' &&
          Array.isArray(tracked.value) &&
          tracked.value.length > 0
        ) {
          hasRemoteTrackedCourses = true;
        }
      }

      unpackMergedSettings(mergedForUnpack, newTimestamps);
      lastSettingsSyncTimestamp = Date.now();
      lastHasRemoteTrackedResult = hasRemoteTrackedCourses;
      return hasRemoteTrackedCourses;
    } catch (e) {
      console.error('[Mobile Sync] Failed to sync settings:', e);
      return false;
    } finally {
      const wasActive = Boolean(run && inFlightSettingsSync === run);
      if (wasActive) {
        inFlightSettingsSync = null;
        const sameEpoch = readAuthSessionEpoch() === currentEpoch;
        if (pendingFollowUpPush && sameEpoch) {
          pendingFollowUpPush = false;
          performSettingsSync(providedToken, { pushLocal: true }).catch(() => {});
        } else if (!sameEpoch) {
          pendingFollowUpPush = false;
        }
      }
    }
  })();

  inFlightSettingsSync = run;
  inFlightSettingsSyncEpoch = currentEpoch;
  return run;
}

export async function performSettingsSync(
  providedToken?: string,
  options?: { force?: boolean; pushLocal?: boolean }
): Promise<boolean> {
  const force = Boolean(options?.force);
  const pushLocal = Boolean(options?.pushLocal);
  const currentEpoch = readAuthSessionEpoch();

  if (inFlightSettingsSync && inFlightSettingsSyncEpoch === currentEpoch) {
    if (force || pushLocal) {
      pendingFollowUpPush = true;
    }
    return inFlightSettingsSync;
  }

  if (!force && !pushLocal && lastSettingsSyncTimestamp > 0 && Date.now() - lastSettingsSyncTimestamp < SETTINGS_SYNC_TTL_MS) {
    return lastHasRemoteTrackedResult;
  }

  if (providedToken !== undefined) {
    pendingDebounceToken = providedToken;
  }

  if (force || isJestEnv) {
    if (pendingDebounceTimer !== null) {
      clearTimeout(pendingDebounceTimer);
      pendingDebounceTimer = null;
    }
    const effectiveToken = providedToken ?? pendingDebounceToken;
    pendingDebounceToken = undefined;
    const resolvers = pendingDebounceResolvers;
    pendingDebounceResolvers = [];
    pendingDebouncePromise = null;
    let result = false;
    try {
      result = await executeSettingsSyncNow(effectiveToken);
      return result;
    } finally {
      for (const resolve of resolvers) {
        resolve(result);
      }
    }
  }

  // 500ms debounce for non-forced background settings syncs
  if (!pendingDebouncePromise) {
    pendingDebouncePromise = new Promise<boolean>((resolve) => {
      pendingDebounceResolvers.push(resolve);
    });
  }

  if (pendingDebounceTimer !== null) {
    clearTimeout(pendingDebounceTimer);
  }

  const debounceEpoch = currentEpoch;
  pendingDebounceTimer = setTimeout(() => {
    pendingDebounceTimer = null;
    const resolvers = pendingDebounceResolvers;
    pendingDebounceResolvers = [];
    pendingDebouncePromise = null;
    const latestToken = pendingDebounceToken;
    pendingDebounceToken = undefined;
    if (readAuthSessionEpoch() !== debounceEpoch) {
      for (const r of resolvers) r(false);
      return;
    }
    executeSettingsSyncNow(latestToken)
      .then((res) => {
        for (const r of resolvers) r(res);
      })
      .catch(() => {
        for (const r of resolvers) r(false);
      });
  }, SETTINGS_SYNC_DEBOUNCE_MS);

  return pendingDebouncePromise;
}

export function markSettingUpdatedAndSync(keys: string[]): void {
  const timestamps = readTimestamps();
  const now = Date.now();
  for (const key of keys) {
    timestamps[key] = now;
  }
  writeTimestamps(timestamps);

  performSettingsSync(undefined, { pushLocal: true }).catch((err) => {
    console.warn('[Mobile Sync] Non-fatal settings sync error:', err);
  });
}

export async function exportConfigBackupJson(): Promise<string> {
  const snapshot = getLocalSettingsSnapshot();
  const config = {
    version: 'TauTrackerConfig-v1',
    exportedAt: new Date().toISOString(),
    trackedCourseIds: snapshot.trackedCourseIds,
    settings: {
      ...snapshot,
      assignmentGreenDaysThreshold: snapshot.dueDateGreenDays,
      assignmentYellowDaysThreshold: snapshot.dueDateYellowDays,
    },
    hiddenZoomMeetings: snapshot.hiddenZoomMeetings,
    courseColors: snapshot.coursesColorMap,
    courseNicknames: snapshot.coursesCustomNames,
  };
  return JSON.stringify(config, null, 2);
}

export async function importConfigBackupJson(
  jsonString: string,
  availableCourses?: { id: number; moodle_id?: number; name?: string }[]
): Promise<{ matchedCourseIds: number[]; importedCount: number }> {
  let data: any;
  try {
    data = JSON.parse(jsonString);
  } catch (err: any) {
    throw new Error(`Invalid JSON configuration file: ${err?.message || String(err)}`);
  }

  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    throw new Error('Invalid configuration file: root must be a JSON object.');
  }

  if (data.version && data.version !== 'TauTrackerConfig-v1') {
    throw new Error(`Unsupported configuration version: ${String(data.version)}`);
  }

  const settingsObj: Record<string, any> =
    data.settings && typeof data.settings === 'object' && !Array.isArray(data.settings)
      ? data.settings
      : {};

  const hasTrackedField = Array.isArray(data.trackedCourseIds) || Array.isArray(settingsObj.trackedCourseIds);
  const hasSettingsField = Boolean(data.settings && typeof data.settings === 'object');
  if (!hasTrackedField && !hasSettingsField) {
    const foundKeys = Object.keys(data).join(', ');
    throw new Error(`Invalid configuration file. Must contain settings or trackedCourseIds (found: ${foundKeys || 'none'}).`);
  }

  const rawTrackedIds = normalizeNumericIdArray(
    Array.isArray(data.trackedCourseIds) ? data.trackedCourseIds : settingsObj.trackedCourseIds
  );

  let matchedCourseIds: number[];
  if (availableCourses !== undefined) {
    const importedSet = new Set<number>(rawTrackedIds);
    const matchedSet = new Set<number>();
    for (const c of availableCourses) {
      const idVal = Number(c.id);
      const moodleIdVal = c.moodle_id !== undefined ? Number(c.moodle_id) : undefined;
      if (
        (Number.isFinite(idVal) && importedSet.has(idVal)) ||
        (moodleIdVal !== undefined && Number.isFinite(moodleIdVal) && importedSet.has(moodleIdVal))
      ) {
        const canonicalId = moodleIdVal !== undefined && Number.isFinite(moodleIdVal) ? moodleIdVal : idVal;
        matchedSet.add(canonicalId);
      }
    }
    matchedCourseIds = Array.from(matchedSet);
  } else {
    matchedCourseIds = rawTrackedIds;
  }

  const current = getLocalSettingsSnapshot();

  // Merge both top-level legacy keys and data.settings.* v4.1 maps
  const mergedColors: Record<number, string> = {
    ...current.coursesColorMap,
    ...normalizeNumberStringMap(data.courseColors),
    ...normalizeNumberStringMap(settingsObj.coursesColorMap),
  };

  const mergedNicknames: Record<number, string> = {
    ...current.coursesCustomNames,
    ...normalizeNumberStringMap(data.courseNicknames),
    ...normalizeNumberStringMap(settingsObj.coursesCustomNames),
  };

  const patch: Partial<MobileAppSettings> = {
    trackedCourseIds: matchedCourseIds,
    coursesColorMap: mergedColors,
    coursesCustomNames: mergedNicknames,
  };

  let importedCount = matchedCourseIds.length;

  if (typeof settingsObj.theme === 'string' && VALID_THEMES.has(settingsObj.theme)) {
    patch.theme = settingsObj.theme as ThemeMode;
    importedCount++;
  }
  if (settingsObj.themeTimeDayStart !== undefined && Number.isFinite(Number(settingsObj.themeTimeDayStart))) {
    patch.themeTimeDayStart = Number(settingsObj.themeTimeDayStart);
    importedCount++;
  }
  if (settingsObj.themeTimeDayEnd !== undefined && Number.isFinite(Number(settingsObj.themeTimeDayEnd))) {
    patch.themeTimeDayEnd = Number(settingsObj.themeTimeDayEnd);
    importedCount++;
  }
  if (settingsObj.language === 'he' || settingsObj.language === 'en') {
    patch.language = settingsObj.language;
    importedCount++;
  }

  const greenDays = settingsObj.dueDateGreenDays ?? settingsObj.assignmentGreenDaysThreshold;
  if (greenDays !== undefined && Number.isFinite(Number(greenDays))) {
    patch.dueDateGreenDays = Number(greenDays);
    importedCount++;
  }
  const yellowDays = settingsObj.dueDateYellowDays ?? settingsObj.assignmentYellowDaysThreshold;
  if (yellowDays !== undefined && Number.isFinite(Number(yellowDays))) {
    patch.dueDateYellowDays = Number(yellowDays);
    importedCount++;
  }
  if (settingsObj.syncIntervalMinutes !== undefined && Number.isFinite(Number(settingsObj.syncIntervalMinutes))) {
    patch.syncIntervalMinutes = Number(settingsObj.syncIntervalMinutes);
    importedCount++;
  }
  if (typeof settingsObj.googleTasksEnabled === 'boolean') {
    patch.googleTasksEnabled = settingsObj.googleTasksEnabled;
    importedCount++;
  }
  if (typeof settingsObj.googleTasksListName === 'string') {
    patch.googleTasksListName = settingsObj.googleTasksListName;
    importedCount++;
  }
  if (typeof settingsObj.syncWithoutDeadline === 'boolean') {
    patch.syncWithoutDeadline = settingsObj.syncWithoutDeadline;
    importedCount++;
  }
  if (typeof settingsObj.notificationsEnabled === 'boolean') {
    patch.notificationsEnabled = settingsObj.notificationsEnabled;
    importedCount++;
  }
  if (typeof settingsObj.panoptoEnabled === 'boolean') {
    patch.panoptoEnabled = settingsObj.panoptoEnabled;
    importedCount++;
  }
  if (typeof settingsObj.panoptoSyncFromDate === 'string' || settingsObj.panoptoSyncFromDate === null) {
    patch.panoptoSyncFromDate = normalizePanoptoSyncFromDate(settingsObj.panoptoSyncFromDate);
    importedCount++;
  }
  if (typeof settingsObj.showPanoptoFolderOverride === 'boolean') {
    patch.showPanoptoFolderOverride = settingsObj.showPanoptoFolderOverride;
    importedCount++;
  }
  if (typeof settingsObj.showEmptySections === 'boolean') {
    patch.showEmptySections = settingsObj.showEmptySections;
    importedCount++;
  }
  if (typeof settingsObj.semesterProgressMode === 'string' && isRecognizedSemesterProgressMode(settingsObj.semesterProgressMode)) {
    patch.semesterProgressMode = normalizeSemesterProgressMode(settingsObj.semesterProgressMode);
    importedCount++;
  }
  if (typeof settingsObj.relativeProgressEnabled === 'boolean') {
    patch.relativeProgressEnabled = settingsObj.relativeProgressEnabled;
    importedCount++;
  }
  if (settingsObj.relativeProgressDays !== undefined && Number.isFinite(Number(settingsObj.relativeProgressDays))) {
    patch.relativeProgressDays = clampRelativeProgressDays(settingsObj.relativeProgressDays);
    importedCount++;
  }
  if (settingsObj.statisticsViewMode === 'cards' || settingsObj.statisticsViewMode === 'list') {
    patch.statisticsViewMode = settingsObj.statisticsViewMode;
    importedCount++;
  }
  if (settingsObj.coursesViewMode === 'list' || settingsObj.coursesViewMode === 'cards') {
    patch.coursesViewMode = settingsObj.coursesViewMode;
    importedCount++;
  }
  if (Array.isArray(settingsObj.hiddenAssignments)) {
    patch.hiddenAssignments = normalizeIdArray(settingsObj.hiddenAssignments);
    importedCount++;
  }
  if (Array.isArray(settingsObj.completedAssignments)) {
    patch.completedAssignments = normalizeIdArray(settingsObj.completedAssignments);
    importedCount++;
  }
  if (Array.isArray(settingsObj.uncompletedAssignments)) {
    patch.uncompletedAssignments = normalizeIdArray(settingsObj.uncompletedAssignments);
    importedCount++;
  }

  const combinedHiddenZoom = [
    ...(Array.isArray(settingsObj.hiddenZoomMeetings) ? settingsObj.hiddenZoomMeetings : []),
    ...(Array.isArray(data.hiddenZoomMeetings) ? data.hiddenZoomMeetings : []),
  ];
  if (Array.isArray(settingsObj.hiddenZoomMeetings) || Array.isArray(data.hiddenZoomMeetings)) {
    patch.hiddenZoomMeetings = normalizeStringArray(combinedHiddenZoom);
    importedCount++;
  }

  if (Array.isArray(settingsObj.watchedRecordings)) {
    patch.watchedRecordings = normalizeStringArray(settingsObj.watchedRecordings);
    importedCount++;
  }
  if (settingsObj.watchedRecordingsAt && typeof settingsObj.watchedRecordingsAt === 'object') {
    patch.watchedRecordingsAt = pruneWatchedRecordingsAt(
      settingsObj.watchedRecordingsAt as Record<string, number>,
      Date.now(),
      90,
      patch.watchedRecordings ?? current.watchedRecordings
    );
    importedCount++;
  }
  if (Array.isArray(settingsObj.hiddenRecordings)) {
    patch.hiddenRecordings = normalizeStringArray(settingsObj.hiddenRecordings);
    importedCount++;
  }
  if (settingsObj.trackedPanoptoHosts && typeof settingsObj.trackedPanoptoHosts === 'object') {
    patch.trackedPanoptoHosts = normalizeNumberStringArrayMap(settingsObj.trackedPanoptoHosts);
    importedCount++;
  }
  if (settingsObj.coursesPanoptoStaff && typeof settingsObj.coursesPanoptoStaff === 'object') {
    patch.coursesPanoptoStaff = normalizePanoptoStaffMap(settingsObj.coursesPanoptoStaff);
    importedCount++;
  }
  if (settingsObj.coursesPanoptoMap && typeof settingsObj.coursesPanoptoMap === 'object') {
    patch.coursesPanoptoMap = normalizeNumberStringMap(settingsObj.coursesPanoptoMap);
    importedCount++;
  }

  applyLocalSettingsPatch(patch, false);

  // Apply wstoken cleanly if included in backup and user doesn't have one yet (or explicit token import)
  const importedToken = typeof data.wstoken === 'string' ? data.wstoken.trim() : '';
  if (importedToken) {
    try {
      const existingToken = await getStoredToken();
      if (!existingToken) {
        await saveToken(importedToken);
      }
      importedCount++;
    } catch (e) {
      console.warn('[importConfigBackupJson] Could not apply imported token:', e);
    }
  }

  // Apply custom Google OAuth settings if present
  if (typeof settingsObj.googleClientId === 'string' && settingsObj.googleClientId.trim()) {
    setPreference('google_tasks_client_id', settingsObj.googleClientId.trim());
    importedCount++;
  }

  return {
    matchedCourseIds,
    importedCount,
  };
}
