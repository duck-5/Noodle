import browser from 'webextension-polyfill';
import type { StoreVersionCheckResult } from './versionChecker.js';
import { sendMessageToBackground } from './messaging.js';
import {
  getEffectiveTheme as resolveSharedEffectiveTheme,
  createDefaultSessionKeepAliveState,
  normalizeSessionKeepAliveState,
  clearSessionCircuitBreaker,
  clampRelativeProgressDays,
  pruneWatchedRecordingsAt,
  RELATIVE_PROGRESS_DEFAULT_DAYS,
  type SessionKeepAliveState,
  type SyncResult,
  type CourseSection,
  type CourseFolder,
  type CourseLink,
  type CourseAnnouncement,
  type CourseGradeSummary,
  type CourseStaffMember,
  type CoursePanoptoStaffEntry,
} from '@tautracker/moodle-client';

export interface ExtensionSettings {
  googleTasksEnabled: boolean;
  googleTasksListName: string;
  googleClientId?: string | null;
  notificationsEnabled: boolean;
  coursesColorMap: Record<number, string>;
  coursesCustomNames: Record<number, string>;
  language: 'he' | 'en';
  assignmentGreenDaysThreshold?: number;
  assignmentYellowDaysThreshold?: number;
  theme?: 'dark' | 'noodle' | 'coffee' | 'light' | 'time' | 'system';
  themeTimeDayStart?: number;
  themeTimeDayEnd?: number;
  semesterProgressMode?: 'assignments' | 'recordings' | 'total' | 'all';
  interestedMeetings?: string[]; // Legacy array of meeting numbers
  hiddenZoomMeetings?: string[]; // Array of zoom meeting identifiers that the user explicitly hid
  showAllMeetings?: boolean;     // Toggle to show all meetings vs only interested ones
  hiddenAssignments?: Array<number | string>;  // Array of assignment ids or uids that are hidden
  completedAssignments?: Array<number | string>; // Array of assignment ids or uids that are marked as completed
  uncompletedAssignments?: Array<number | string>; // Array of assignment ids or uids marked as To Do even if submitted
  /** @deprecated Legacy setting removed from UI; Web Scraping fallback is permanently disabled. */
  scrapingEnabled?: boolean;
  syncWithoutDeadline?: boolean;
  panoptoEnabled?: boolean;
  /** Optional fixed YYYY-MM-DD start date; recordings published earlier are excluded from sync. */
  panoptoSyncFromDate?: string | null;
  showPanoptoFolderOverride?: boolean;
  coursesPanoptoMap?: Record<number, string>;
  coursesPanoptoStaff?: Record<number, CoursePanoptoStaffEntry[]>;
  watchedRecordings?: string[];
  watchedRecordingsAt?: Record<string, number>;
  hiddenRecordings?: string[];
  relativeProgressEnabled?: boolean;
  relativeProgressDays?: number;
  statisticsViewMode?: 'cards' | 'list';
  syncIntervalMinutes?: number;
  /** Machine-local setting: keep Moodle & Panopto browser web sessions alive (never synced across devices). */
  keepSessionsAlive?: boolean;
}

export const DEFAULT_SETTINGS: ExtensionSettings = {
  googleTasksEnabled: false,
  googleTasksListName: 'Noodle',
  googleClientId: null,
  notificationsEnabled: true,
  coursesColorMap: {},
  coursesCustomNames: {},
  language: 'he',
  assignmentGreenDaysThreshold: 7,
  assignmentYellowDaysThreshold: 3,
  theme: 'noodle',
  themeTimeDayStart: 7,
  themeTimeDayEnd: 17,
  interestedMeetings: [],
  hiddenZoomMeetings: [],
  showAllMeetings: false,
  hiddenAssignments: [],
  completedAssignments: [],
  uncompletedAssignments: [],
  scrapingEnabled: false, // Legacy setting kept as false for backwards storage compatibility
  syncWithoutDeadline: false,
  panoptoEnabled: true,
  panoptoSyncFromDate: null,
  showPanoptoFolderOverride: false,
  coursesPanoptoMap: {},
  coursesPanoptoStaff: {},
  watchedRecordings: [],
  watchedRecordingsAt: {},
  hiddenRecordings: [],
  relativeProgressEnabled: false,
  relativeProgressDays: RELATIVE_PROGRESS_DEFAULT_DAYS,
  statisticsViewMode: 'cards',
  syncIntervalMinutes: 60,
};

