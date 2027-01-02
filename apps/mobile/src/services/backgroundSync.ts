import { Platform } from 'react-native';
import {
  CookieJar,
  canAttemptAutoReauth,
  classifySsoLoginErrorCategory,
  ensurePanoptoAuthenticated,
  recordAutoReauthFailure,
  recordAutoReauthSuccess,
  runSync,
  RunSyncOptions,
  SmartProgressCalculator,
  SyncProgressState,
  SyncResult,
  SyncScope,
} from '@tautracker/moodle-client';
import {
  ensurePanoptoSsoNative,
  flushCookiesNative,
  isNoodleNativeAvailable,
} from './nativeBridge';
import {
  getLocalSettingsSnapshot,
  performSettingsSync,
} from './settingsSyncService';
import {
  getAssignments,
  getCourseStaffMap,
  getPreference,
  getTrackedCourses,
  removePreference,
  saveSyncResultToDatabase,
  setPreference,
} from './database';
import {
  notifyNewAssignments,
  scheduleDeadlineNotifications,
} from './notifications';
import { performGoogleTasksSync } from './googleTasks';
import {
  clearCredentials,
  getAuthSessionEpoch,
  getStoredCredentials,
  getStoredSesskey,
  getStoredToken,
  renewTokenSilently,
  saveSesskey,
  saveToken,
} from './auth';
import {
  getMobileSessionKeepAliveState,
  saveMobileSessionKeepAliveState,
  tripMobileInvalidCredentialsBreaker,
} from './sessionKeepAliveStore';
import { MOCK_COURSE_ID } from './mockCourse';

const BACKGROUND_SYNC_TASK = 'NOODLE_BACKGROUND_SYNC';
const BG_SYNC_INTERVAL_PREF = 'bg_sync_registered_interval_min';
const BG_SYNC_ENGINE_PREF = 'bg_sync_engine_v2';
const LAST_BG_SYNC_ATTEMPT_PREF = 'bg_sync_last_attempt_at';
const LAST_BG_SYNC_AT_PREF = 'last_background_sync_at';
const LAST_BG_SYNC_STATUS_PREF = 'last_background_sync_status';
const DISCOVERED_PANOPTO_FOLDERS_PREF = 'discovered_panopto_folders_cache';
const PANOPTO_DISCOVERED_MIGRATED_PREF = 'panopto_discovered_cache_migrated_v1';

let activeForegroundSyncPromise: Promise<SyncResult> | null = null;
let activeForegroundSyncScope: SyncScope | null = null;
let activeForegroundSyncPanoptoEnabled: boolean | null = null;
let activeForegroundSyncFromDate: string | null | undefined = undefined;
let activeForegroundSyncStartEpoch = 0;
let activeForegroundSyncStartAuthEpoch = 0;
let activeForegroundSyncTrackedKey = '';
let activeForegroundSyncEpoch = 0;

export function invalidateActiveSyncSession(): void {
  activeForegroundSyncEpoch += 1;
  activeForegroundSyncPromise = null;
  activeForegroundSyncScope = null;
  activeForegroundSyncPanoptoEnabled = null;
  activeForegroundSyncFromDate = undefined;
  activeForegroundSyncTrackedKey = '';
}

function getBackgroundModules(): {
  BackgroundTask: typeof import('expo-background-task') | null;
  BackgroundFetch: typeof import('expo-background-fetch') | null;
  TaskManager: typeof import('expo-task-manager') | null;
} {
  if (Platform.OS === 'web') {
    return { BackgroundTask: null, BackgroundFetch: null, TaskManager: null };
  }
  let BackgroundTask: typeof import('expo-background-task') | null = null;
  let BackgroundFetch: typeof import('expo-background-fetch') | null = null;
  let TaskManager: typeof import('expo-task-manager') | null = null;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    BackgroundTask = require('expo-background-task');
  } catch {}
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    BackgroundFetch = require('expo-background-fetch');
  } catch {}
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    TaskManager = require('expo-task-manager');
  } catch {}
  return { BackgroundTask, BackgroundFetch, TaskManager };
}

export async function getMoodleToken(): Promise<string | null> {
  return await getStoredToken();
}

export async function setMoodleToken(token: string | null): Promise<void> {
  await saveToken(token as any);
}