export function getEffectiveTheme(
  settings: ExtensionSettings | null
): 'dark' | 'noodle' | 'coffee' | 'light' {
  const systemScheme: 'light' | 'dark' | null =
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-color-scheme: dark)').matches
        ? 'dark'
        : 'light'
      : null;
  return resolveSharedEffectiveTheme(
    settings?.theme,
    settings?.themeTimeDayStart ?? 7,
    settings?.themeTimeDayEnd ?? 17,
    undefined,
    systemScheme
  );
}

export async function getStoredToken(): Promise<string | null> {
  const res = (await browser.storage.local.get('wstoken')) as { wstoken?: string };
  return res.wstoken || null;
}

export async function setStoredToken(token: string | null): Promise<void> {
  if (token === null) {
    await browser.storage.local.remove('wstoken');
  } else {
    await browser.storage.local.set({ wstoken: token });
  }
}

export async function getStoredSesskey(): Promise<string | null> {
  const res = (await browser.storage.local.get('sesskey')) as { sesskey?: string };
  return res.sesskey || null;
}

export async function setStoredSesskey(sesskey: string | null): Promise<void> {
  if (sesskey === null) {
    await browser.storage.local.remove('sesskey');
  } else {
    await browser.storage.local.set({ sesskey });
  }
}

export const SESSION_KEEP_ALIVE_STATE_KEY = 'sessionKeepAliveState';

export function resolveKeepSessionsAliveEnabled(
  settings: Pick<ExtensionSettings, 'keepSessionsAlive'> | null | undefined,
  hasCredentials: boolean
): boolean {
  if (settings?.keepSessionsAlive === false) return false;
  if (settings?.keepSessionsAlive === true) return true;
  return hasCredentials;
}

export async function getSessionKeepAliveState(): Promise<SessionKeepAliveState> {
  const res = (await browser.storage.local.get(SESSION_KEEP_ALIVE_STATE_KEY).catch(() => ({}))) as {
    sessionKeepAliveState?: unknown;
  };
  return res.sessionKeepAliveState !== undefined
    ? normalizeSessionKeepAliveState(res.sessionKeepAliveState)
    : createDefaultSessionKeepAliveState();
}

export async function setSessionKeepAliveState(state: SessionKeepAliveState): Promise<void> {
  await browser.storage.local.set({
    [SESSION_KEEP_ALIVE_STATE_KEY]: normalizeSessionKeepAliveState(state),
  });
}

export async function clearSessionKeepAliveState(): Promise<void> {
  await browser.storage.local.remove(SESSION_KEEP_ALIVE_STATE_KEY);
}

export async function getMoodleCredentials(): Promise<{ username?: string; idNumber?: string; password?: string } | null> {
  const res = (await browser.storage.local.get('moodleCredentials')) as {
    moodleCredentials?: { username?: string; idNumber?: string; password?: string };
  };
  
  return res.moodleCredentials || null;
}

export async function setMoodleCredentials(credentials: { username?: string; idNumber?: string; password?: string } | null): Promise<void> {
  if (credentials === null) {
    await browser.storage.local.remove('moodleCredentials');
  } else {
    await browser.storage.local.set({ moodleCredentials: credentials });
    if (credentials.username && credentials.password) {
      const currentState = await getSessionKeepAliveState();
      if (
        currentState.credentialsInvalidatedAt !== null ||
        currentState.lastErrorCategory !== null ||
        currentState.consecutiveTransientFailures > 0 ||
        currentState.nextRetryAt !== null
      ) {
        await setSessionKeepAliveState(clearSessionCircuitBreaker(currentState));
      }
    }
  }
}