export async function getTrackedCourseIdsFromDb(): Promise<number[]> {
  try {
    const rows = getTrackedCourses(true);
    if (Array.isArray(rows) && rows.length > 0) {
      return rows.map((r) => r.moodle_id);
    }
    return getLocalSettingsSnapshot().trackedCourseIds;
  } catch (e) {
    console.error('getTrackedCourseIdsFromDb error:', e);
    return [];
  }
}

export function isTokenAuthError(err: unknown): boolean {
  const e =
    err && typeof err === 'object'
      ? (err as { errorcode?: string; exception?: string; message?: string })
      : null;
  const code = String(e?.errorcode || '').toLowerCase();
  const msg = String(typeof err === 'string' ? err : e?.message || '').toLowerCase();
  return (
    code === 'invalidtoken' ||
    code === 'accessexception' ||
    code === 'auth_session_expired' ||
    msg.includes('invalidtoken') ||
    msg.includes('accessexception') ||
    msg.includes('invalid token')
  );
}

export function getCachedDiscoveredPanoptoFolders(): Record<number, string> {
  const raw = getPreference(DISCOVERED_PANOPTO_FOLDERS_PREF);
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: Record<number, string> = {};
    for (const [k, v] of Object.entries(parsed)) {
      const cid = Number(k);
      if (Number.isInteger(cid) && cid > 0 && typeof v === 'string' && v.trim().length > 0) {
        out[cid] = v.trim();
      }
    }
    return out;
  } catch {
    return {};
  }
}

export function migrateLegacyDiscoveredPanoptoFolders(): boolean {
  if (getPreference(PANOPTO_DISCOVERED_MIGRATED_PREF) === 'true') {
    return false;
  }

  let migrated = false;
  try {
    const rawMap = getPreference('courses_panopto_map');
    const rawTimestamps = getPreference('settings_timestamps');

    let parsedMap: Record<string, unknown> | null = null;
    if (rawMap) {
      try {
        const candidate = JSON.parse(rawMap);
        if (candidate && typeof candidate === 'object' && !Array.isArray(candidate)) {
          parsedMap = candidate as Record<string, unknown>;
        }
      } catch {
        parsedMap = null;
      }
    }

    let timestamps: Record<string, unknown> | null = null;
    if (rawTimestamps) {
      try {
        const candidate = JSON.parse(rawTimestamps);
        if (candidate && typeof candidate === 'object' && !Array.isArray(candidate)) {
          timestamps = candidate as Record<string, unknown>;
        }
      } catch {
        timestamps = null;
      }
    }

    const validEntries: Record<number, string> = {};
    if (parsedMap) {
      for (const [k, v] of Object.entries(parsedMap)) {
        if (k.trim().length === 0) continue;
        const cid = Number(k);
        if (Number.isInteger(cid) && cid > 0 && typeof v === 'string' && v.trim().length > 0) {
          validEntries[cid] = v.trim();
        }
      }
    }

    if (
      Object.keys(validEntries).length > 0 &&
      !(Number(timestamps?.coursesPanoptoMap) > 0)
    ) {
      const merged = {
        ...getCachedDiscoveredPanoptoFolders(),
        ...validEntries,
      };
      setPreference(DISCOVERED_PANOPTO_FOLDERS_PREF, JSON.stringify(merged));
      setPreference('courses_panopto_map', '{}');
      migrated = true;
    }
  } finally {
    setPreference(PANOPTO_DISCOVERED_MIGRATED_PREF, 'true');
  }

  return migrated;
}

export function persistDiscoveredPanoptoFolders(
  discovered?: Record<number, string>
): Record<number, string> {
  const manualOverrides = getLocalSettingsSnapshot().coursesPanoptoMap;
  const cachedDiscovered = getCachedDiscoveredPanoptoFolders();
  if (!discovered || Object.keys(discovered).length === 0) {
    return { ...cachedDiscovered, ...manualOverrides };
  }

  const sanitizedDiscovered: Record<number, string> = {};
  for (const [cidKey, folderId] of Object.entries(discovered)) {
    if (cidKey.trim().length === 0) continue;
    const cid = Number(cidKey);
    if (
      Number.isInteger(cid) &&
      cid > 0 &&
      typeof folderId === 'string' &&
      folderId.trim().length > 0
    ) {
      sanitizedDiscovered[cid] = folderId.trim();
    }
  }
  if (Object.keys(sanitizedDiscovered).length === 0) {
    return { ...cachedDiscovered, ...manualOverrides };
  }

  // Persist auto-discovered folder UUIDs in a local-only cache separate from manual overrides
  // so Tier 1B fallback remains active and cross-device settings sync is not polluted.
  const nextDiscovered: Record<number, string> = {
    ...cachedDiscovered,
    ...sanitizedDiscovered,
  };
  let changed = false;
  for (const [k, v] of Object.entries(sanitizedDiscovered)) {
    const cid = Number(k);
    if (cachedDiscovered[cid] !== v) {
      changed = true;
      break;
    }
  }
  if (changed) {
    setPreference(DISCOVERED_PANOPTO_FOLDERS_PREF, JSON.stringify(nextDiscovered));
  }
  return {
    ...nextDiscovered,
    ...manualOverrides, // Manual overrides always take precedence
  };
}

function extractTokenValue(renewed: unknown): string | null {
  if (typeof renewed === 'string' && renewed.trim().length > 0) {
    return renewed.trim();
  }
  if (renewed && typeof renewed === 'object' && typeof (renewed as { token?: string }).token === 'string') {
    const tok = (renewed as { token: string }).token.trim();
    return tok.length > 0 ? tok : null;
  }
  return null;
}

export interface ForegroundSyncExecutionOptions {
  awaitPostSyncSideEffects?: boolean;
  initialToken?: string;
}

function getSortedTrackedKey(): string {
  try {
    const rows = typeof getTrackedCourses === 'function' ? getTrackedCourses() : [];
    return rows
      .map((r: unknown) =>
        typeof r === 'number'
          ? r
          : (r as { course_moodle_id?: number; id?: number })?.course_moodle_id
      )
      .filter((id): id is number => typeof id === 'number' && Number.isFinite(id))
      .sort((a, b) => a - b)
      .join(',');
  } catch {
    return '';
  }
}

export async function triggerForegroundSync(
  onProgressState?: (state: SyncProgressState) => void,
  onPartialResult?: (partial: Partial<SyncResult>) => void,
  scope: SyncScope = 'all',
  executionOptions?: ForegroundSyncExecutionOptions
): Promise<SyncResult> {
  while (activeForegroundSyncPromise) {
    const snap = typeof getLocalSettingsSnapshot === 'function' ? getLocalSettingsSnapshot() : null;
    const activeScope = activeForegroundSyncScope || 'all';
    const currentTrackedKey = getSortedTrackedKey();
    const epochMatches =
      activeForegroundSyncStartEpoch === activeForegroundSyncEpoch &&
      activeForegroundSyncStartAuthEpoch === readAuthSessionEpoch();
    const scopeCovers =
      activeScope === scope ||
      (activeScope === 'all' &&
        (scope === 'assignments' || (scope === 'recordings' && Boolean(activeForegroundSyncPanoptoEnabled))));
    const configUnchanged =
      (snap === null ||
        (activeForegroundSyncPanoptoEnabled === snap.panoptoEnabled &&
          activeForegroundSyncFromDate === (snap.panoptoSyncFromDate ?? null))) &&
      activeForegroundSyncTrackedKey === currentTrackedKey;

    if (epochMatches && scopeCovers && configUnchanged) {
      return await activeForegroundSyncPromise;
    }
    await activeForegroundSyncPromise.catch(() => {});
  }

  const snapAtStart = typeof getLocalSettingsSnapshot === 'function' ? getLocalSettingsSnapshot() : null;
  const startSyncEpoch = activeForegroundSyncEpoch;
  const startAuthEpoch = readAuthSessionEpoch();
  const startTrackedKey = getSortedTrackedKey();
  const run = runForegroundSyncInternal(
    onProgressState,
    onPartialResult,
    scope,
    executionOptions
  );
  activeForegroundSyncPromise = run;
  activeForegroundSyncScope = scope;
  activeForegroundSyncPanoptoEnabled = snapAtStart ? snapAtStart.panoptoEnabled : null;
  activeForegroundSyncFromDate = snapAtStart ? (snapAtStart.panoptoSyncFromDate ?? null) : undefined;
  activeForegroundSyncStartEpoch = startSyncEpoch;
  activeForegroundSyncStartAuthEpoch = startAuthEpoch;
  activeForegroundSyncTrackedKey = startTrackedKey;
  try {
    return await run;
  } finally {
    if (activeForegroundSyncPromise === run) {
      activeForegroundSyncPromise = null;
      activeForegroundSyncScope = null;
      activeForegroundSyncPanoptoEnabled = null;
      activeForegroundSyncFromDate = undefined;
      activeForegroundSyncTrackedKey = '';
    }
  }
}