export async function getTrackedCourseIds(): Promise<number[]> {
  const res = (await browser.storage.sync.get('trackedCourseIds')) as { trackedCourseIds?: number[] };
  return res.trackedCourseIds || [];
}

let settingsSyncTimer: ReturnType<typeof setTimeout> | null = null;
let settingsWriteChain: Promise<void> = Promise.resolve();

function scheduleSettingsSyncBroadcast() {
  if (settingsSyncTimer) {
    clearTimeout(settingsSyncTimer);
  }
  settingsSyncTimer = setTimeout(() => {
    settingsSyncTimer = null;
    void sendMessageToBackground({ type: 'SYNC_SETTINGS' }).catch(() => {});
  }, 600);
}

export function setTrackedCourseIds(ids: number[], skipSync = false): Promise<void> {
  const run = async () => {
    await browser.storage.sync.set({ trackedCourseIds: ids });
    if (!skipSync) {
      const timestamps = await getSettingsTimestamps();
      timestamps['trackedCourseIds'] = Date.now();
      await setSettingsTimestamps(timestamps);
      scheduleSettingsSyncBroadcast();
    }
  };
  const next = settingsWriteChain.then(run, run);
  settingsWriteChain = next;
  return next;
}

export async function getCachedSyncResult(): Promise<SyncResult | null> {
  const res = (await browser.storage.local.get('cachedSyncResult')) as { cachedSyncResult?: SyncResult };
  return res.cachedSyncResult || null;
}

export async function setCachedSyncResult(result: SyncResult): Promise<void> {
  await browser.storage.local.set({ cachedSyncResult: result });
}

export async function getCachedSections(): Promise<CourseSection[]> {
  const result = await getCachedSyncResult();
  return result?.sections || [];
}

export async function getCachedFolders(): Promise<CourseFolder[]> {
  const result = await getCachedSyncResult();
  return result?.folders || [];
}

export async function getCachedLinks(): Promise<CourseLink[]> {
  const result = await getCachedSyncResult();
  return result?.links || [];
}

export async function getCachedAnnouncements(): Promise<CourseAnnouncement[]> {
  const result = await getCachedSyncResult();
  return result?.announcements || [];
}

export async function getCachedGradeSummaries(): Promise<Record<number, CourseGradeSummary>> {
  const result = await getCachedSyncResult();
  return result?.gradeSummaries || {};
}

export async function getCachedCourseStaff(): Promise<Record<number, CourseStaffMember[]>> {
  const res = (await browser.storage.local.get('cachedCourseStaff').catch(() => ({}))) as {
    cachedCourseStaff?: Record<number, CourseStaffMember[]>;
  };
  return res.cachedCourseStaff || {};
}

export async function setCachedCourseStaff(
  staffMap: Record<number, CourseStaffMember[]>
): Promise<void> {
  await browser.storage.local.set({ cachedCourseStaff: staffMap });
}

export async function mergeCachedCourseStaff(
  patch?: Record<number, CourseStaffMember[]>
): Promise<Record<number, CourseStaffMember[]>> {
  const current = await getCachedCourseStaff();
  if (!patch || Object.keys(patch).length === 0) return current;
  const merged: Record<number, CourseStaffMember[]> = { ...current };
  for (const [k, members] of Object.entries(patch)) {
    if (Array.isArray(members) && members.length > 0) {
      merged[Number(k)] = members;
    }
  }
  await setCachedCourseStaff(merged);
  return merged;
}