function readAuthSessionEpoch(): number {
  return typeof getAuthSessionEpoch === 'function' ? getAuthSessionEpoch() : 0;
}

async function runForegroundSyncInternal(
  onProgressState?: (state: SyncProgressState) => void,
  onPartialResult?: (partial: Partial<SyncResult>) => void,
  scope: SyncScope = 'all',
  executionOptions?: ForegroundSyncExecutionOptions
): Promise<SyncResult> {
  const startSyncEpoch = activeForegroundSyncEpoch;
  const startAuthEpoch = readAuthSessionEpoch();
  const isSessionStale = () =>
    activeForegroundSyncEpoch !== startSyncEpoch ||
    readAuthSessionEpoch() !== startAuthEpoch;
  const assertSessionActive = () => {
    if (isSessionStale()) {
      throw new Error('Sync cancelled due to account logout.');
    }
  };

  let token: string | null = executionOptions?.initialToken?.trim() || (await getMoodleToken());
  assertSessionActive();
  if (!token) {
    const renewed = extractTokenValue(await renewTokenSilently());
    assertSessionActive();
    if (renewed) {
      token = renewed;
    }
  }
  if (!token) {
    throw new Error('Moodle token not configured.');
  }

  let highestPercent = 0;
  let latestState: SyncProgressState = {
    percent: 0,
    stage: 'init',
    message: 'Starting sync...',
    coursesCompleted: 0,
    totalCourses: 0,
    activitiesCompleted: 0,
    totalActivities: 0,
  };

  const emitMonotonic = (next: SyncProgressState) => {
    const clampedPercent = Math.max(highestPercent, Math.min(100, Math.round(next.percent)));
    highestPercent = clampedPercent;
    latestState = {
      ...next,
      percent: clampedPercent,
    };
    onProgressState?.(latestState);
  };

  const progressCalc = new SmartProgressCalculator(0, (_msg, state) => {
    emitMonotonic(state);
  });
  progressCalc.start('Syncing settings...');

  // Pull any latest configuration from Moodle before syncing assignments (TTL + mutex handled inside performSettingsSync)
  try {
    await performSettingsSync(token);
  } catch (e) {
    console.warn('Non-fatal: Failed to pull settings before assignment sync', e);
  }
  assertSessionActive();

  let trackedIds = await getTrackedCourseIdsFromDb();
  assertSessionActive();
  let syncCourseIds = trackedIds.filter((id) => Number.isFinite(id) && id > 0 && id !== MOCK_COURSE_ID);
  let settings = getLocalSettingsSnapshot();
  const creds = await getStoredCredentials();
  assertSessionActive();
  const cachedCourseStaff = getCourseStaffMap();
  const cachedAssignments =
    scope === 'assignments' && typeof getAssignments === 'function' ? getAssignments() : undefined;
  // Snapshot baseline BEFORE partial sync callbacks overwrite SQLite tables
  const prevAssignmentsSnapshot =
    scope === 'recordings' || typeof getAssignments !== 'function' ? [] : getAssignments();
  const hadPriorSyncBaseline =
    Boolean(getPreference('last_synced_at')) ||
    getPreference('assignments_notif_baseline_seeded') === 'true' ||
    prevAssignmentsSnapshot.length > 0;

  const handleRunSyncProgress = (msg: string, progress?: number | SyncProgressState) => {
    if (progress && typeof progress === 'object') {
      const capped = progress.stage === 'complete' || progress.percent >= 100 ? 99 : progress.percent;
      emitMonotonic({
        ...progress,
        percent: capped,
        stage: progress.stage === 'complete' ? 'finalizing' : progress.stage,
        message: progress.message || msg,
      });
    } else if (typeof progress === 'number') {
      const capped = progress >= 100 ? 99 : progress;
      emitMonotonic({
        ...latestState,
        percent: capped,
        message: msg,
      });
    } else {
      emitMonotonic({
        ...latestState,
        message: msg,
      });
    }
  };

  const executeRunSync = async (activeToken: string): Promise<SyncResult> => {
    const sesskey = await getStoredSesskey();
    const options: RunSyncOptions & { useNativeCookies?: boolean } = {
      scope,
      cachedAssignments,
      enablePanopto: settings.panoptoEnabled,
      panoptoSyncFromDate: settings.panoptoSyncFromDate,
      coursesPanoptoMap: settings.coursesPanoptoMap,
      cachedDiscoveredPanoptoFolders: getCachedDiscoveredPanoptoFolders(),
      coursesPanoptoStaff: settings.coursesPanoptoStaff,
      cachedCourseStaff,
      enableScraping: false,
      lang: settings.language,
      useNativeCookies: true,
      onEnsurePanoptoAuth: async (forceRefresh?: boolean): Promise<boolean> => {
        if (isSessionStale()) return false;
        const keepAliveState = getMobileSessionKeepAliveState();
        const reauthCheck = canAttemptAutoReauth(keepAliveState);
        const allowCreds = reauthCheck.allowed;
        const activeCreds = allowCreds ? creds : null;

        if (isNoodleNativeAvailable()) {
          const nativeRes = await ensurePanoptoSsoNative({
            username: activeCreds?.username,
            idNumber: activeCreds?.idNumber,
            password: activeCreds?.password,
            forceRefresh: Boolean(forceRefresh),
            sampleCourseId: syncCourseIds[0],
          });
          if (isSessionStale()) return false;
          if (nativeRes.errorCode === 'INVALID_CREDENTIALS') {
            tripMobileInvalidCredentialsBreaker();
            if (typeof clearCredentials === 'function') {
              await clearCredentials().catch(() => {});
            }
            return false;
          }
          if (nativeRes.authenticated) {
            await flushCookiesNative().catch(() => false);
            if (isSessionStale()) return false;
            saveMobileSessionKeepAliveState(
              recordAutoReauthSuccess(getMobileSessionKeepAliveState(), 'panopto')
            );
            return true;
          }
          if (!nativeRes.unsupported) {
            if (activeCreds) {
              saveMobileSessionKeepAliveState(
                recordAutoReauthFailure(
                  getMobileSessionKeepAliveState(),
                  classifySsoLoginErrorCategory(nativeRes.errorCode)
                )
              );
            }
            return false;
          }
        }

        let jsInvalidCreds = false;
        const fallbackJar = new CookieJar();
        const ok = await ensurePanoptoAuthenticated(
          undefined,
          undefined,
          fallbackJar,
          activeCreds || undefined,
          {
            useNativeCookies: true,
            sampleCourseId: syncCourseIds[0],
            onInvalidCredentials: () => {
              jsInvalidCreds = true;
              if (isSessionStale()) return;
              tripMobileInvalidCredentialsBreaker();
              if (typeof clearCredentials === 'function') {
                void clearCredentials().catch(() => {});
              }
            },
            onSesskeyExtracted: (sk) => {
              if (isSessionStale()) return;
              if (typeof saveSesskey === 'function') {
                void saveSesskey(sk).catch(() => {});
              }
            },
          }
        ).catch(() => false);

        if (isSessionStale()) return false;
        if (jsInvalidCreds) {
          return false;
        }
        if (ok) {
          await flushCookiesNative().catch(() => false);
          if (isSessionStale()) return false;
          saveMobileSessionKeepAliveState(
            recordAutoReauthSuccess(getMobileSessionKeepAliveState(), 'panopto')
          );
        } else if (activeCreds) {
          saveMobileSessionKeepAliveState(
            recordAutoReauthFailure(getMobileSessionKeepAliveState(), 'generic')
          );
        }
        return ok;
      },
    };

    return await runSync(
      activeToken,
      syncCourseIds,
      handleRunSyncProgress,
      undefined,
      creds || undefined,
      undefined,
      sesskey || undefined,
      (partial) => {
        if (isSessionStale()) return;
        saveSyncResultToDatabase(partial as SyncResult, {
          panoptoEnabled: settings.panoptoEnabled,
          activeCourseIds: trackedIds,
          scope,
        });
        if (scope !== 'assignments' && partial.discoveredPanoptoFolders) {
          persistDiscoveredPanoptoFolders(partial.discoveredPanoptoFolders);
        }
        onPartialResult?.(partial);
      },
      options as RunSyncOptions
    );
  };

  let result: SyncResult;
  try {
    result = await executeRunSync(token);
  } catch (err: unknown) {
    assertSessionActive();
    if (isTokenAuthError(err)) {
      const freshToken = extractTokenValue(await renewTokenSilently());
      assertSessionActive();
      if (freshToken) {
        try {
          await performSettingsSync(freshToken, { force: true });
          assertSessionActive();
          trackedIds = await getTrackedCourseIdsFromDb();
          assertSessionActive();
          syncCourseIds = trackedIds.filter((id) => Number.isFinite(id) && id > 0 && id !== MOCK_COURSE_ID);
          settings = getLocalSettingsSnapshot();
        } catch (settingsErr) {
          assertSessionActive();
          console.warn('Non-fatal: Failed to re-sync settings after token renewal', settingsErr);
        }
        result = await executeRunSync(freshToken);
      } else {
        throw err;
      }
    } else {
      throw err;
    }
  }

  assertSessionActive();

  saveSyncResultToDatabase(result, {
    panoptoEnabled: settings.panoptoEnabled,
    activeCourseIds: trackedIds,
    syncedCourseIds: syncCourseIds,
    scope,
  });
  if (scope !== 'assignments') {
    persistDiscoveredPanoptoFolders(result.discoveredPanoptoFolders);
  }

  // Re-read latest settings after sync in case user edited overrides/hidden flags mid-sync
  const latestSettings =
    typeof getLocalSettingsSnapshot === 'function' ? getLocalSettingsSnapshot() : settings;

  progressCalc.complete('Sync completed.');
  emitMonotonic({
    ...latestState,
    percent: 100,
    stage: 'complete',
    message: 'Sync completed.',
  });

  const sideEffects: Promise<unknown>[] = [];

  if (scope !== 'recordings') {
    // Run sequentially so deadline rescheduling and new-assignment alerts never interfere
    sideEffects.push(
      (async () => {
        if (isSessionStale()) return;
        await scheduleDeadlineNotifications(result.assignments).catch((err) => {
          console.warn('Non-fatal: Deadline notifications scheduling failed:', err);
        });
        if (isSessionStale()) return;
        await notifyNewAssignments({
          prevAssignments: prevAssignmentsSnapshot,
          nextAssignments: result.assignments,
          hiddenAssignments: latestSettings.hiddenAssignments,
          completedAssignments: latestSettings.completedAssignments,
          uncompletedAssignments: latestSettings.uncompletedAssignments,
          coursesCustomNames: latestSettings.coursesCustomNames,
          isInitialSync: !hadPriorSyncBaseline,
        }).catch((err) => {
          console.warn('Non-fatal: New assignment notifications failed:', err);
          return 0;
        });
      })()
    );

    if (latestSettings.googleTasksEnabled) {
      sideEffects.push(
        (async () => {
          if (isSessionStale()) return;
          await performGoogleTasksSync(result.assignments).catch((err) => {
            console.warn('Non-fatal: Google Tasks sync failed:', err);
          });
        })()
      );
    }
  }

  if (executionOptions?.awaitPostSyncSideEffects) {
    // Background workers must finish notification delivery & scheduling before returning
    await Promise.allSettled(sideEffects);
  }

  return result;
}