export async function getSettingsTimestamps(): Promise<Record<string, number>> {
  const [syncRes, localRes] = await Promise.all([
    browser.storage.sync.get('settings_timestamps').catch(() => ({})) as Promise<{
      settings_timestamps?: Record<string, number>;
    }>,
    browser.storage.local.get('settings_timestamps_local').catch(() => ({})) as Promise<{
      settings_timestamps_local?: Record<string, number>;
    }>,
  ]);
  const merged: Record<string, number> = { ...(syncRes.settings_timestamps || {}) };
  for (const [k, ts] of Object.entries(localRes.settings_timestamps_local || {})) {
    if (typeof ts === 'number' && ts > (merged[k] || 0)) {
      merged[k] = ts;
    }
  }
  return merged;
}

export async function setSettingsTimestamps(timestamps: Record<string, number>): Promise<void> {
  await browser.storage.local.set({ settings_timestamps_local: timestamps }).catch(() => {});
  try {
    await browser.storage.sync.set({ settings_timestamps: timestamps });
  } catch (e) {
    console.warn('[storage] storage.sync settings_timestamps write failed (quota?); keeping local copy.', e);
    await browser.storage.sync.remove('settings_timestamps').catch(() => {});
  }
}

export async function getSettings(): Promise<ExtensionSettings> {
  const [syncRes, localRes] = await Promise.all([
    browser.storage.sync.get(['settings', 'settings_timestamps']).catch(() => ({})) as Promise<{
      settings?: Partial<ExtensionSettings>;
      settings_timestamps?: Record<string, number>;
    }>,
    browser.storage.local.get(['settings_local', 'settings_timestamps_local']).catch(() => ({})) as Promise<{
      settings_local?: Partial<ExtensionSettings>;
      settings_timestamps_local?: Record<string, number>;
    }>,
  ]);

  const syncSettings = (syncRes.settings || {}) as Record<string, unknown>;
  const localSettings = (localRes.settings_local || {}) as Record<string, unknown>;
  const syncTs = syncRes.settings_timestamps || {};
  const localTs = localRes.settings_timestamps_local || {};

  const merged: ExtensionSettings = { ...DEFAULT_SETTINGS };
  const mergedRec = merged as unknown as Record<string, unknown>;
  const allKeys = new Set<string>([
    ...Object.keys(syncSettings),
    ...Object.keys(localSettings),
  ]);

  for (const k of allKeys) {
    if (k === 'keepSessionsAlive') continue;
    const hasSync =
      Object.prototype.hasOwnProperty.call(syncSettings, k) && syncSettings[k] !== undefined;
    const hasLocal =
      Object.prototype.hasOwnProperty.call(localSettings, k) && localSettings[k] !== undefined;
    if (hasSync && hasLocal) {
      mergedRec[k] = (syncTs[k] || 0) > (localTs[k] || 0) ? syncSettings[k] : localSettings[k];
    } else if (hasSync) {
      mergedRec[k] = syncSettings[k];
    } else if (hasLocal) {
      mergedRec[k] = localSettings[k];
    }
  }

  // keepSessionsAlive is strictly machine-local: never allow storage.sync to inject or override it.
  if (typeof localRes.settings_local?.keepSessionsAlive === 'boolean') {
    merged.keepSessionsAlive = localRes.settings_local.keepSessionsAlive;
  } else {
    delete merged.keepSessionsAlive;
  }
  return merged;
}

async function persistSettingsPatch(
  current: ExtensionSettings,
  patch: Partial<ExtensionSettings>,
  skipSync: boolean
): Promise<ExtensionSettings> {
  const merged = { ...current, ...patch };
  if (merged.relativeProgressDays !== undefined) {
    merged.relativeProgressDays = clampRelativeProgressDays(merged.relativeProgressDays);
  }
  if (merged.watchedRecordingsAt !== undefined) {
    merged.watchedRecordingsAt = pruneWatchedRecordingsAt(
      merged.watchedRecordingsAt,
      Date.now(),
      90,
      merged.watchedRecordings
    );
  }
  await browser.storage.local.set({ settings_local: merged }).catch(() => {});
  const syncPayload: Partial<ExtensionSettings> = { ...merged };
  delete syncPayload.keepSessionsAlive;
  try {
    await browser.storage.sync.set({ settings: syncPayload });
  } catch (e) {
    // storage.sync has a small per-item quota (8 KB in Chromium). Growing lists such as
    // watchedRecordings / completedAssignments can exceed it. If the write fails, drop the
    // stale sync copy so it can't shadow the fresh local copy in getSettings(); cross-device
    // sync still happens through the Moodle NOODLE_SYNC_DATA store.
    console.warn('[storage] storage.sync settings write failed (quota?); using local copy only.', e);
    await browser.storage.sync.remove('settings').catch(() => {});
  }

  if (!skipSync) {
    // Only update timestamps for keys whose normalized value actually changed (skip machine-local keys)
    const timestamps = await getSettingsTimestamps();
    const now = Date.now();
    let changed = false;
    const keysToCheck = new Set<string>(Object.keys(patch));
    if (merged.watchedRecordingsAt !== undefined) {
      keysToCheck.add('watchedRecordingsAt');
    }
    for (const key of keysToCheck) {
      if (key === 'keepSessionsAlive') continue;
      const prevVal = (current as unknown as Record<string, unknown>)[key];
      const nextVal = (merged as unknown as Record<string, unknown>)[key];
      if (JSON.stringify(prevVal) !== JSON.stringify(nextVal)) {
        timestamps[key] = now;
        changed = true;
      }
    }
    if (changed) {
      await setSettingsTimestamps(timestamps);
      scheduleSettingsSyncBroadcast();
    }
  }

  return merged;
}

export function updateSettings(
  updater: (current: ExtensionSettings) => Partial<ExtensionSettings>,
  skipSync = false
): Promise<ExtensionSettings> {
  const run = async (): Promise<ExtensionSettings> => {
    const current = await getSettings();
    const patch = updater(current);
    return await persistSettingsPatch(current, patch, skipSync);
  };
  const next = settingsWriteChain.then(run, run);
  settingsWriteChain = next.then(
    () => undefined,
    () => undefined
  );
  return next;
}

export function setSettings(settings: Partial<ExtensionSettings>, skipSync = false): Promise<void> {
  return updateSettings(() => settings, skipSync).then(() => undefined);
}

export function getGoogleOAuthRedirectUrl(): string {
  let redirectUrl = '';
  try {
    if (typeof browser.identity?.getRedirectURL === 'function') {
      redirectUrl = browser.identity.getRedirectURL();
    }
  } catch {
    // Ignore context without identity API
  }

  if (!redirectUrl) {
    redirectUrl = `https://${browser.runtime.id}.chromiumapp.org/`;
  }

  // Firefox Loopback RFC 8252 support for Google OAuth:
  // Google rejects *.extensions.allizom.org due to required domain verification.
  // Firefox 86+ intercepts http://127.0.0.1/mozoauth2/<subdomain> locally,
  // which Google Cloud Console allows without domain ownership proof.
  if (redirectUrl.includes('.extensions.allizom.org')) {
    const subdomain = redirectUrl.replace('https://', '').split('.')[0];
    redirectUrl = `http://127.0.0.1/mozoauth2/${subdomain}`;
  }

  return redirectUrl;
}

// --------------------------------------------------------------------------
// Machine-Local Filesystem Sync Storage (NEVER synced via storage.sync or Moodle)
// --------------------------------------------------------------------------

export interface LocalFsConfig {
  enabled: boolean;
  rootLabel: string | null;
  includeAssignments: boolean;
  includeSubmissions: boolean;
  autoResyncMissingFiles: boolean;
  useCourseNicknames: boolean;
  maxFileSizeMb: number;
  speedProfile: 'safe' | 'moderate';
}