export interface BackgroundSyncDiagnostics {
  engine: 'workmanager' | 'legacy_fetch' | 'restricted' | 'unavailable';
  isRegistered: boolean;
  intervalMinutes: number;
  lastAttemptAt: string | null;
  lastSuccessAt: string | null;
  lastStatus: string | null;
}

// Guard background TaskManager registration so Jest and Expo Web never crash on import
const { BackgroundTask, BackgroundFetch, TaskManager } = getBackgroundModules();

if (
  Platform.OS !== 'web' &&
  TaskManager &&
  typeof TaskManager.defineTask === 'function' &&
  (!TaskManager.isTaskDefined || !TaskManager.isTaskDefined(BACKGROUND_SYNC_TASK))
) {
  try {
    TaskManager.defineTask(BACKGROUND_SYNC_TASK, async () => {
      const successVal =
        BackgroundTask?.BackgroundTaskResult?.Success ??
        BackgroundFetch?.BackgroundFetchResult?.NewData ??
        1;
      const failedVal =
        BackgroundTask?.BackgroundTaskResult?.Failed ??
        BackgroundFetch?.BackgroundFetchResult?.Failed ??
        2;

      const bgAuthEpoch = readAuthSessionEpoch();
      try {
        setPreference(LAST_BG_SYNC_ATTEMPT_PREF, new Date().toISOString());

        const trackedIds = await getTrackedCourseIdsFromDb();
        if (readAuthSessionEpoch() !== bgAuthEpoch) {
          return BackgroundTask ? successVal : (BackgroundFetch?.BackgroundFetchResult?.NoData ?? 1);
        }
        if (trackedIds.length === 0) {
          setPreference(LAST_BG_SYNC_STATUS_PREF, 'no_courses');
          return BackgroundTask ? successVal : (BackgroundFetch?.BackgroundFetchResult?.NoData ?? 1);
        }

        let token = await getMoodleToken();
        if (readAuthSessionEpoch() !== bgAuthEpoch) {
          return BackgroundTask ? successVal : (BackgroundFetch?.BackgroundFetchResult?.NoData ?? 1);
        }
        if (!token) {
          token = extractTokenValue(await renewTokenSilently());
          if (readAuthSessionEpoch() !== bgAuthEpoch) {
            return BackgroundTask ? successVal : (BackgroundFetch?.BackgroundFetchResult?.NoData ?? 1);
          }
        }
        if (!token) {
          setPreference(LAST_BG_SYNC_STATUS_PREF, 'no_token');
          return BackgroundTask ? failedVal : (BackgroundFetch?.BackgroundFetchResult?.NoData ?? 1);
        }

        // Avoid interleaving SQLite writes if a foreground sync is already active
        if (activeForegroundSyncPromise) {
          await activeForegroundSyncPromise.catch(() => {});
          if (readAuthSessionEpoch() !== bgAuthEpoch) {
            return BackgroundTask ? successVal : (BackgroundFetch?.BackgroundFetchResult?.NoData ?? 1);
          }
          setPreference(LAST_BG_SYNC_AT_PREF, new Date().toISOString());
          setPreference(LAST_BG_SYNC_STATUS_PREF, 'joined_active');
          return successVal;
        }

        await triggerForegroundSync(undefined, undefined, 'all', {
          awaitPostSyncSideEffects: true,
          initialToken: token,
        });
        if (readAuthSessionEpoch() !== bgAuthEpoch) {
          return BackgroundTask ? successVal : (BackgroundFetch?.BackgroundFetchResult?.NoData ?? 1);
        }
        setPreference(LAST_BG_SYNC_AT_PREF, new Date().toISOString());
        setPreference(LAST_BG_SYNC_STATUS_PREF, 'success');
        return successVal;
      } catch (error: any) {
        console.error('Mobile background sync error:', error);
        if (readAuthSessionEpoch() !== bgAuthEpoch) {
          return BackgroundTask ? successVal : (BackgroundFetch?.BackgroundFetchResult?.NoData ?? 1);
        }
        const msg = String(error?.message || '');
        setPreference(
          LAST_BG_SYNC_STATUS_PREF,
          isTokenAuthError(error) || /no_active_session|invalid_credentials|not configured/i.test(msg)
            ? 'auth_error'
            : 'error'
        );
        return failedVal;
      }
    });
  } catch (e) {
    console.warn('TaskManager.defineTask skipped:', e);
  }
}

export async function registerBackgroundSyncTask(): Promise<void> {
  if (Platform.OS === 'web' || !TaskManager || (!BackgroundTask && !BackgroundFetch)) {
    return;
  }

  try {
    const settings = getLocalSettingsSnapshot();
    const configuredMinutes = Number(settings.syncIntervalMinutes) || 60;
    // Android WorkManager / iOS BGTaskScheduler enforce a 15-minute minimum interval
    const clampedMinutes = Math.max(15, Math.round(configuredMinutes));

    if (BackgroundTask && typeof BackgroundTask.registerTaskAsync === 'function') {
      if (typeof BackgroundTask.getStatusAsync === 'function') {
        const status = await BackgroundTask.getStatusAsync();
        if (status === BackgroundTask.BackgroundTaskStatus?.Restricted) {
          console.warn('[backgroundSync] BackgroundTask status is Restricted on this device.');
          return;
        }
      }

      const isRegistered = await TaskManager.isTaskRegisteredAsync(BACKGROUND_SYNC_TASK);
      const prevEngine = getPreference(BG_SYNC_ENGINE_PREF);
      const prevIntervalMin = Number(getPreference(BG_SYNC_INTERVAL_PREF) || 0);

      if (isRegistered && prevEngine === 'background_task' && prevIntervalMin === clampedMinutes) {
        return;
      }

      if (isRegistered) {
        // Migrate cleanly off legacy expo-background-fetch or apply updated interval
        if (prevEngine !== 'background_task' && BackgroundFetch && typeof BackgroundFetch.unregisterTaskAsync === 'function') {
          await BackgroundFetch.unregisterTaskAsync(BACKGROUND_SYNC_TASK).catch(() => {});
        }
        await BackgroundTask.unregisterTaskAsync(BACKGROUND_SYNC_TASK).catch(() => {});
      }

      await BackgroundTask.registerTaskAsync(BACKGROUND_SYNC_TASK, {
        minimumInterval: clampedMinutes,
      });
      setPreference(BG_SYNC_ENGINE_PREF, 'background_task');
      setPreference(BG_SYNC_INTERVAL_PREF, String(clampedMinutes));
      return;
    }

    // Legacy fallback if expo-background-task is not present in host binary
    if (BackgroundFetch && typeof BackgroundFetch.registerTaskAsync === 'function') {
      const targetIntervalSec = clampedMinutes * 60;
      const isRegistered = await TaskManager.isTaskRegisteredAsync(BACKGROUND_SYNC_TASK);
      const prevEngine = getPreference(BG_SYNC_ENGINE_PREF);
      const prevIntervalSec = Number(getPreference('bg_sync_registered_interval_sec') || 0);
      if (isRegistered && prevEngine === 'background_fetch' && prevIntervalSec === targetIntervalSec) {
        return;
      }
      if (isRegistered) {
        await BackgroundFetch.unregisterTaskAsync(BACKGROUND_SYNC_TASK).catch(() => {});
      }
      await BackgroundFetch.registerTaskAsync(BACKGROUND_SYNC_TASK, {
        minimumInterval: targetIntervalSec,
        stopOnTerminate: false,
        startOnBoot: true,
      });
      setPreference(BG_SYNC_ENGINE_PREF, 'background_fetch');
      setPreference('bg_sync_registered_interval_sec', String(targetIntervalSec));
    }
  } catch (e) {
    console.error('Failed to register background sync task:', e);
  }
}