export const DEFAULT_LOCAL_FS_CONFIG: LocalFsConfig = {
  enabled: false,
  rootLabel: null,
  includeAssignments: true,
  includeSubmissions: false,
  autoResyncMissingFiles: false,
  useCourseNicknames: true,
  maxFileSizeMb: 100,
  speedProfile: 'safe',
};

export interface LocalFsManifestRecord {
  moodleFileId: string;
  relativePath: string;
  lastModified: number;
  size?: number;
  canonicalUrlPath?: string;
  syncedAt?: number;
  downloadId?: number;
  origin?: 'fsa' | 'download' | 'scan';
}

export interface LocalFsManifestStore {
  files: Record<string, LocalFsManifestRecord>;
  courseFolderNames: Record<number, string>;
}

export interface LocalFsQueueItem {
  moodleFileId: string;
  courseId: number;
  sourceCourseId: number;
  relativePath: string;
  fileName: string;
  fileUrl: string;
  canonicalUrlPath: string;
  fileSize: number;
  timeModified: number;
  reason: 'new' | 'updated' | 'missing';
  attempts: number;
  nextRetryAt?: number;
  lastError?: string;
}

export interface LocalFsLogEntry {
  moodleFileId: string;
  fileName: string;
  relativePath: string;
  status: 'failed' | 'skipped_too_large';
  message: string;
  timestamp: number;
}

export type LocalFsStateKind =
  | 'idle'
  | 'syncing'
  | 'paused'
  | 'cooldown'
  | 'needs_permission'
  | 'needs_auth'
  | 'error';

export interface LocalFsStatus {
  state: LocalFsStateKind;
  backendType: 'fsa' | 'downloads';
  isInitialBulkMode: boolean;
  totalQueued: number;
  completedInCycle: number;
  plannedTotal?: number;
  pendingCount?: number;
  failedCount: number;
  skippedTooLargeCount: number;
  syncedCountTotal: number;
  currentFilePath?: string | null;
  pausedUntil?: number | null;
  lastSyncAt?: number | null;
  lastError?: string | null;
  logs: LocalFsLogEntry[];
}

export const DEFAULT_LOCAL_FS_STATUS: LocalFsStatus = {
  state: 'idle',
  backendType: 'fsa',
  isInitialBulkMode: false,
  totalQueued: 0,
  completedInCycle: 0,
  plannedTotal: 0,
  pendingCount: 0,
  failedCount: 0,
  skippedTooLargeCount: 0,
  syncedCountTotal: 0,
  currentFilePath: null,
  pausedUntil: null,
  lastSyncAt: null,
  lastError: null,
  logs: [],
};

export async function getLocalFsConfig(): Promise<LocalFsConfig> {
  const res = (await browser.storage.local.get('localFsConfig').catch(() => ({}))) as {
    localFsConfig?: Partial<LocalFsConfig>;
  };
  return { ...DEFAULT_LOCAL_FS_CONFIG, ...res.localFsConfig };
}

export async function setLocalFsConfig(patch: Partial<LocalFsConfig>): Promise<LocalFsConfig> {
  const current = await getLocalFsConfig();
  const merged = { ...current, ...patch };
  await browser.storage.local.set({ localFsConfig: merged });
  return merged;
}

export async function getLocalFsManifest(): Promise<LocalFsManifestStore> {
  const res = (await browser.storage.local.get('localFsManifest').catch(() => ({}))) as {
    localFsManifest?: Partial<LocalFsManifestStore>;
  };
  return {
    files: res.localFsManifest?.files || {},
    courseFolderNames: res.localFsManifest?.courseFolderNames || {},
  };
}

export async function setLocalFsManifest(manifest: LocalFsManifestStore): Promise<void> {
  await browser.storage.local.set({ localFsManifest: manifest });
}