export async function unregisterBackgroundSyncTask(): Promise<void> {
  if (Platform.OS === 'web' || !TaskManager || (!BackgroundTask && !BackgroundFetch)) {
    return;
  }
  try {
    const isRegistered = await TaskManager.isTaskRegisteredAsync(BACKGROUND_SYNC_TASK);
    if (isRegistered) {
      if (BackgroundTask && typeof BackgroundTask.unregisterTaskAsync === 'function') {
        await BackgroundTask.unregisterTaskAsync(BACKGROUND_SYNC_TASK).catch(() => {});
      }
      if (BackgroundFetch && typeof BackgroundFetch.unregisterTaskAsync === 'function') {
        await BackgroundFetch.unregisterTaskAsync(BACKGROUND_SYNC_TASK).catch(() => {});
      }
    }
    removePreference(BG_SYNC_INTERVAL_PREF);
    removePreference(BG_SYNC_ENGINE_PREF);
    removePreference('bg_sync_registered_interval_sec');
  } catch (e) {
    console.warn('Failed to unregister background sync task:', e);
  }
}

export async function getBackgroundSyncDiagnostics(): Promise<BackgroundSyncDiagnostics> {
  const settings = getLocalSettingsSnapshot();
  const intervalMinutes = Math.max(15, Number(settings.syncIntervalMinutes) || 60);
  const lastAttemptAt = getPreference(LAST_BG_SYNC_ATTEMPT_PREF);
  const lastSuccessAt = getPreference(LAST_BG_SYNC_AT_PREF);
  const lastStatus = getPreference(LAST_BG_SYNC_STATUS_PREF);

  if (Platform.OS === 'web' || !TaskManager) {
    return {
      engine: 'unavailable',
      isRegistered: false,
      intervalMinutes,
      lastAttemptAt,
      lastSuccessAt,
      lastStatus,
    };
  }

  let engine: BackgroundSyncDiagnostics['engine'] = 'unavailable';
  if (BackgroundTask) {
    try {
      if (typeof BackgroundTask.getStatusAsync === 'function') {
        const status = await BackgroundTask.getStatusAsync();
        engine =
          status === BackgroundTask.BackgroundTaskStatus?.Restricted
            ? 'restricted'
            : 'workmanager';
      } else {
        engine = 'workmanager';
      }
    } catch {
      engine = 'workmanager';
    }
  } else if (BackgroundFetch) {
    engine = 'legacy_fetch';
  }

  let isRegistered = false;
  try {
    isRegistered = await TaskManager.isTaskRegisteredAsync(BACKGROUND_SYNC_TASK);
  } catch {
    isRegistered = false;
  }

  return {
    engine,
    isRegistered,
    intervalMinutes,
    lastAttemptAt,
    lastSuccessAt,
    lastStatus,
  };
}