export async function getLocalFsQueue(): Promise<LocalFsQueueItem[]> {
  const res = (await browser.storage.local.get('localFsQueue').catch(() => ({}))) as {
    localFsQueue?: LocalFsQueueItem[];
  };
  return Array.isArray(res.localFsQueue) ? res.localFsQueue : [];
}

export async function setLocalFsQueue(queue: LocalFsQueueItem[]): Promise<void> {
  await browser.storage.local.set({ localFsQueue: queue });
}

export async function getLocalFsStatus(): Promise<LocalFsStatus> {
  const res = (await browser.storage.local.get('localFsStatus').catch(() => ({}))) as {
    localFsStatus?: Partial<LocalFsStatus>;
  };
  return {
    ...DEFAULT_LOCAL_FS_STATUS,
    ...res.localFsStatus,
    logs: Array.isArray(res.localFsStatus?.logs) ? res.localFsStatus!.logs : [],
  };
}

export async function setLocalFsStatus(patch: Partial<LocalFsStatus>): Promise<LocalFsStatus> {
  const current = await getLocalFsStatus();
  const merged: LocalFsStatus = {
    ...current,
    ...patch,
    logs: patch.logs !== undefined ? patch.logs : current.logs,
  };
  await browser.storage.local.set({ localFsStatus: merged });
  return merged;
}

export const STORE_UPDATE_STATUS_KEY = 'storeUpdateStatus';
export const DISMISSED_UPDATE_VERSION_KEY = 'dismissedUpdateVersion';

export async function getStoreUpdateStatus(): Promise<StoreVersionCheckResult | null> {
  const res = (await browser.storage.local.get(STORE_UPDATE_STATUS_KEY).catch(() => ({}))) as {
    storeUpdateStatus?: StoreVersionCheckResult;
  };
  return res.storeUpdateStatus || null;
}

export async function setStoreUpdateStatus(status: StoreVersionCheckResult | null): Promise<void> {
  if (!status) {
    await browser.storage.local.remove(STORE_UPDATE_STATUS_KEY);
    return;
  }
  await browser.storage.local.set({ [STORE_UPDATE_STATUS_KEY]: status });
}

export async function getDismissedUpdateVersion(): Promise<string | null> {
  const res = (await browser.storage.local.get(DISMISSED_UPDATE_VERSION_KEY).catch(() => ({}))) as {
    dismissedUpdateVersion?: string;
  };
  return res.dismissedUpdateVersion || null;
}

export async function setDismissedUpdateVersion(version: string | null): Promise<void> {
  if (!version) {
    await browser.storage.local.remove(DISMISSED_UPDATE_VERSION_KEY);
    return;
  }
  await browser.storage.local.set({ [DISMISSED_UPDATE_VERSION_KEY]: version });
}

// --------------------------------------------------------------------------
// What's New ("Last Seen") Sync Snapshot (local-only per browser profile)
// --------------------------------------------------------------------------

export const LAST_SEEN_SNAPSHOT_KEY = 'last_seen_snapshot_local';

export interface LastSeenSnapshot {
  capturedAt: string;
  courseIds?: number[];
  grades: Record<string, number | string>;
  files: string[];
  recordings: string[];
  deadlines: Record<string, string | null>;
}

export async function getLastSeenSnapshot(): Promise<LastSeenSnapshot | null> {
  const res = (await browser.storage.local.get(LAST_SEEN_SNAPSHOT_KEY).catch(() => ({}))) as {
    last_seen_snapshot_local?: LastSeenSnapshot;
  };
  return res.last_seen_snapshot_local || null;
}

export async function setLastSeenSnapshot(snapshot: LastSeenSnapshot | null): Promise<void> {
  if (!snapshot) {
    await browser.storage.local.remove(LAST_SEEN_SNAPSHOT_KEY);
    return;
  }
  await browser.storage.local.set({ [LAST_SEEN_SNAPSHOT_KEY]: snapshot });
}
