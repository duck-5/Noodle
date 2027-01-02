import browser from 'webextension-polyfill';
import {
  runSync,
  getOrCreateTaskList,
  syncAssignmentsToGoogleTasks,
  MoodleClient,
  SettingsSyncManager,
  CookieJar,
  fetchCourseStaffFromParticipantsPage,
  type SyncResult,
  type SyncScope,
  type CourseStaffMember,
  aggregateUnifiedCourseItems,
  getActivityUid,
  groupEnrolledCourses,
  isActivityHidden,
  isActivityCompleted,
  decodeHTMLEntities,
  classifyAuthTarget,
  extractMoodleInstanceBaseUrl,
  touchMoodleWebSession,
  type SessionKeepAliveState,
  isSessionRecentlyVerified,
  canAttemptAutoReauth,
  recordAutoReauthSuccess,
  recordAutoReauthFailure,
  clearSessionCircuitBreaker,
  classifySsoLoginErrorCategory,
  ensureMoodleWebSessionWithCreds,
  ensurePanoptoAuthenticated,
  clampRelativeProgressDays,
  pruneWatchedRecordingsAt,
} from '@tautracker/moodle-client';
import {
  getStoredToken,
  setStoredToken,
  getStoredSesskey,
  setStoredSesskey,
  getTrackedCourseIds,
  setTrackedCourseIds,
  setCachedSyncResult,
  getSettings,
  setSettings,
  type ExtensionSettings,
  DEFAULT_SETTINGS,
  getCachedSyncResult,
  getCachedCourseStaff,
  mergeCachedCourseStaff,
  getMoodleCredentials,
  setMoodleCredentials,
  resolveKeepSessionsAliveEnabled,
  getSessionKeepAliveState,
  setSessionKeepAliveState,
  clearSessionKeepAliveState,
  getGoogleOAuthRedirectUrl,
  getLocalFsStatus,
  getStoreUpdateStatus,
  setStoreUpdateStatus,
  getSettingsTimestamps,
  setSettingsTimestamps,
  LAST_SEEN_SNAPSHOT_KEY,
} from '../shared/storage.js';
import { isAssignmentPastDeadline } from '../shared/assignmentVisibility.js';
import {
  checkExtensionUpdate,
  type StoreVersionCheckResult,
} from '../shared/versionChecker.js';
import { isFirefoxExtensionRuntime } from '../services/fs/FileSystemProvider.js';
import {
  LOCAL_FS_RESUME_ALARM,
  adoptScannedDiskFiles,
  enqueueLocalFsSync,
  pauseLocalFsSync,
  processLocalFsQueue,
  reconcileLocalFsManifest,
  recoverStaleLocalFsStateOnBoot,
  resetLocalFsState,
  resumeLocalFsSync,
  teardownLocalFsOnLogout,
} from './localFsSync.js';

const STORE_UPDATE_ALARM = 'storeUpdateCheck';
export const SESSION_KEEP_ALIVE_ALARM = 'sessionKeepAlive';
export const SESSION_KEEP_ALIVE_PERIOD_MINUTES = 15;
export const SESSION_VERIFY_TTL_MS = 3 * 60 * 1000;
export const PREOPEN_AUTH_TIMEOUT_MS = 8000;

let sessionEpoch = 0;

export interface SessionEnsureResult {
  alive: boolean;
  reauthenticated: boolean;
  credentialsInvalidated: boolean;
  error?: string;
}

interface InFlightMoodleEnsure {
  promise: Promise<SessionEnsureResult>;
  forced: boolean;
}

let activeStoreUpdateCheckPromise: Promise<StoreVersionCheckResult> | null = null;
const activeMoodleEnsurePromises = new Map<string, InFlightMoodleEnsure>();
const archiveMoodleLastVerifiedAt = new Map<string, number>();
let activePanoptoEnsurePromise: Promise<SessionEnsureResult> | null = null;
let swSettingsSyncTimer: ReturnType<typeof setTimeout> | null = null;
let isWritingFromSettingsSync = false;
let lastSyncedTimestampsJson: string | null = null;

async function notifyCredentialsInvalidated(): Promise<void> {
  try {
    const settings = await getSettings();
    const isHe = settings.language !== 'en';
    await browser.notifications?.create('noodle_tau_creds_invalidated', {
      type: 'basic',
      iconUrl: browser.runtime.getURL('icon-128.png'),
      title: isHe ? 'נדרש עדכון סיסמת אוניברסיטה' : 'TAU Password Update Required',
      message: isHe
        ? 'התחברות אוטומטית נדחתה (ייתכן ששינית סיסמה). פתח את הגדרות Noodle כדי לעדכן את הפרטים.'
        : 'Auto-login was rejected (your TAU password may have changed). Open Noodle Settings to update your credentials.',
    });
  } catch {
    // Notifications permission or API may be unavailable
  }
}

async function hasMoodleSessionCookie(domain = 'moodle.tau.ac.il'): Promise<boolean> {
  try {
    const cookies = await browser.cookies.getAll({ domain });
    const nowSec = Date.now() / 1000;
    return cookies.some(
      (c) =>
        c.name.startsWith('MoodleSession') &&
        Boolean(c.value) &&
        (!c.expirationDate || c.expirationDate > nowSec + 30)
    );
  } catch {
    return false;
  }
}

type CookieWithPartitionKey = browser.Cookies.Cookie & { partitionKey?: unknown };

async function hasUnpartitionedPanoptoAuthCookie(): Promise<boolean> {
  try {
    const cookies = await getPanoptoCookies();
    const nowSec = Date.now() / 1000;
    return cookies.some(
      (c) =>
        c.name.toUpperCase().includes('ASPXAUTH') &&
        Boolean(c.value) &&
        !(c as CookieWithPartitionKey).partitionKey &&
        (!c.expirationDate || c.expirationDate > nowSec + 30)
    );
  } catch {
    return false;
  }
}

export async function promotePartitionedPanoptoCookieIfNeeded(): Promise<boolean> {
  try {
    const cookies = await getPanoptoCookies();
    const nowSec = Date.now() / 1000;
    const isValidAspx = (c: browser.Cookies.Cookie) =>
      c.name.toUpperCase().includes('ASPXAUTH') &&
      Boolean(c.value) &&
      (!c.expirationDate || c.expirationDate > nowSec + 30);

    if (cookies.some((c) => isValidAspx(c) && !(c as CookieWithPartitionKey).partitionKey)) {
      return true;
    }

    const partitioned = cookies.find(
      (c) => isValidAspx(c) && Boolean((c as CookieWithPartitionKey).partitionKey)
    );
    if (!partitioned) {
      return false;
    }

    const cleanDomain = partitioned.domain.startsWith('.')
      ? partitioned.domain.substring(1)
      : partitioned.domain;
    const url = `https://${cleanDomain}${partitioned.path || '/'}`;
    const setDetails: browser.Cookies.SetDetailsType = {
      url,
      name: partitioned.name,
      value: partitioned.value,
      ...(partitioned.hostOnly ? {} : { domain: partitioned.domain }),
      path: partitioned.path || '/',
      secure: true,
      ...(typeof partitioned.httpOnly === 'boolean' ? { httpOnly: partitioned.httpOnly } : {}),
      sameSite: 'no_restriction',
      ...(partitioned.storeId ? { storeId: partitioned.storeId } : {}),
      ...(partitioned.expirationDate ? { expirationDate: partitioned.expirationDate } : {}),
    };
    await browser.cookies.set(setDetails);
    return true;
  } catch (err) {
    console.warn('[Panopto] Failed to promote partitioned .ASPXAUTH cookie:', err);
    return false;
  }
}

export async function ensureMoodleWebSessionAlive(options?: {
  baseUrl?: string;
  force?: boolean;
}): Promise<SessionEnsureResult> {
  const cleanBase = extractMoodleInstanceBaseUrl(options?.baseUrl || 'https://moodle.tau.ac.il');
  const isForced = Boolean(options?.force);

  while (true) {
    const existing = activeMoodleEnsurePromises.get(cleanBase);
    if (!existing) break;
    if (!isForced || existing.forced) {
      return await existing.promise;
    }
    await existing.promise.catch(() => {});
  }

  const ensurePromise = (async (): Promise<SessionEnsureResult> => {
    const epoch = sessionEpoch;
    const isPrimaryMoodle = cleanBase === 'https://moodle.tau.ac.il';

    const moodleHost = (() => {
      try {
        return new URL(cleanBase).hostname || 'moodle.tau.ac.il';
      } catch {
        return 'moodle.tau.ac.il';
      }
    })();

    const [state, hasCookie] = await Promise.all([
      getSessionKeepAliveState(),
      hasMoodleSessionCookie(moodleHost),
    ]);

    const lastVerifiedAt = isPrimaryMoodle
      ? state.moodleLastVerifiedAt
      : (archiveMoodleLastVerifiedAt.get(cleanBase) ?? null);

    if (
      !isForced &&
      isSessionRecentlyVerified(lastVerifiedAt, SESSION_VERIFY_TTL_MS) &&
      hasCookie
    ) {
      return { alive: true, reauthenticated: false, credentialsInvalidated: false };
    }

    const sesskey = isPrimaryMoodle ? await getStoredSesskey() : null;
    const probe = await touchMoodleWebSession({ baseUrl: cleanBase, sesskey });
    if (epoch !== sessionEpoch) {
      return { alive: false, reauthenticated: false, credentialsInvalidated: false };
    }

    if (probe.alive) {
      if (
        isPrimaryMoodle &&
        probe.sesskey &&
        probe.sesskey !== sesskey &&
        epoch === sessionEpoch
      ) {
        await setStoredSesskey(probe.sesskey);
      }
      if (epoch === sessionEpoch) {
        if (isPrimaryMoodle) {
          const latest = await getSessionKeepAliveState();
          await setSessionKeepAliveState(recordAutoReauthSuccess(latest, 'moodle'));
        } else {
          archiveMoodleLastVerifiedAt.set(cleanBase, Date.now());
        }
      }
      return { alive: true, reauthenticated: false, credentialsInvalidated: false };
    }

    if (probe.reason !== 'expired') {
      return {
        alive: false,
        reauthenticated: false,
        credentialsInvalidated: false,
        error: 'network_error',
      };
    }

    const creds = await getMoodleCredentials();
    if (!creds?.username || !creds?.idNumber || !creds?.password) {
      return {
        alive: false,
        reauthenticated: false,
        credentialsInvalidated: Boolean(state.credentialsInvalidatedAt),
      };
    }

    const currentState = await getSessionKeepAliveState();
    const gate = canAttemptAutoReauth(currentState);
    if (!gate.allowed) {
      return {
        alive: false,
        reauthenticated: false,
        credentialsInvalidated: gate.reason === 'credentials_invalidated',
      };
    }

    if (typeof browser !== 'undefined' && browser.permissions?.contains) {
      try {
        const hasHostPerms = await browser.permissions.contains({
          origins: ['https://nidp.tau.ac.il/*', 'https://moodle.tau.ac.il/*'],
        });
        if (!hasHostPerms) {
          console.warn('[SessionKeepAlive] Missing nidp/moodle host permissions; skipping auto-reauth.');
          return {
            alive: false,
            reauthenticated: false,
            credentialsInvalidated: false,
            error: 'missing_permission',
          };
        }
      } catch {
        // Ignore if permissions API is unavailable
      }
    }

    let invalidCredsTriggered = false;
    let extractedSesskey: string | null = null;
    const ok = await ensureMoodleWebSessionWithCreds(
      cleanBase,
      {
        username: creds.username,
        idNumber: creds.idNumber,
        password: creds.password,
      },
      null,
      {
        onInvalidCredentials: () => {
          invalidCredsTriggered = true;
        },
        onSesskeyExtracted: (sk) => {
          if (sk) extractedSesskey = sk;
        },
      }
    );

    if (epoch !== sessionEpoch) {
      return { alive: false, reauthenticated: false, credentialsInvalidated: false };
    }

    if (ok) {
      if (isPrimaryMoodle && extractedSesskey) {
        await setStoredSesskey(extractedSesskey);
      }
      if (isPrimaryMoodle) {
        const latest = await getSessionKeepAliveState();
        await setSessionKeepAliveState(recordAutoReauthSuccess(latest, 'moodle'));
      } else {
        archiveMoodleLastVerifiedAt.set(cleanBase, Date.now());
      }
      return { alive: true, reauthenticated: true, credentialsInvalidated: false };
    }

    const latest = await getSessionKeepAliveState();
    if (invalidCredsTriggered) {
      const wasInvalidated = latest.credentialsInvalidatedAt !== null;
      await setSessionKeepAliveState(recordAutoReauthFailure(latest, 'invalid_credentials'));
      if (!wasInvalidated) {
        await notifyCredentialsInvalidated();
      }
      return { alive: false, reauthenticated: false, credentialsInvalidated: true };
    }

    await setSessionKeepAliveState(recordAutoReauthFailure(latest, 'network_timeout'));
    return { alive: false, reauthenticated: false, credentialsInvalidated: false };
  })().finally(() => {
    activeMoodleEnsurePromises.delete(cleanBase);
  });

  activeMoodleEnsurePromises.set(cleanBase, {
    promise: ensurePromise,
    forced: isForced,
  });

  return await ensurePromise;
}

export async function ensurePanoptoWebSessionAlive(options?: {
  force?: boolean;
  allowHiddenTab?: boolean;
}): Promise<SessionEnsureResult> {
  while (activePanoptoEnsurePromise) {
    const existing = await activePanoptoEnsurePromise;
    if (existing.alive || existing.credentialsInvalidated || !options?.allowHiddenTab) {
      return existing;
    }
  }

  activePanoptoEnsurePromise = (async (): Promise<SessionEnsureResult> => {
    const epoch = sessionEpoch;

    if (typeof browser !== 'undefined' && browser.permissions?.contains) {
      try {
        const hasPanoptoPerm = await browser.permissions.contains({
          origins: ['https://*.panopto.eu/*'],
        });
        if (!hasPanoptoPerm) {
          return {
            alive: false,
            reauthenticated: false,
            credentialsInvalidated: false,
            error: 'missing_panopto_permission',
          };
        }
      } catch {
        // Ignore if permissions API is unavailable
      }
    }

    await promotePartitionedPanoptoCookieIfNeeded();
    const [hasUnpartitioned, state] = await Promise.all([
      hasUnpartitionedPanoptoAuthCookie(),
      getSessionKeepAliveState(),
    ]);

    if (
      !options?.force &&
      isSessionRecentlyVerified(state.panoptoLastVerifiedAt, SESSION_VERIFY_TTL_MS) &&
      hasUnpartitioned
    ) {
      return { alive: true, reauthenticated: false, credentialsInvalidated: false };
    }

    const serverAlive = await isPanoptoServerSessionAuthenticated();
    if (epoch !== sessionEpoch) {
      return { alive: false, reauthenticated: false, credentialsInvalidated: false };
    }
    if (serverAlive && hasUnpartitioned) {
      const latest = await getSessionKeepAliveState();
      await setSessionKeepAliveState(recordAutoReauthSuccess(latest, 'panopto'));
      return { alive: true, reauthenticated: false, credentialsInvalidated: false };
    }

    const creds = await getMoodleCredentials();
    if (!creds?.username || !creds?.idNumber || !creds?.password) {
      return {
        alive: false,
        reauthenticated: false,
        credentialsInvalidated: Boolean(state.credentialsInvalidatedAt),
      };
    }

    const gate = canAttemptAutoReauth(await getSessionKeepAliveState());
    if (!gate.allowed) {
      return {
        alive: false,
        reauthenticated: false,
        credentialsInvalidated: gate.reason === 'credentials_invalidated',
      };
    }

    const moodleRes = await ensureMoodleWebSessionAlive();
    if (epoch !== sessionEpoch) {
      return { alive: false, reauthenticated: false, credentialsInvalidated: false };
    }
    if (moodleRes.credentialsInvalidated) {
      return { alive: false, reauthenticated: false, credentialsInvalidated: true };
    }

    let invalidCredsTriggered = false;
    let extractedSesskey: string | null = null;
    const pureOk = await ensurePanoptoAuthenticated(
      'https://tau.cloud.panopto.eu',
      'https://moodle.tau.ac.il',
      null,
      {
        username: creds.username,
        idNumber: creds.idNumber,
        password: creds.password,
      },
      {
        onInvalidCredentials: () => {
          invalidCredsTriggered = true;
        },
        onSesskeyExtracted: (sk) => {
          if (sk) extractedSesskey = sk;
        },
      }
    );

    if (epoch !== sessionEpoch) {
      return { alive: false, reauthenticated: false, credentialsInvalidated: false };
    }

    if (extractedSesskey) {
      await setStoredSesskey(extractedSesskey);
    }

    if (invalidCredsTriggered) {
      const latest = await getSessionKeepAliveState();
      const wasInvalidated = latest.credentialsInvalidatedAt !== null;
      await setSessionKeepAliveState(recordAutoReauthFailure(latest, 'invalid_credentials'));
      if (!wasInvalidated) {
        await notifyCredentialsInvalidated();
      }
      return { alive: false, reauthenticated: false, credentialsInvalidated: true };
    }

    if (pureOk) {
      await syncPanoptoCookieToDnr();
      await promotePartitionedPanoptoCookieIfNeeded();
      const [serverOkAfter, unpartAfter] = await Promise.all([
        isPanoptoServerSessionAuthenticated(),
        hasUnpartitionedPanoptoAuthCookie(),
      ]);
      if (epoch !== sessionEpoch) {
        return { alive: false, reauthenticated: false, credentialsInvalidated: false };
      }
      if (serverOkAfter && unpartAfter) {
        const latest = await getSessionKeepAliveState();
        await setSessionKeepAliveState(recordAutoReauthSuccess(latest, 'panopto'));
        return { alive: true, reauthenticated: true, credentialsInvalidated: false };
      }
    }

    if (options?.allowHiddenTab === true && canAttemptAutoReauth(await getSessionKeepAliveState()).allowed) {
      const hiddenOk = await ensurePanoptoAuthViaHiddenTab(
        {
          username: creds.username,
          idNumber: creds.idNumber,
          password: creds.password,
        },
        false
      );
      if (epoch !== sessionEpoch) {
        return { alive: false, reauthenticated: false, credentialsInvalidated: false };
      }
      const afterHiddenState = await getSessionKeepAliveState();
      if (afterHiddenState.credentialsInvalidatedAt) {
        return { alive: false, reauthenticated: false, credentialsInvalidated: true };
      }
      if (hiddenOk) {
        await promotePartitionedPanoptoCookieIfNeeded();
        const latest = await getSessionKeepAliveState();
        await setSessionKeepAliveState(recordAutoReauthSuccess(latest, 'panopto'));
        return { alive: true, reauthenticated: true, credentialsInvalidated: false };
      }
    }

    const latest = await getSessionKeepAliveState();
    if (!latest.credentialsInvalidatedAt) {
      await setSessionKeepAliveState(recordAutoReauthFailure(latest, 'network_timeout'));
    }
    return {
      alive: false,
      reauthenticated: false,
      credentialsInvalidated: Boolean(latest.credentialsInvalidatedAt),
    };
  })().finally(() => {
    activePanoptoEnsurePromise = null;
  });

  return await activePanoptoEnsurePromise;
}

export async function keepSessionsAliveNow(options?: {
  force?: boolean;
  allowHiddenTab?: boolean;
}): Promise<{
  success: boolean;
  moodleAlive: boolean;
  panoptoAlive: boolean;
  credentialsInvalidated?: boolean;
}> {
  const [token, settings, creds] = await Promise.all([
    getStoredToken(),
    getSettings(),
    getMoodleCredentials(),
  ]);
  const hasCreds = Boolean(creds?.username && creds?.idNumber && creds?.password);
  const enabled = resolveKeepSessionsAliveEnabled(settings, hasCreds);

  if (!token || (!enabled && !options?.force)) {
    const state = await getSessionKeepAliveState();
    return {
      success: false,
      moodleAlive: false,
      panoptoAlive: false,
      credentialsInvalidated: Boolean(state.credentialsInvalidatedAt),
    };
  }

  const moodleRes = await ensureMoodleWebSessionAlive({ force: options?.force });
  const panoptoEnabled = settings.panoptoEnabled ?? true;
  let panoptoRes: SessionEnsureResult = {
    alive: false,
    reauthenticated: false,
    credentialsInvalidated: false,
  };
  if (panoptoEnabled && !moodleRes.credentialsInvalidated) {
    panoptoRes = await ensurePanoptoWebSessionAlive({
      force: options?.force,
      allowHiddenTab: options?.allowHiddenTab ?? false,
    });
  }

  const credentialsInvalidated =
    moodleRes.credentialsInvalidated || panoptoRes.credentialsInvalidated;
  const success = moodleRes.alive && (!panoptoEnabled || panoptoRes.alive);

  return {
    success,
    moodleAlive: moodleRes.alive,
    panoptoAlive: panoptoRes.alive,
    ...(credentialsInvalidated ? { credentialsInvalidated: true } : {}),
  };
}

async function ensureAuthAndOpenUrl(
  url: string,
  options?: { active?: boolean }
): Promise<{
  success: boolean;
  opened: boolean;
  reauthenticated?: boolean;
  credentialsInvalidated?: boolean;
  error?: string;
}> {
  const cleanUrl = (url || '').trim();
  if (!cleanUrl) {
    return { success: false, opened: false, error: 'Missing URL' };
  }

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(cleanUrl);
  } catch {
    return { success: false, opened: false, error: 'Invalid URL' };
  }
  const protocol = parsedUrl.protocol.toLowerCase();
  if (protocol !== 'https:' && protocol !== 'http:') {
    return { success: false, opened: false, error: 'Unsupported URL scheme' };
  }

  const targetKind = classifyAuthTarget(cleanUrl);
  const [settings, creds, state] = await Promise.all([
    getSettings(),
    getMoodleCredentials(),
    getSessionKeepAliveState(),
  ]);
  const hasCreds = Boolean(creds?.username && creds?.idNumber && creds?.password);
  const keepAliveEnabled = resolveKeepSessionsAliveEnabled(settings, hasCreds);

  let reauthenticated = false;
  let credentialsInvalidated = Boolean(state.credentialsInvalidatedAt);

  if ((targetKind === 'moodle' || targetKind === 'panopto') && keepAliveEnabled) {
    const shouldCheck =
      hasCreds ||
      (targetKind === 'moodle'
        ? await hasMoodleSessionCookie(parsedUrl.hostname || 'moodle.tau.ac.il')
        : await hasPanoptoAuthCookie());

    if (shouldCheck) {
      let timeoutId: ReturnType<typeof setTimeout> | null = null;
      try {
        const authPromise =
          targetKind === 'moodle'
            ? ensureMoodleWebSessionAlive({ baseUrl: extractMoodleInstanceBaseUrl(cleanUrl) })
            : ensurePanoptoWebSessionAlive({ allowHiddenTab: true });

        const result = await Promise.race<SessionEnsureResult | null>([
          authPromise,
          new Promise<null>((resolve) => {
            timeoutId = setTimeout(() => resolve(null), PREOPEN_AUTH_TIMEOUT_MS);
          }),
        ]);

        if (result) {
          reauthenticated = result.reauthenticated;
          credentialsInvalidated = result.credentialsInvalidated;
        }
      } catch (err) {
        console.warn('[SessionKeepAlive] Pre-open auth check failed:', err);
      } finally {
        if (timeoutId !== null) {
          clearTimeout(timeoutId);
        }
      }
    }
  }

  await browser.tabs.create({ url: cleanUrl, active: options?.active ?? true });
  return {
    success: true,
    opened: true,
    reauthenticated,
    credentialsInvalidated,
  };
}

async function checkForStoreUpdate(force = false): Promise<StoreVersionCheckResult> {
  if (activeStoreUpdateCheckPromise) {
    return activeStoreUpdateCheckPromise;
  }

  activeStoreUpdateCheckPromise = (async () => {
    const startedAt = Date.now();
    const currentVersion = browser.runtime.getManifest()?.version || '0.0.0';
    const isFirefox = isFirefoxExtensionRuntime();
    const cachedResult = await getStoreUpdateStatus();

    const chromeRuntimeUpdateCheck =
      !isFirefox && typeof chrome !== 'undefined' && typeof chrome.runtime?.requestUpdateCheck === 'function'
        ? () =>
            new Promise<{ status: string; version?: string }>((resolve) => {
              try {
                chrome.runtime.requestUpdateCheck((status, details) => {
                  resolve({ status, version: details?.version });
                });
              } catch {
                resolve({ status: 'no_update' });
              }
            })
        : undefined;

    const result = await checkExtensionUpdate({
      currentVersion,
      isFirefox,
      cachedResult,
      force,
      chromeRuntimeUpdateCheck,
    });

    if (result.latestVersion) {
      const latestInStorage = await getStoreUpdateStatus();
      if (!force && latestInStorage && latestInStorage.checkedAt > startedAt) {
        return latestInStorage;
      }
      await setStoreUpdateStatus(result);
    }
    return result;
  })().finally(() => {
    activeStoreUpdateCheckPromise = null;
  });

  return activeStoreUpdateCheckPromise;
}

export async function reauthenticateForLocalFs(): Promise<string | null> {
  const epoch = sessionEpoch;
  const res = await ensureMoodleWebSessionAlive({ force: true });
  if (epoch !== sessionEpoch || res.credentialsInvalidated) {
    return null;
  }

  const existingToken = await getStoredToken();
  let needsTokenRefresh = false;

  if (res.alive) {
    if (existingToken && !existingToken.startsWith('web_session_')) {
      try {
        await validateToken(existingToken);
        return existingToken;
      } catch (tokenErr: unknown) {
        const errObj = tokenErr as { errorcode?: string; message?: string };
        const isInvalidToken =
          errObj?.errorcode === 'invalidtoken' ||
          (typeof errObj?.message === 'string' &&
            errObj.message.toLowerCase().includes('invalidtoken'));
        if (!isInvalidToken) {
          return existingToken;
        }
        needsTokenRefresh = true;
      }
    } else {
      return existingToken || `web_session_${Date.now()}`;
    }
  } else if (res.error === 'missing_permission' || res.error === 'network_error') {
    return null;
  } else {
    needsTokenRefresh = true;
  }

  if (!needsTokenRefresh) {
    return null;
  }

  const creds = await getMoodleCredentials().catch(() => null);
  const gate = canAttemptAutoReauth(await getSessionKeepAliveState());
  if (!gate.allowed || !creds?.username || !creds?.idNumber || !creds?.password) {
    return null;
  }

  try {
    const freshToken = await loginTauSso(
      creds.username,
      creds.idNumber,
      creds.password,
      res.alive,
      { preservePanopto: true }
    );
    if (epoch !== sessionEpoch) {
      return null;
    }
    await setSessionKeepAliveState(
      recordAutoReauthSuccess(await getSessionKeepAliveState(), 'moodle')
    );
    return freshToken;
  } catch (loginErr: unknown) {
    if (epoch !== sessionEpoch) {
      return null;
    }
    const errMsg = loginErr instanceof Error ? loginErr.message : String(loginErr);
    const category = classifySsoLoginErrorCategory(errMsg);
    const prevState = await getSessionKeepAliveState();
    await setSessionKeepAliveState(recordAutoReauthFailure(prevState, category));
    if (category === 'invalid_credentials') {
      if (prevState.credentialsInvalidatedAt === null) {
        await notifyCredentialsInvalidated();
      }
      return null;
    }
    return null;
  }
}

async function handleGetSessionKeepAliveStatus(): Promise<{
  success: boolean;
  enabled: boolean;
  hasCredentials: boolean;
  state: SessionKeepAliveState;
}> {
  const [settings, creds, state] = await Promise.all([
    getSettings(),
    getMoodleCredentials(),
    getSessionKeepAliveState(),
  ]);
  const hasCredentials = Boolean(creds?.username && creds?.idNumber && creds?.password);
  const enabled = resolveKeepSessionsAliveEnabled(settings, hasCredentials);
  return { success: true, enabled, hasCredentials, state };
}

async function handleUpdateSavedCredentials(
  username: string,
  idNumber: string,
  password: string
): Promise<{ success: boolean; error?: string }> {
  const cleanUser = (username || '').trim();
  const cleanId = (idNumber || '').trim();
  if (!cleanUser || !cleanId || !password) {
    return { success: false, error: 'Missing credentials' };
  }

  await setMoodleCredentials({
    username: cleanUser,
    idNumber: cleanId,
    password,
  });
  await setSessionKeepAliveState(clearSessionCircuitBreaker(await getSessionKeepAliveState()));

  const moodleRes = await ensureMoodleWebSessionAlive({ force: true });
  if (moodleRes.credentialsInvalidated) {
    await setupSessionKeepAliveAlarm();
    return { success: false, error: 'Invalid TAU username, ID number, or password' };
  }

  const settings = await getSettings();
  if (settings.panoptoEnabled ?? true) {
    const panoptoRes = await ensurePanoptoWebSessionAlive({
      force: true,
      allowHiddenTab: true,
    });
    if (panoptoRes.credentialsInvalidated) {
      await setupSessionKeepAliveAlarm();
      return { success: false, error: 'Invalid TAU username, ID number, or password' };
    }
  }

  await setupSessionKeepAliveAlarm();
  if (!moodleRes.alive) {
    return {
      success: false,
      error: moodleRes.error || 'Could not verify credentials against TAU Moodle',
    };
  }
  return { success: true };
}

async function handleClearSavedCredentials(): Promise<{ success: boolean }> {
  await setMoodleCredentials(null);
  await browser.alarms?.clear?.(SESSION_KEEP_ALIVE_ALARM).catch(() => {});
  await clearSessionKeepAliveState();
  await setupSessionKeepAliveAlarm();
  return { success: true };
}

export async function dispatchServiceWorkerMessage(
  message: Record<string, unknown>
): Promise<Record<string, unknown> | undefined> {
  if (!message || typeof message !== 'object') return undefined;

  if (message.type === 'LOGIN_TAU_SSO') {
    const epoch = sessionEpoch;
    const token = await loginTauSso(
      String(message.username || ''),
      String(message.idNumber || ''),
      String(message.pass || ''),
      Boolean(message.skipInvalidate)
    );
    if (epoch !== sessionEpoch) {
      return { success: false, error: 'Session changed during login' };
    }
    const cleared = clearSessionCircuitBreaker(await getSessionKeepAliveState());
    await setSessionKeepAliveState(recordAutoReauthSuccess(cleared, 'moodle'));
    await setupSessionKeepAliveAlarm();
    return { success: true, token };
  }
  if (message.type === 'VALIDATE_TOKEN') {
    const info = await validateToken(String(message.token || ''));
    return { success: true, info };
  }
  if (message.type === 'FETCH_ENROLLED_COURSES') {
    try {
      const courses = await fetchEnrolledCourses(String(message.token || ''));
      console.log('[serviceWorker] Responding to FETCH_ENROLLED_COURSES with', courses.length, 'courses');
      return { success: true, courses };
    } catch (err: unknown) {
      const errObj = err as { message?: string; errorcode?: string };
      console.error('[serviceWorker] Error in fetchEnrolledCourses:', err);
      return { success: false, error: errObj?.message || String(err), errorcode: errObj?.errorcode };
    }
  }
  if (message.type === 'SYNC_NOW') {
    const scope: SyncScope =
      message.scope === 'assignments' || message.scope === 'recordings' ? message.scope : 'all';
    const result = await performBackgroundSync(true, scope);
    return { success: true, result };
  }
  if (message.type === 'GET_SYNC_STATUS') {
    return {
      success: true,
      isSyncing: activeBackgroundSyncPromise !== null,
      progressPercent: activeSyncProgressPercent,
      syncState: activeSyncState,
    };
  }
  if (message.type === 'SYNC_SETTINGS') {
    if (swSettingsSyncTimer) {
      clearTimeout(swSettingsSyncTimer);
      swSettingsSyncTimer = null;
    }
    await performSettingsSync();
    return { success: true };
  }
  if (message.type === 'SYNC_GOOGLE_TASKS') {
    try {
      const res = await triggerGoogleTasksSync(Boolean(message.interactive));
      await browser.storage.local.set({ googleTasksAuthError: null, googleTasksLastSync: Date.now(), lastGoogleAuthAlertTime: 0 });
      return { success: true, status: res };
    } catch (err: unknown) {
      const errObj = err as { message?: string };
      const errMsg = errObj?.message || String(err);
      await browser.storage.local.set({ googleTasksAuthError: errMsg });
      return { success: false, error: errMsg };
    }
  }
  if (message.type === 'LOGOUT') {
    await clearUserSession();
    return { success: true };
  }
  if (message.type === 'LOCAL_FS_GET_STATE') {
    const status = await getLocalFsStatus();
    return { success: true, status };
  }
  if (message.type === 'LOCAL_FS_START_SYNC') {
    const status = await enqueueLocalFsSync({
      forceRescan: Boolean(message.forceRescan),
      reauthenticate: reauthenticateForLocalFs,
    });
    return { success: true, status };
  }
  if (message.type === 'LOCAL_FS_PAUSE') {
    const status = await pauseLocalFsSync();
    return { success: true, status };
  }
  if (message.type === 'LOCAL_FS_RESUME') {
    const status = await resumeLocalFsSync(reauthenticateForLocalFs);
    return { success: true, status };
  }
  if (message.type === 'LOCAL_FS_RETRY_FAILED') {
    const status = await enqueueLocalFsSync({
      retryFailed: true,
      reauthenticate: reauthenticateForLocalFs,
    });
    return { success: true, status };
  }
  if (message.type === 'LOCAL_FS_RESET_FOLDER') {
    await resetLocalFsState(false);
    return { success: true };
  }
  if (message.type === 'LOCAL_FS_ADOPT_SCANNED') {
    const res = await adoptScannedDiskFiles(Array.isArray(message.files) ? message.files : []);
    return { success: true, ...res };
  }
  if (message.type === 'LOCAL_FS_RECONCILE') {
    const report = await reconcileLocalFsManifest();
    return { success: true, ...report };
  }
  if (message.type === 'FETCH_COURSE_STAFF') {
    const byCourseId = await fetchCourseStaffHandler(
      Array.isArray(message.courseIds) ? message.courseIds : [],
      message.courseBaseUrls && typeof message.courseBaseUrls === 'object'
        ? (message.courseBaseUrls as Record<number, string>)
        : undefined,
      Boolean(message.forceRefresh)
    );
    return { success: true, byCourseId };
  }
  if (message.type === 'CHECK_STORE_UPDATE') {
    const result = await checkForStoreUpdate(Boolean(message.force));
    return { success: true, result };
  }
  if (message.type === 'ENSURE_AUTH_AND_OPEN_URL') {
    return await ensureAuthAndOpenUrl(String(message.url || ''), {
      active: typeof message.active === 'boolean' ? message.active : true,
    });
  }
  if (message.type === 'KEEP_SESSIONS_ALIVE_NOW') {
    const force = Boolean(message.force);
    const res = await keepSessionsAliveNow({ force, allowHiddenTab: force });
    await setupSessionKeepAliveAlarm();
    return res;
  }
  if (message.type === 'GET_SESSION_KEEP_ALIVE_STATUS') {
    return await handleGetSessionKeepAliveStatus();
  }
  if (message.type === 'UPDATE_SAVED_CREDENTIALS') {
    return await handleUpdateSavedCredentials(
      String(message.username || ''),
      String(message.idNumber || ''),
      String(message.password || '')
    );
  }
  if (message.type === 'CLEAR_SAVED_CREDENTIALS') {
    return await handleClearSavedCredentials();
  }

  return undefined;
}


// --------------------------------------------------------------------------
// Message listeners — registered immediately at top-level for MV3 event routing
// --------------------------------------------------------------------------
export const messageHandler = (message: any, _sender: any, sendResponse?: (res?: any) => void) => {
  if (!message || typeof message !== 'object') return false;

  const knownTypes = new Set([
    'LOGIN_TAU_SSO',
    'VALIDATE_TOKEN',
    'FETCH_ENROLLED_COURSES',
    'SYNC_NOW',
    'GET_SYNC_STATUS',
    'SYNC_SETTINGS',
    'SYNC_GOOGLE_TASKS',
    'LOGOUT',
    'LOCAL_FS_GET_STATE',
    'LOCAL_FS_START_SYNC',
    'LOCAL_FS_PAUSE',
    'LOCAL_FS_RESUME',
    'LOCAL_FS_RETRY_FAILED',
    'LOCAL_FS_RESET_FOLDER',
    'LOCAL_FS_ADOPT_SCANNED',
    'LOCAL_FS_RECONCILE',
    'FETCH_COURSE_STAFF',
    'CHECK_STORE_UPDATE',
    'ENSURE_AUTH_AND_OPEN_URL',
    'KEEP_SESSIONS_ALIVE_NOW',
    'GET_SESSION_KEEP_ALIVE_STATUS',
    'UPDATE_SAVED_CREDENTIALS',
    'CLEAR_SAVED_CREDENTIALS',
  ]);
  if (!knownTypes.has(message.type)) return false;

  const promise = dispatchServiceWorkerMessage(message).catch((err) => ({
    success: false,
    error: err?.message || String(err),
  }));

  if (typeof sendResponse === 'function') {
    promise.then(sendResponse).catch((err) => {
      sendResponse({ success: false, error: err?.message || String(err) });
    });
    // Return true synchronously to keep the message port open in Chromium MV3
    return true;
  }
  // Firefox / Promise-based webextension-polyfill onMessage listener
  return promise;
};

// Register synchronously on the active extension runtime
if (typeof chrome !== 'undefined' && chrome.runtime?.onMessage) {
  chrome.runtime.onMessage.addListener(messageHandler);
} else {
  browser.runtime?.onMessage?.addListener(messageHandler);
}

async function getSyncIntervalMinutes(): Promise<number> {
  try {
    const settings = await getSettings();
    const val = Number(settings.syncIntervalMinutes);
    if (!isNaN(val) && val >= 1 && val <= 1440) {
      return val;
    }
  } catch {
    // fallback
  }
  return 60;
}

export async function setupSessionKeepAliveAlarm(): Promise<void> {
  try {
    const [token, settings, creds] = await Promise.all([
      getStoredToken(),
      getSettings(),
      getMoodleCredentials(),
    ]);
    const hasCreds = Boolean(creds?.username && creds?.idNumber && creds?.password);
    const shouldSchedule = Boolean(
      token && resolveKeepSessionsAliveEnabled(settings, hasCreds)
    );
    const existing = await browser.alarms?.get?.(SESSION_KEEP_ALIVE_ALARM);
    if (shouldSchedule) {
      if (!existing || existing.periodInMinutes !== SESSION_KEEP_ALIVE_PERIOD_MINUTES) {
        await browser.alarms?.create?.(SESSION_KEEP_ALIVE_ALARM, {
          periodInMinutes: SESSION_KEEP_ALIVE_PERIOD_MINUTES,
        });
      }
    } else if (existing) {
      await browser.alarms?.clear?.(SESSION_KEEP_ALIVE_ALARM);
    }
  } catch (e) {
    console.warn('[SessionKeepAlive] Non-fatal: Failed to configure keep-alive alarm:', e);
  }
}

// Setup alarm checking function to register the alarm on startup without resetting it if it already exists
export async function setupAlarm(forceRecreate = false) {
  try {
    const periodInMinutes = await getSyncIntervalMinutes();
    const alarm = await browser.alarms?.get?.('periodicSync');
    if (forceRecreate || !alarm || alarm.periodInMinutes !== periodInMinutes) {
      await browser.alarms?.create?.('periodicSync', { periodInMinutes });
      console.log(`Created periodicSync alarm for ${periodInMinutes} minutes`);
    } else {
      console.log(`periodicSync alarm already exists with ${periodInMinutes} minutes`);
    }
    const updateAlarm = await browser.alarms?.get?.(STORE_UPDATE_ALARM);
    if (!updateAlarm) {
      await browser.alarms?.create?.(STORE_UPDATE_ALARM, { periodInMinutes: 360 });
    }
    await setupSessionKeepAliveAlarm();
  } catch (e) {
    console.warn('Non-fatal: Failed to check/create periodicSync alarm:', e);
  }
}

// Setup periodic alarms on install / startup
browser.runtime?.onInstalled?.addListener(async (details) => {
  console.log('TauTracker Extension Installed');
  if (details.reason === 'install') {
    browser.runtime.openOptionsPage().catch(() => {});
  }
  try {
    const periodInMinutes = await getSyncIntervalMinutes();
    await browser.alarms?.create?.('periodicSync', { periodInMinutes });
    console.log(`Forced creation of periodicSync alarm for ${periodInMinutes} minutes onInstalled`);
    await browser.alarms?.create?.(STORE_UPDATE_ALARM, { periodInMinutes: 360 });
    await setupSessionKeepAliveAlarm();
  } catch (e) {
    console.warn('Non-fatal: Failed to create periodicSync alarm onInstalled:', e);
  }
  updateActionBadge().catch(() => {});
  checkForStoreUpdate(true).catch(() => {});
});

browser.runtime?.onStartup?.addListener(() => {
  setupAlarm().catch(() => {});
  updateActionBadge().catch(() => {});
  checkForStoreUpdate(false).catch(() => {});
  keepSessionsAliveNow({ force: false, allowHiddenTab: false }).catch(() => {});
});

export const handleStorageChanged = (
  changes: Record<string, browser.Storage.StorageChange>,
  areaName: string
): void => {
  if (
    (areaName === 'local' && (changes.cachedSyncResult || changes.wstoken || changes.settings_local)) ||
    (areaName === 'sync' && changes.settings)
  ) {
    updateActionBadge().catch(() => {});
  }
  if (areaName === 'local' && (changes.wstoken || changes.moodleCredentials || changes.settings_local)) {
    setupSessionKeepAliveAlarm().catch(() => {});
  }
  const changedSettings =
    (areaName === 'sync' ? changes.settings : undefined) ||
    (areaName === 'local' ? changes.settings_local : undefined);
  if (changedSettings) {
    const oldVal = (changedSettings.oldValue as any)?.syncIntervalMinutes;
    const newVal = (changedSettings.newValue as any)?.syncIntervalMinutes;
    if (newVal !== undefined && newVal !== oldVal) {
      setupAlarm(true).catch(() => {});
    }
  }
  const tsChange =
    areaName === 'local'
      ? changes.settings_timestamps_local
      : areaName === 'sync'
        ? changes.settings_timestamps
        : undefined;
  if (!isWritingFromSettingsSync && tsChange?.newValue) {
    const newTsJson = JSON.stringify(tsChange.newValue);
    const oldTsJson = tsChange.oldValue !== undefined ? JSON.stringify(tsChange.oldValue) : undefined;
    if (newTsJson !== oldTsJson && newTsJson !== lastSyncedTimestampsJson) {
      if (swSettingsSyncTimer) {
        clearTimeout(swSettingsSyncTimer);
      }
      swSettingsSyncTimer = setTimeout(() => {
        swSettingsSyncTimer = null;
        getStoredToken()
          .then((t) => {
            if (t) return performSettingsSync();
            return undefined;
          })
          .catch(() => {});
      }, 900);
    }
  }
};

// Update toolbar badge and re-arm alarm whenever cachedSyncResult or settings change
browser.storage?.onChanged?.addListener(handleStorageChanged);

// Initialize badge when service worker wakes up
updateActionBadge().catch(() => {});

// A freshly loaded worker/event page cannot have a sync in flight. Clear any stale
// `isSyncing: true` left behind by an extension reload or worker termination mid-sync,
// otherwise the dashboard shows "Syncing..." forever with a disabled Sync button.
browser.storage.local.set({ isSyncing: false }).catch(() => {});
recoverStaleLocalFsStateOnBoot(reauthenticateForLocalFs).catch(() => {});

async function getMergedBackgroundAssignments(cached: SyncResult | null, trackedCourseIds: number[]): Promise<any[]> {
  const raw = Array.isArray(cached?.assignments) ? cached!.assignments : [];
  if (!cached || raw.length === 0) return raw;
  try {
    const ecRes = (await browser.storage.local.get('enrolledCoursesCache').catch(() => ({}))) as {
      enrolledCoursesCache?: any[];
    };
    const enrolled = Array.isArray(ecRes?.enrolledCoursesCache) ? ecRes.enrolledCoursesCache : [];
    const trackedSet = new Set(trackedCourseIds.map(Number));
    if (enrolled.length === 0) {
      return trackedSet.size > 0 ? raw.filter((a: any) => trackedSet.has(a.courseId)) : raw;
    }
    const grouped = groupEnrolledCourses(enrolled);
    const multiGroups = grouped.academicCourses
      .filter((u) => u.subCourses.length > 1 && (trackedSet.size === 0 || u.subCourses.some((s) => trackedSet.has(s.courseId))))
      .map((u) => ({
        ...u,
        subCourses: trackedSet.size > 0 ? u.subCourses.filter((s) => trackedSet.has(s.courseId)) : u.subCourses,
      }))
      .filter((u) => u.subCourses.length > 1);
    const childIds = new Set<number>();
    for (const u of multiGroups) {
      for (const s of u.subCourses) {
        if (s.courseId !== u.id) childIds.add(s.courseId);
      }
    }
    let list = raw.filter((a: any) => !childIds.has(a.courseId));
    for (const u of multiGroups) {
      const agg = aggregateUnifiedCourseItems(u, cached);
      list = list.filter((a: any) => a.courseId !== u.id).concat(agg.assignments);
    }
    return trackedSet.size > 0
      ? list.filter((a: any) => trackedSet.has(a.courseId) || multiGroups.some((u) => u.id === a.courseId))
      : list;
  } catch {
    return raw;
  }
}

async function updateActionBadge() {
  try {
    const actionApi: any = (browser as any).action || (browser as any).browserAction;
    if (!actionApi || typeof actionApi.setBadgeText !== 'function') return;

    const token = await getStoredToken();
    const cached = await getCachedSyncResult();
    if (!token || !cached || !Array.isArray(cached.assignments)) {
      await actionApi.setBadgeText({ text: '' });
      return;
    }

    const [settings, trackedCourseIds] = await Promise.all([getSettings(), getTrackedCourseIds()]);
    const mergedAssigns = await getMergedBackgroundAssignments(cached, trackedCourseIds);
    const nowDate = new Date();
    const now = nowDate.getTime();
    const activeAssigns = mergedAssigns.filter((a: any) => {
      if (isActivityHidden(a, settings.hiddenAssignments)) return false;
      if (isActivityCompleted(a, settings.completedAssignments, settings.uncompletedAssignments)) return false;
      if (!a.deadline) return true;
      // Keep upcoming deadlines and assignments still inside an active cutoffDate grace period
      return !isAssignmentPastDeadline(a, nowDate);
    });

    const count = activeAssigns.length;
    if (count === 0) {
      await actionApi.setBadgeText({ text: '' });
      return;
    }

    let minHoursLeft = Infinity;
    for (const a of activeAssigns) {
      if (a.deadline) {
        const hoursLeft = (new Date(a.deadline).getTime() - now) / (1000 * 60 * 60);
        if (hoursLeft >= 0 && hoursLeft < minHoursLeft) {
          minHoursLeft = hoursLeft;
        }
      }
    }

    let badgeColor = '#6366f1'; // Primary indigo
    if (minHoursLeft <= 24) {
      badgeColor = '#ef4444'; // Urgent red (<= 24h)
    } else if (minHoursLeft <= 72) {
      badgeColor = '#f59e0b'; // Warning amber (<= 72h)
    }

    await actionApi.setBadgeText({ text: count > 99 ? '99+' : String(count) });
    if (typeof actionApi.setBadgeBackgroundColor === 'function') {
      await actionApi.setBadgeBackgroundColor({ color: badgeColor });
    }
  } catch (e) {
    // Non-fatal if browser action API is unavailable
  }
}

browser.alarms?.onAlarm?.addListener(async (alarm: any) => {
  if (alarm.name === 'periodicSync') {
    console.log('Periodic sync alarm fired');
    try {
      await performBackgroundSync();
    } catch (e) {
      console.error('Error during periodic sync:', e);
    }
  } else if (alarm.name === LOCAL_FS_RESUME_ALARM) {
    try {
      await processLocalFsQueue(reauthenticateForLocalFs);
    } catch (e) {
      console.error('[LocalFS] Error during resume alarm:', e);
    }
  } else if (alarm.name === STORE_UPDATE_ALARM) {
    checkForStoreUpdate(false).catch(() => {});
  } else if (alarm.name === SESSION_KEEP_ALIVE_ALARM) {
    keepSessionsAliveNow({ force: false, allowHiddenTab: false }).catch((e) => {
      console.warn('[SessionKeepAlive] Keep-alive alarm failed:', e);
    });
  }
});


// --------------------------------------------------------------------------
// Session Teardown — clears ALL user-specific data on logout
// --------------------------------------------------------------------------

/**
 * Invalidates the TAU SSO and Moodle server-side sessions, and clears local cookies.
 * We must use credentials: 'include' to ensure the server receives the active JSESSIONID
 * and destroys the session. After the server invalidates the session, it sends back
 * a "dead" cookie. We then use browser.cookies to completely clear the browser's cookie jar,
 * so the next login starts with a clean slate.
 */
async function invalidateSsoSession(options?: { preservePanopto?: boolean }): Promise<void> {
  // Step 1: Invalidate server-side session. We must send the active cookies (credentials: 'include')
  // so the server knows which session to destroy.
  const sesskey = await getStoredSesskey().catch(() => null);
  const preservePanopto = Boolean(options?.preservePanopto);
  const hasPanoptoPerm = preservePanopto
    ? false
    : await browser.permissions
        .contains({ origins: ['https://*.panopto.eu/*'] })
        .catch(() => false);
  const ts = Date.now();
  const moodleLogoutUrl = sesskey
    ? `https://moodle.tau.ac.il/login/logout.php?sesskey=${encodeURIComponent(sesskey)}&_t=${ts}`
    : `https://moodle.tau.ac.il/login/logout.php?_t=${ts}`;
  const logoutUrls = [
    `https://nidp.tau.ac.il/nidp/app/logout?_t=${ts}`,
    moodleLogoutUrl,
  ];
  if (hasPanoptoPerm && !preservePanopto) {
    await syncPanoptoCookieToDnr().catch(() => {});
    logoutUrls.push(`https://tau.cloud.panopto.eu/Panopto/Pages/Auth/Logout.aspx?_t=${ts}`);
  }

  await Promise.allSettled(
    logoutUrls.map((url) =>
      fetch(url, {
        method: 'GET',
        credentials: 'include',
        redirect: 'follow',
        cache: 'no-store'
      })
    )
  );

  // Step 2: Physically delete all NIDP, Moodle, and (unless preserved) Panopto cookies + DNR auth header
  // so our local jar is completely clean and no previous user's session leaks across account switches.
  if (!preservePanopto) {
    await clearPanoptoAuthCookies().catch(() => {});
  }
  try {
    const domains = ['nidp.tau.ac.il', 'moodle.tau.ac.il', 'tau.ac.il'];
    if (hasPanoptoPerm && !preservePanopto) {
      domains.push('panopto.eu');
    }
    for (const domain of domains) {
      const cookies: browser.Cookies.Cookie[] = [
        ...(await browser.cookies.getAll({ domain }).catch(() => [])),
      ];
      try {
        const partitioned = await browser.cookies.getAll({
          domain,
          partitionKey: {},
        } as any);
        cookies.push(...partitioned);
      } catch {
        // Ignore on browsers that do not support partitionKey filter
      }
      for (const cookie of cookies) {
        let cleanDomain = cookie.domain;
        if (cleanDomain.startsWith('.')) {
          cleanDomain = cleanDomain.substring(1);
        }
        const url = `http${cookie.secure ? 's' : ''}://${cleanDomain}${cookie.path}`;
        const removeDetails: any = { url, name: cookie.name };
        if (cookie.storeId) removeDetails.storeId = cookie.storeId;
        if ((cookie as any).partitionKey) removeDetails.partitionKey = (cookie as any).partitionKey;
        await browser.cookies.remove(removeDetails).catch(() => {});
      }
    }
  } catch (e) {
    console.error('Failed to clear cookies:', e);
  }
}

/**
 * Full user-session teardown.  Invalidates the server-side SSO session and
 * removes every user-specific storage key while leaving general UI
 * preferences (theme, language, sidebar) intact.
 */
export async function clearUserSession(): Promise<void> {
  sessionEpoch++;
  archiveMoodleLastVerifiedAt.clear();
  lastSyncedTimestampsJson = null;
  if (swSettingsSyncTimer) {
    clearTimeout(swSettingsSyncTimer);
    swSettingsSyncTimer = null;
  }
  await browser.alarms?.clear?.(SESSION_KEEP_ALIVE_ALARM).catch(() => {});
  await clearSessionKeepAliveState().catch(() => {});

  // 1. Invalidate the SSO/Moodle server-side session (no cookies permission needed)
  await invalidateSsoSession();

  // 2. Wipe all user-specific local storage keys
  const userLocalKeys = [
    'wstoken',
    'sesskey',
    'moodleCredentials',
    'cachedSyncResult',
    'cachedCourseStaff',
    'enrolledCoursesCache',
    'googleAccessToken',
    'googleTokenExpiry',
    'googleUserEmail',
    'googleTasksAuthError',
    'googleTasksLastSync',
    'lastGoogleAuthAlertTime',
    'isSyncing',
    LAST_SEEN_SNAPSHOT_KEY,
  ];
  await browser.storage.local.remove(userLocalKeys);

  // Also remove dynamic notification-tracking keys (notified_24h_*, notified_1h_*)
  const allLocal = await browser.storage.local.get(null);
  const notificationKeys = Object.keys(allLocal).filter(
    (k) => k.startsWith('notified_')
  );
  if (notificationKeys.length > 0) {
    await browser.storage.local.remove(notificationKeys);
  }

  // 3. Wipe user-specific sync storage keys, per-user settings, and machine-local FS state
  // while preserving general UI preferences (theme, language, thresholds, notification toggle).
  await browser.storage.sync.remove(['trackedCourseIds', 'settings_timestamps']).catch(() => {});
  await browser.storage.local.remove('settings_timestamps_local').catch(() => {});
  await setSettings(
    {
      coursesColorMap: {},
      coursesCustomNames: {},
      interestedMeetings: [],
      hiddenZoomMeetings: [],
      hiddenAssignments: [],
      completedAssignments: [],
      uncompletedAssignments: [],
      panoptoSyncFromDate: null,
      coursesPanoptoMap: {},
      coursesPanoptoStaff: {},
      watchedRecordings: [],
      watchedRecordingsAt: {},
      hiddenRecordings: [],
    },
    true
  );
  await teardownLocalFsOnLogout();
  await updateActionBadge();
}


async function validateToken(token: string) {
  const sesskey = await getStoredSesskey();
  const client = new MoodleClient(token, undefined, {
    sesskey: sesskey || undefined,
    devMode: true,
    enableScraping: false // Legacy Web Scraping fallback disabled
  });
  return await client.getSiteInfo();
}

let activeFetchEnrolledCoursesPromise: Promise<any[]> | null = null;

async function fetchEnrolledCourses(token: string) {
  if (activeFetchEnrolledCoursesPromise) {
    console.log('[serviceWorker] Returning existing in-flight fetchEnrolledCourses promise');
    return await activeFetchEnrolledCoursesPromise;
  }

  activeFetchEnrolledCoursesPromise = (async () => {
    try {
      const sesskey = await getStoredSesskey();
      const client = new MoodleClient(token, undefined, {
        sesskey: sesskey || undefined,
        devMode: true,
        enableScraping: false
      });
      console.log('[serviceWorker] fetchEnrolledCourses called with sesskey:', sesskey ? `${sesskey.substring(0, 4)}...` : 'none');
      let userid = 0;
      try {
        const info = await client.getSiteInfo();
        console.log('[serviceWorker] SiteInfo resolved:', info);
        userid = info.userid;
      } catch (err: any) {
        if ((err.message && err.message.toLowerCase().includes('invalidtoken')) || err.errorcode === 'invalidtoken') {
          console.log('Token invalid/expired during fetchEnrolledCourses. Attempting automatic background re-login...');
          const epoch = sessionEpoch;
          const creds = await getMoodleCredentials();
          const gate = canAttemptAutoReauth(await getSessionKeepAliveState());
          if (gate.allowed && creds && creds.username && creds.idNumber && creds.password) {
            try {
              const newToken = await loginTauSso(
                creds.username,
                creds.idNumber,
                creds.password,
                false,
                { preservePanopto: true }
              );
              if (epoch !== sessionEpoch) {
                throw new Error('Session changed during course fetch');
              }
              console.log('Automatic re-login successful! Retrying fetchEnrolledCourses...');
              await setSessionKeepAliveState(recordAutoReauthSuccess(await getSessionKeepAliveState(), 'moodle'));
              const newSesskey = await getStoredSesskey();
              const newClient = new MoodleClient(newToken, undefined, {
                sesskey: newSesskey || undefined,
                devMode: true,
                enableScraping: false
              });
              const newInfo = await newClient.getSiteInfo();
              return await newClient.getEnrolledCourses(newInfo.userid);
            } catch (loginErr: any) {
              if (epoch !== sessionEpoch) {
                throw loginErr;
              }
              console.error('Automatic background re-login failed during fetch:', loginErr);
              const category = classifySsoLoginErrorCategory(loginErr?.message);
              const prevState = await getSessionKeepAliveState();
              await setSessionKeepAliveState(recordAutoReauthFailure(prevState, category));
              if (category === 'invalid_credentials' && prevState.credentialsInvalidatedAt === null) {
                await notifyCredentialsInvalidated();
              }
            }
          }
          console.warn('[serviceWorker] fetchEnrolledCourses: Moodle token is invalid. Aborting to trigger re-auth.');
          throw err;
        }
        console.warn('[serviceWorker] Failed to get site info, attempting getEnrolledCourses with userid 0:', err?.message || err);
      }
      const courses = await client.getEnrolledCourses(userid);
      console.log('[serviceWorker] fetchEnrolledCourses found courses count:', courses.length);
      return courses;
    } finally {
      activeFetchEnrolledCoursesPromise = null;
    }
  })();

  return await activeFetchEnrolledCoursesPromise;
}

let activeSettingsSyncChain: Promise<void> = Promise.resolve();

export async function performSettingsSync(): Promise<void> {
  const startEpoch = sessionEpoch;
  const run = async () => {
    if (sessionEpoch !== startEpoch) return;
    const token = await getStoredToken();
    if (!token) {
      console.log('[SettingsSync] No token, skipping.');
      return;
    }

    const settings = await getSettings();
    const sesskey = await getStoredSesskey();
    const client = new MoodleClient(token, undefined, {
      sesskey: sesskey || undefined,
      devMode: true,
      enableScraping: false
    });
    const syncManager = new SettingsSyncManager(client, 'chrome-extension');

    const trackedCourseIds = await getTrackedCourseIds();
    const timestamps = await getSettingsTimestamps();

    const localShared: Record<string, any> = {};

    // Package settings (strictly skip machine-local and local-only integration keys)
    for (const [key, rawValue] of Object.entries(settings)) {
      if (
        key === 'googleTasksEnabled' ||
        key === 'googleClientId' ||
        key.startsWith('localFs') ||
        key === 'keepSessionsAlive'
      ) {
        continue;
      }
      const value =
        key === 'watchedRecordingsAt'
          ? pruneWatchedRecordingsAt(
              rawValue as Record<string, number> | undefined,
              Date.now(),
              90,
              settings.watchedRecordings
            )
          : key === 'relativeProgressDays'
            ? clampRelativeProgressDays(rawValue)
            : rawValue;
      if (value !== undefined) {
        const ts = timestamps[key] || 0;
        const defaultVal = (DEFAULT_SETTINGS as unknown as Record<string, unknown>)[key];
        const isDefault =
          defaultVal !== undefined
            ? JSON.stringify(value) === JSON.stringify(defaultVal)
            : Array.isArray(value)
              ? value.length === 0
              : value !== null && typeof value === 'object'
                ? Object.keys(value).length === 0
                : value === null;
        // Only send default values if they were explicitly set (ts > 0)
        if (ts > 0 || !isDefault) {
          localShared[key] = {
            value,
            updatedAt: ts,
            deviceId: 'chrome-extension'
          };
        }
      }
    }

    // Package trackedCourseIds
    const tsTracked = timestamps['trackedCourseIds'] || 0;
    if (tsTracked > 0 || trackedCourseIds.length > 0) {
      localShared['trackedCourseIds'] = {
        value: trackedCourseIds,
        updatedAt: tsTracked,
        deviceId: 'chrome-extension'
      };
    }

    const merged = await syncManager.sync(localShared);
    if (sessionEpoch !== startEpoch) return;

    // Unwrap merged
    const newSettings: any = {};
    let newTrackedCourseIds: number[] | null = null;
    const latestTimestamps = await getSettingsTimestamps();
    const newTimestamps: Record<string, number> = { ...latestTimestamps };

    for (const [key, tracked] of Object.entries(merged)) {
      if (!tracked) continue;
      // Preserve local Google Tasks and machine-local integration toggles/config
      if (
        key === 'googleTasksEnabled' ||
        key === 'googleClientId' ||
        key.startsWith('localFs') ||
        key === 'keepSessionsAlive'
      ) {
        continue;
      }
      // Do not clobber a newer local edit made while sync was in-flight
      if ((latestTimestamps[key] || 0) > (timestamps[key] || 0) && (latestTimestamps[key] || 0) > (tracked.updatedAt || 0)) {
        continue;
      }
      newTimestamps[key] = tracked.updatedAt;

      if (key === 'trackedCourseIds') {
        newTrackedCourseIds = tracked.value;
      } else {
        // All shared keys (incl. Panopto: panoptoEnabled, coursesPanoptoMap, watchedRecordings)
        // use per-key last-write-wins so edits/removals propagate across devices.
        newSettings[key] = tracked.value;
      }
    }

    const latestTimestampsJson = JSON.stringify(latestTimestamps);
    const newTimestampsJson = JSON.stringify(newTimestamps);
    const timestampsChanged = newTimestampsJson !== latestTimestampsJson;

    const currentSettingsForDiff = await getSettings();
    const activeWatchedForPrune =
      (newSettings.watchedRecordings as string[] | undefined) ??
      currentSettingsForDiff.watchedRecordings;
    if (newSettings.watchedRecordingsAt !== undefined) {
      newSettings.watchedRecordingsAt = pruneWatchedRecordingsAt(
        newSettings.watchedRecordingsAt,
        Date.now(),
        90,
        activeWatchedForPrune
      );
    }
    if (newSettings.relativeProgressDays !== undefined) {
      newSettings.relativeProgressDays = clampRelativeProgressDays(newSettings.relativeProgressDays);
    }
    const changedSettings: Partial<ExtensionSettings> = {};
    const changedSettingsRec = changedSettings as Record<string, unknown>;
    for (const [k, v] of Object.entries(newSettings)) {
      const prevVal = (currentSettingsForDiff as unknown as Record<string, unknown>)[k];
      if (JSON.stringify(prevVal) !== JSON.stringify(v)) {
        changedSettingsRec[k] = v;
      }
    }
    const currentTrackedForDiff = await getTrackedCourseIds();
    const trackedChanged =
      newTrackedCourseIds !== null &&
      JSON.stringify(currentTrackedForDiff) !== JSON.stringify(newTrackedCourseIds);

    if (sessionEpoch !== startEpoch) return;

    if (
      Object.keys(changedSettings).length > 0 ||
      trackedChanged ||
      timestampsChanged
    ) {
      // Save back to storage without triggering another sync
      isWritingFromSettingsSync = true;
      try {
        if (Object.keys(changedSettings).length > 0) {
          await setSettings(changedSettings, true);
        }
        if (trackedChanged && newTrackedCourseIds !== null) {
          await setTrackedCourseIds(newTrackedCourseIds, true);
        }
        if (timestampsChanged) {
          lastSyncedTimestampsJson = newTimestampsJson;
          await setSettingsTimestamps(newTimestamps);
        }
      } finally {
        isWritingFromSettingsSync = false;
      }
      console.log('[SettingsSync] Successfully synced settings with Moodle.');
    }
  };
  const next = activeSettingsSyncChain.then(run);
  activeSettingsSyncChain = next.catch(() => {});
  return next;
}

async function fetchCourseStaffHandler(
  courseIds: number[],
  courseBaseUrls?: Record<number, string>,
  forceRefresh = false
): Promise<Record<number, CourseStaffMember[]>> {
  const epoch = sessionEpoch;
  const uniqueIds = Array.from(new Set(courseIds.map((id) => Number(id)).filter((id) => Number.isFinite(id) && id > 0)));
  if (uniqueIds.length === 0) return {};

  const storedCache = await getCachedCourseStaff();
  const cachedSync = await getCachedSyncResult();
  const combinedCache: Record<number, CourseStaffMember[]> = {
    ...(cachedSync?.courseStaff || {}),
    ...storedCache,
  };

  const byCourseId: Record<number, CourseStaffMember[]> = {};
  const idsToFetch: number[] = [];
  for (const cid of uniqueIds) {
    const cachedList =
      combinedCache[cid] ??
      (combinedCache as Record<string, CourseStaffMember[] | undefined>)[String(cid)];
    if (!forceRefresh && Array.isArray(cachedList) && cachedList.length > 0) {
      byCourseId[cid] = cachedList;
    } else {
      idsToFetch.push(cid);
    }
  }

  if (idsToFetch.length === 0) {
    return byCourseId;
  }

  const token = await getStoredToken();
  const sesskey = await getStoredSesskey();
  const settings = await getSettings();
  const storedCreds = await getMoodleCredentials();
  const validCreds =
    storedCreds && storedCreds.username && storedCreds.idNumber && storedCreds.password
      ? {
          username: storedCreds.username,
          idNumber: storedCreds.idNumber,
          password: storedCreds.password,
        }
      : undefined;

  const jar = new CookieJar();
  try {
    const moodleCookies = await browser.cookies.getAll({ domain: 'moodle.tau.ac.il' });
    if (moodleCookies && moodleCookies.length > 0) {
      jar.ingest(moodleCookies.map((c) => `${c.name}=${c.value}`).join('; '));
    }
  } catch {
    // Ignore cookie access errors
  }

  const client = token
    ? new MoodleClient(token, 'https://moodle.tau.ac.il', {
        sesskey: sesskey || undefined,
        devMode: false,
        enableScraping: false,
        lang: settings.language || 'he',
      })
    : null;

  const normalizeMoodleBase = (raw?: string): string => {
    if (!raw) return 'https://moodle.tau.ac.il';
    try {
      const parsed = new URL(raw);
      const yearMatch = parsed.pathname.match(/^\/(20\d{2})(?:\/|$)/);
      return yearMatch ? `${parsed.origin}/${yearMatch[1]}` : parsed.origin;
    } catch {
      return 'https://moodle.tau.ac.il';
    }
  };

  const newlyFetched: Record<number, CourseStaffMember[]> = {};
  for (const cid of idsToFetch) {
    if (epoch !== sessionEpoch) return {};
    const courseBase = normalizeMoodleBase(courseBaseUrls?.[cid] ?? (courseBaseUrls as Record<string, string> | undefined)?.[String(cid)]);
    let staff: CourseStaffMember[] = [];
    if (client && courseBase === 'https://moodle.tau.ac.il') {
      try {
        staff = await client.getCourseStaff(cid);
      } catch {
        staff = [];
      }
    }
    if (staff.length === 0) {
      try {
        staff = await fetchCourseStaffFromParticipantsPage(
          cid,
          courseBase,
          sesskey || undefined,
          jar,
          validCreds
        );
      } catch {
        staff = [];
      }
    }
    if (epoch !== sessionEpoch) return {};
    if (staff.length > 0) {
      byCourseId[cid] = staff;
      newlyFetched[cid] = staff;
    }
  }

  if (epoch !== sessionEpoch) return {};

  if (Object.keys(newlyFetched).length > 0) {
    try {
      await mergeCachedCourseStaff(newlyFetched);
      if (epoch !== sessionEpoch) return {};
      const latestCachedSync = await getCachedSyncResult();
      if (latestCachedSync && epoch === sessionEpoch) {
        latestCachedSync.courseStaff = { ...(latestCachedSync.courseStaff || {}), ...newlyFetched };
        await setCachedSyncResult(latestCachedSync);
      }
    } catch (e) {
      console.warn('[serviceWorker] Failed to persist fetched courseStaff to cache:', e);
    }
  }

  return byCourseId;
}

let activeBackgroundSyncPromise: Promise<SyncResult> | null = null;
let activeBackgroundSyncScope: SyncScope | null = null;
let activeSyncProgressPercent = 0;
let activeSyncState: any = null;

export async function performBackgroundSync(isManual = false, scope: SyncScope = 'all'): Promise<SyncResult> {
  while (activeBackgroundSyncPromise) {
    const activeScope = activeBackgroundSyncScope || 'all';
    const scopeCovered = activeScope === 'all' || activeScope === scope;
    if (scopeCovered && !isManual) {
      console.log('[serviceWorker] Returning existing in-flight background sync promise');
      return await activeBackgroundSyncPromise;
    }
    await activeBackgroundSyncPromise.catch(() => {});
  }

  const startEpoch = sessionEpoch;
  activeBackgroundSyncScope = scope;
  activeBackgroundSyncPromise = (async () => {
    activeSyncProgressPercent = 2;
    console.log(`--- STARTING SYNC (Triggered ${isManual ? 'manually' : 'via periodic alarm'}, scope=${scope}) ---`);
    let token = await getStoredToken();

    if (!token) {
      console.log('Sync skipped: No Moodle token stored.');
      throw new Error('Not authenticated with Moodle');
    }

  await browser.storage.local.set({ isSyncing: true });
  browser.runtime.sendMessage({ type: 'SYNC_START', isManual }).catch(() => { });

  let result;
  let syncErrMessage: string | undefined;
  try {
    // Pull any latest configuration from Moodle before syncing assignments
    try {
      await performSettingsSync();
    } catch (e) {
      console.warn('Non-fatal: Failed to pull settings before assignment sync', e);
    }

    // Refetch settings/trackedCourseIds in case they just updated from performSettingsSync!
    const trackedCourseIds = await getTrackedCourseIds();
    const settings = await getSettings();
    const prevResult = await getCachedSyncResult();
    const storedCourseStaffCache = await getCachedCourseStaff();
    const combinedCachedCourseStaff: Record<number, CourseStaffMember[]> = {
      ...(prevResult?.courseStaff || {}),
      ...storedCourseStaffCache,
    };
    const sesskey = await getStoredSesskey();
    const storedCreds = await getMoodleCredentials();
    const validCreds =
      storedCreds && storedCreds.username && storedCreds.idNumber && storedCreds.password
        ? {
            username: storedCreds.username,
            idNumber: storedCreds.idNumber,
            password: storedCreds.password,
          }
        : undefined;

    console.log(
      `[serviceWorker] Sync config: panoptoEnabled=${settings.panoptoEnabled ?? true}, panoptoSyncFromDate=${settings.panoptoSyncFromDate ?? 'all'}, scrapingEnabled=false (legacy), coursesPanoptoMap=`,
      settings.coursesPanoptoMap || {}
    );

    let moodleCookiesHeader: string | undefined;
    try {
      const moodleCookies = await browser.cookies.getAll({ domain: 'moodle.tau.ac.il' });
      if (moodleCookies && moodleCookies.length > 0) {
        moodleCookiesHeader = moodleCookies.map((c) => `${c.name}=${c.value}`).join('; ');
      }
    } catch (_) {}

    await syncPanoptoCookieToDnr().catch(() => {});

    try {
      result = await runSync(
        token,
        trackedCourseIds,
        (msg, progress) => {
          const percent = typeof progress === 'number'
            ? progress
            : (progress && typeof progress.percent === 'number' ? progress.percent : undefined);
          if (percent !== undefined) {
            activeSyncProgressPercent = percent;
          }
          if (typeof progress === 'object' && progress !== null) {
            activeSyncState = progress;
          }
          browser.runtime.sendMessage({
            type: 'SYNC_PROGRESS',
            msg,
            percent,
            stage: typeof progress === 'object' ? progress.stage : undefined,
            syncState: typeof progress === 'object' ? progress : undefined,
          }).catch(() => { });
          console.log(`[Sync Progress${percent !== undefined ? ` ${percent}%` : ''}] ${msg}`);
        },
        undefined,
        validCreds,
        moodleCookiesHeader,
        sesskey || undefined,
        (partial) => {
          if (sessionEpoch !== startEpoch) return;
          if (partial.courseStaff && Object.keys(partial.courseStaff).length > 0) {
            mergeCachedCourseStaff(partial.courseStaff).catch(() => {});
          }
          browser.runtime.sendMessage({ type: 'SYNC_PARTIAL', partial }).catch(() => { });
        },
        {
          scope,
          cachedAssignments: prevResult?.assignments,
          enableScraping: false,
          enablePanopto: settings.panoptoEnabled ?? true,
          panoptoSyncFromDate: settings.panoptoSyncFromDate ?? null,
          coursesPanoptoMap: settings.coursesPanoptoMap,
          cachedDiscoveredPanoptoFolders: prevResult?.discoveredPanoptoFolders,
          coursesPanoptoStaff: settings.coursesPanoptoStaff,
          cachedCourseStaff: combinedCachedCourseStaff,
          lang: settings.language || 'he',
          onEnsurePanoptoAuth: (forceRefresh) =>
            ensurePanoptoAuthViaHiddenTab(validCreds, Boolean(forceRefresh)),
        }
      );
    } catch (err: any) {
      let retrySuccessful = false;
      const isInvalidTokenErr =
        err?.errorcode === 'invalidtoken' ||
        (typeof err?.message === 'string' && err.message.toLowerCase().includes('invalidtoken'));
      if (isInvalidTokenErr) {
        if (sessionEpoch !== startEpoch) {
          throw new Error('Session changed during sync');
        }
        console.log('Token invalid/expired. Attempting automatic background re-login...');
        const creds = await getMoodleCredentials();
        const gate = canAttemptAutoReauth(await getSessionKeepAliveState());
        if (gate.allowed && creds && creds.username && creds.idNumber && creds.password) {
          try {
            const newToken = await loginTauSso(
              creds.username,
              creds.idNumber,
              creds.password,
              false,
              { preservePanopto: true }
            );
            if (sessionEpoch !== startEpoch) {
              throw new Error('Session changed during sync');
            }
            console.log('Automatic re-login successful! Retrying sync...');
            await setSessionKeepAliveState(recordAutoReauthSuccess(await getSessionKeepAliveState(), 'moodle'));
            const newSesskey = await getStoredSesskey();
            let refreshedCookiesHeader: string | undefined = moodleCookiesHeader;
            try {
              const freshCookies = await browser.cookies.getAll({ domain: 'moodle.tau.ac.il' });
              if (freshCookies && freshCookies.length > 0) {
                refreshedCookiesHeader = freshCookies.map((c) => `${c.name}=${c.value}`).join('; ');
              }
            } catch (_) {}
            
            result = await runSync(
              newToken,
              trackedCourseIds,
              (msg, progress) => {
                const percent = typeof progress === 'number'
                  ? progress
                  : (progress && typeof progress.percent === 'number' ? progress.percent : undefined);
                if (percent !== undefined) {
                  activeSyncProgressPercent = percent;
                }
                if (typeof progress === 'object' && progress !== null) {
                  activeSyncState = progress;
                }
                browser.runtime.sendMessage({
                  type: 'SYNC_PROGRESS',
                  msg,
                  percent,
                  stage: typeof progress === 'object' ? progress.stage : undefined,
                  syncState: typeof progress === 'object' ? progress : undefined,
                }).catch(() => { });
                console.log(`[Sync Progress Retry${percent !== undefined ? ` ${percent}%` : ''}] ${msg}`);
              },
              undefined,
              validCreds,
              refreshedCookiesHeader,
              newSesskey || undefined,
              (partial) => {
                if (sessionEpoch !== startEpoch) return;
                if (partial.courseStaff && Object.keys(partial.courseStaff).length > 0) {
                  mergeCachedCourseStaff(partial.courseStaff).catch(() => {});
                }
                browser.runtime.sendMessage({ type: 'SYNC_PARTIAL', partial }).catch(() => { });
              },
              {
                scope,
                cachedAssignments: prevResult?.assignments,
                enableScraping: false,
                enablePanopto: settings.panoptoEnabled ?? true,
                panoptoSyncFromDate: settings.panoptoSyncFromDate ?? null,
                coursesPanoptoMap: settings.coursesPanoptoMap,
                cachedDiscoveredPanoptoFolders: prevResult?.discoveredPanoptoFolders,
                coursesPanoptoStaff: settings.coursesPanoptoStaff,
                cachedCourseStaff: combinedCachedCourseStaff,
                lang: settings.language || 'he',
                onEnsurePanoptoAuth: (forceRefresh) =>
                  ensurePanoptoAuthViaHiddenTab(validCreds, Boolean(forceRefresh)),
              }
            );
            retrySuccessful = true;
          } catch (loginErr: any) {
            if (sessionEpoch !== startEpoch) {
              throw loginErr;
            }
            console.error('Automatic background re-login failed:', loginErr);
            const category = classifySsoLoginErrorCategory(loginErr?.message);
            const prevState = await getSessionKeepAliveState();
            await setSessionKeepAliveState(recordAutoReauthFailure(prevState, category));
            if (category === 'invalid_credentials' && prevState.credentialsInvalidatedAt === null) {
              await notifyCredentialsInvalidated();
            }
          }
        }
        
        if (!retrySuccessful) {
          if (sessionEpoch !== startEpoch) {
            throw new Error('Session changed during sync');
          }
          console.log('Automatic re-login failed or no credentials. Prompting user to re-login.');
          browser.notifications.create('moodle_token_expired', {
            type: 'basic',
            iconUrl: browser.runtime.getURL('icon-128.png'),
            title: 'Moodle Session Expired',
            message: 'Your Moodle session has expired. Please open Noodle to log in again.',
          });
          throw new Error('Moodle session expired');
        }
      } else {
        throw err;
      }
    }

    if (!result) {
      throw new Error('Sync failed: No result returned');
    }

    if (sessionEpoch !== startEpoch) {
      console.log('[serviceWorker] Account session changed during sync; discarding stale sync result.');
      return result;
    }

    // Merge scoped sync results onto previous cache so untouched fields remain intact
    if (scope === 'assignments' && prevResult) {
      result = {
        ...prevResult,
        assignments: result.assignments,
        gradeSummaries: result.gradeSummaries,
        errors: [
          ...(Array.isArray(prevResult.errors)
            ? prevResult.errors.filter((e: any) => /panopto/i.test(`${e?.context || ''} ${e?.message || ''}`))
            : []),
          ...(result.errors || []),
        ],
        syncedAt: result.syncedAt,
      };
    } else if (scope === 'recordings' && prevResult) {
      result = {
        ...prevResult,
        recordings: result.recordings,
        courseStaff: { ...(prevResult.courseStaff || {}), ...(result.courseStaff || {}) },
        discoveredPanoptoFolders: {
          ...(prevResult.discoveredPanoptoFolders || {}),
          ...(result.discoveredPanoptoFolders || {}),
        },
        errors: [
          ...(Array.isArray(prevResult.errors)
            ? prevResult.errors.filter((e: any) => !/panopto/i.test(`${e?.context || ''} ${e?.message || ''}`))
            : []),
          ...(result.errors || []),
        ],
        syncedAt: result.syncedAt,
      };
    }

    // Save results to storage
    if (result.courseStaff && Object.keys(result.courseStaff).length > 0) {
      await mergeCachedCourseStaff(result.courseStaff);
    }
    await setCachedSyncResult(result);
    await updateActionBadge();

    // Enqueue newly added or updated files for local FS mirroring (full sync only)
    if (scope === 'all') {
      enqueueLocalFsSync({ reauthenticate: reauthenticateForLocalFs }).catch((e) => {
        console.warn('[LocalFS] Non-fatal error queueing files after sync:', e);
      });
    }

    // Check and fire notifications for new or upcoming assignments
    if ((scope === 'all' || scope === 'assignments') && settings.notificationsEnabled) {
      await checkAndNotify(result.assignments, prevResult?.assignments || [], settings);
    }

    // Trigger Google Tasks sync if enabled
    let googleSyncError: string | null = null;
    if (sessionEpoch === startEpoch && (scope === 'all' || scope === 'assignments') && settings.googleTasksEnabled) {
      try {
        await triggerGoogleTasksSync(false);
        if (sessionEpoch === startEpoch) {
          await browser.storage.local.set({ googleTasksAuthError: null, googleTasksLastSync: Date.now(), lastGoogleAuthAlertTime: 0 });
        }
      } catch (e: any) {
        googleSyncError = e?.message || String(e);
        console.error('Google Tasks sync failed:', e);
        if (sessionEpoch === startEpoch) {
          await browser.storage.local.set({ googleTasksAuthError: googleSyncError });
        }

        // Alert user via browser notification if unauthenticated (throttled to at most once per 24 hours)
        try {
          const { lastGoogleAuthAlertTime } = (await browser.storage.local.get('lastGoogleAuthAlertTime')) as {
            lastGoogleAuthAlertTime?: number;
          };
          const now = Date.now();
          if (!lastGoogleAuthAlertTime || now - lastGoogleAuthAlertTime > 24 * 60 * 60 * 1000) {
            await browser.notifications.create('google_tasks_auth_alert', {
              type: 'basic',
              iconUrl: browser.runtime.getURL('icon-128.png'),
              title: 'Noodle — Google Tasks',
              message: 'סנכרון Google Tasks נכשל: נדרש אימות. לחץ לפתיחת Noodle.',
            });
            await browser.storage.local.set({ lastGoogleAuthAlertTime: now });
          }
        } catch {
          // notification fallback
        }
      }
    }
    if (result && googleSyncError) {
      (result as any).googleSyncError = googleSyncError;
    }
  } catch (outerErr: any) {
    syncErrMessage = outerErr?.message || String(outerErr);
    throw outerErr;
  } finally {
    activeSyncProgressPercent = 0;
    activeSyncState = null;
    activeBackgroundSyncScope = null;
    // Save syncing state and notify listeners
    await browser.storage.local.set({ isSyncing: false });
    const isStale = sessionEpoch !== startEpoch;
    browser.runtime
      .sendMessage({
        type: 'SYNC_COMPLETE',
        ...(isStale ? { stale: true } : { result }),
        error: syncErrMessage,
      })
      .catch(() => { });
    // Reschedule the alarm to exactly X minutes from now to align with this sync
    const periodInMinutes = await getSyncIntervalMinutes();
    await browser.alarms.create('periodicSync', { periodInMinutes });
  }

    return result;
  })();

  try {
    return await activeBackgroundSyncPromise;
  } finally {
    activeBackgroundSyncPromise = null;
  }
}

async function getLaunchWebAuthFlowToken(clientId: string, interactive: boolean, forceRefresh = false): Promise<string> {
  const cached = (await browser.storage.local.get(['googleAccessToken', 'googleTokenExpiry', 'googleUserEmail'])) as {
    googleAccessToken?: string;
    googleTokenExpiry?: number;
    googleUserEmail?: string;
  };

  if (!forceRefresh) {
    if (cached.googleAccessToken && cached.googleTokenExpiry && cached.googleTokenExpiry > Date.now() + 60000) {
      return cached.googleAccessToken;
    }
  }

  const redirectUrl = getGoogleOAuthRedirectUrl();

  const userEmail = cached.googleUserEmail;
  const hintParam = userEmail ? `&login_hint=${encodeURIComponent(userEmail)}` : '';
  const baseAuthUrl = `https://accounts.google.com/o/oauth2/v2/auth?client_id=${encodeURIComponent(clientId)}&response_type=token&redirect_uri=${encodeURIComponent(redirectUrl)}&scope=${encodeURIComponent('https://www.googleapis.com/auth/tasks email')}${hintParam}`;

  const executeAuth = (url: string, isInteractive: boolean): Promise<string> => {
    return new Promise((resolve, reject) => {
      browser.identity.launchWebAuthFlow({ url, interactive: isInteractive })
        .then((responseUrl) => {
          if (!responseUrl) {
            return reject(new Error('OAuth flow canceled or returned empty response.'));
          }

          try {
            const urlObj = new URL(responseUrl);
            const hashParams = new URLSearchParams(urlObj.hash.startsWith('#') ? urlObj.hash.substring(1) : urlObj.hash);
            const searchParams = urlObj.searchParams;
            const token = hashParams.get('access_token') || searchParams.get('access_token');
            const expiresIn = hashParams.get('expires_in') || searchParams.get('expires_in');
            const error = hashParams.get('error') || searchParams.get('error');

            if (error) {
              return reject(new Error(`Google OAuth error: ${error}`));
            }

            if (!token) {
              return reject(new Error('Access token not found in Google OAuth response.'));
            }

            const expiryTime = Date.now() + (expiresIn ? parseInt(expiresIn, 10) * 1000 : 3600 * 1000);
            browser.storage.local.set({
              googleAccessToken: token,
              googleTokenExpiry: expiryTime
            }).then(() => {
              // Fetch user email for future silent login_hint
              fetch('https://www.googleapis.com/oauth2/v3/tokeninfo?access_token=' + encodeURIComponent(token))
                .then((r) => r.json())
                .then((info) => {
                  const email = info?.email || info?.sub;
                  if (email) {
                    browser.storage.local.set({ googleUserEmail: email }).catch(() => {});
                  }
                })
                .catch(() => {});
              resolve(token);
            });
          } catch (err: any) {
            reject(new Error(err.message || String(err)));
          }
        }).catch((err: any) => {
          reject(new Error(err.message || String(err)));
        });
    });
  };

  // 1. Try silent refresh first (prompt=none)
  try {
    const silentUrl = `${baseAuthUrl}&prompt=none`;
    return await executeAuth(silentUrl, false);
  } catch {
    // 2. If silent refresh fails and interactive is allowed, launch interactive popup
    if (interactive) {
      return await executeAuth(baseAuthUrl, true);
    }
    throw new Error('Google Tasks authentication required. Please connect in settings.');
  }
}

async function triggerGoogleTasksSync(interactive: boolean): Promise<string> {
  const settings = await getSettings();
  if (!settings.googleTasksEnabled) {
    return 'Google Tasks sync is disabled in settings';
  }

  const cachedResult = await getCachedSyncResult();
  if (!cachedResult) {
    return 'No assignments found to sync';
  }

  let accessToken: string;
  const customClientId = settings.googleClientId?.trim();
  const manifestClientId = (browser.runtime.getManifest() as any).oauth2?.client_id;
  const clientId = customClientId || manifestClientId;

  if (!clientId) {
    throw new Error('No Google Client ID provided. Please configure one in settings.');
  }

  accessToken = await getLaunchWebAuthFlowToken(clientId, interactive);

  const syncErrors: string[] = [];
  let listId: string;
  try {
    listId = await getOrCreateTaskList(accessToken, settings.googleTasksListName, (err: string) => {
      syncErrors.push(err);
    });
  } catch (err: any) {
    // If cached token was revoked or expired early (401), refresh token and retry once
    if (String(err?.message || err).includes('401')) {
      if (interactive) {
        await browser.storage.local.remove(['googleAccessToken', 'googleTokenExpiry']);
        accessToken = await getLaunchWebAuthFlowToken(clientId, true, true);
        syncErrors.length = 0;
        listId = await getOrCreateTaskList(accessToken, settings.googleTasksListName, (e: string) => {
          syncErrors.push(e);
        });
      } else {
        try {
          accessToken = await getLaunchWebAuthFlowToken(clientId, false, true);
          syncErrors.length = 0;
          listId = await getOrCreateTaskList(accessToken, settings.googleTasksListName, (e: string) => {
            syncErrors.push(e);
          });
        } catch {
          await browser.storage.local.remove(['googleAccessToken', 'googleTokenExpiry']);
          throw err;
        }
      }
    } else {
      throw err;
    }
  }

  const trackedCourseIds = await getTrackedCourseIds();
  const rawAssignments = await getMergedBackgroundAssignments(cachedResult, trackedCourseIds);
  const mappedAssignments = rawAssignments.map((a: any) => {
    const nickname = settings.coursesCustomNames?.[a.courseId];
    return nickname && nickname.trim() ? { ...a, courseName: nickname.trim() } : a;
  });

  const { syncedCount, errors } = await syncAssignmentsToGoogleTasks(
    accessToken,
    listId,
    mappedAssignments,
    {
      hiddenAssignmentIds: settings.hiddenAssignments || [],
      completedAssignmentIds: settings.completedAssignments || [],
      uncompletedAssignmentIds: settings.uncompletedAssignments || [],
      syncWithoutDeadline: settings.syncWithoutDeadline ?? false,
    }
  );

  const allErrors = [...syncErrors, ...errors];

  if (allErrors.length > 0) {
    console.warn('Google Tasks sync encountered errors:', allErrors);
    return `Synced ${syncedCount} tasks with ${allErrors.length} errors.`;
  } else {
    return `Successfully synced ${syncedCount} tasks to Google Tasks.`;
  }
}

async function checkAndNotify(newAssigns: any[], oldAssigns: any[], settings?: any) {
  const activeSettings = settings || (await getSettings());

  const oldIds = new Set(oldAssigns.map((a) => a.uid || getActivityUid(a)));
  const allLocal = await browser.storage.local.get(null);
  const newNotifiedUpdates: Record<string, boolean> = {};

  for (const assign of newAssigns) {
    const uid = assign.uid || getActivityUid(assign);
    // Skip hidden, completed/submitted, or undated assignments
    if (
      !assign.deadline ||
      isActivityHidden(assign, activeSettings.hiddenAssignments) ||
      isActivityCompleted(assign, activeSettings.completedAssignments, activeSettings.uncompletedAssignments)
    ) {
      continue;
    }

    const courseDisplayName = decodeHTMLEntities(
      activeSettings.coursesCustomNames?.[assign.courseId]?.trim() || assign.courseName || ''
    );
    const assignName = decodeHTMLEntities(assign.name || '');
    const isHe = activeSettings.language !== 'en';
    const deadline = new Date(assign.deadline);
    const hasValidDeadline = !Number.isNaN(deadline.getTime());

    // 1. Notify for new assignments (only if we already had a previous sync snapshot)
    if (oldAssigns.length > 0 && !oldIds.has(uid)) {
      const formattedDeadline = hasValidDeadline
        ? deadline.toLocaleString(isHe ? 'he-IL' : 'en-US')
        : '';
      const deadlineText = formattedDeadline
        ? isHe
          ? `תאריך הגשה: ${formattedDeadline}`
          : `Due: ${formattedDeadline}`
        : '';

      browser.notifications.create(`new_assign_${uid}`, {
        type: 'basic',
        iconUrl: browser.runtime.getURL('icon-128.png'),
        title: isHe ? 'מטלה חדשה במודל' : 'New Moodle Assignment',
        message: [assignName, courseDisplayName, deadlineText].filter(Boolean).join('\n'),
      });
    }

    // 2. Notify for upcoming deadlines
    if (!hasValidDeadline) continue;
    const hoursLeft = (deadline.getTime() - Date.now()) / (1000 * 60 * 60);

    const key24h = `notified_24h_${uid}`;
    const wasNotified24h = !!allLocal[key24h] || !!newNotifiedUpdates[key24h];
    if (hoursLeft <= 24 && hoursLeft > 1 && !wasNotified24h) {
      const roundedHours = Math.max(1, Math.round(hoursLeft));
      const dueInText = isHe
        ? roundedHours === 1
          ? 'נותרה שעה אחת'
          : `נותרו ${roundedHours} שעות`
        : roundedHours === 1
          ? 'Due in 1 hour'
          : `Due in ${roundedHours} hours`;
      browser.notifications.create(`upcoming_24h_${uid}`, {
        type: 'basic',
        iconUrl: browser.runtime.getURL('icon-128.png'),
        title: isHe ? 'מטלה להגשה תוך 24 שעות' : 'Assignment Due Within 24 Hours',
        message: `${assignName}\n${courseDisplayName}\n${dueInText}`,
      });
      newNotifiedUpdates[key24h] = true;
    }

    const key1h = `notified_1h_${uid}`;
    const wasNotified1h = !!allLocal[key1h] || !!newNotifiedUpdates[key1h];
    if (hoursLeft <= 1 && hoursLeft > 0 && !wasNotified1h) {
      browser.notifications.create(`upcoming_1h_${uid}`, {
        type: 'basic',
        iconUrl: browser.runtime.getURL('icon-128.png'),
        title: isHe ? 'מטלה להגשה תוך שעה!' : 'Assignment Due In 1 Hour!',
        message: isHe
          ? `${assignName}\n${courseDisplayName}\nההגשה מסתיימת בקרוב!`
          : `${assignName}\n${courseDisplayName}\nDue soon!`,
      });
      newNotifiedUpdates[key1h] = true;
    }
  }

  if (Object.keys(newNotifiedUpdates).length > 0) {
    await browser.storage.local.set(newNotifiedUpdates);
  }
}

// --------------------------------------------------------------------------
// Programmatic TAU SSO Login
// --------------------------------------------------------------------------

async function loginTauSso(
  username: string,
  idNumber: string,
  pass: string,
  skipInvalidate = false,
  options?: { preservePanopto?: boolean }
): Promise<string> {
  const epoch = sessionEpoch;
  // 0. Force a clean session state unless skipInvalidate is set.
  if (!skipInvalidate) {
    try {
      await invalidateSsoSession({ preservePanopto: options?.preservePanopto });
    } catch (e) {
      console.log('Failed to invalidate existing SSO session before login', e);
    }
  }
  if (epoch !== sessionEpoch) {
    throw new Error('Session changed during login');
  }

  // 1. Initial request to login/index.php to get baseUrl
  let ssoUrl = '';
  let baseUrl = '';

  const initialRes = await fetch('https://moodle.tau.ac.il/login/index.php', { credentials: 'include' });
  const urlAfterLogin = initialRes.url;
  
  if (urlAfterLogin.includes('/auth/saml2/login.php')) {
    baseUrl = urlAfterLogin.split('/auth')[0];
    const samlRes = await fetch(urlAfterLogin, { credentials: 'include' });
    ssoUrl = samlRes.url;
  } else {
    baseUrl = 'https://moodle.tau.ac.il'; // Fallback
    ssoUrl = urlAfterLogin;
  }

  if (!ssoUrl.includes('nidp.tau.ac.il')) {
    // We may already be logged in (valid session cookies). If we landed on a
    // Moodle page, try to extract the sesskey and token directly.
    if (ssoUrl.includes('moodle.tau.ac.il')) {
      console.log('[loginTauSso] Already logged into Moodle, extracting sesskey from dashboard...');
      const dashboardRes = await fetch(ssoUrl, { credentials: 'include' });
      const dashboardHtml = await dashboardRes.text();
      const dashSesskeyMatch = dashboardHtml.match(/"sesskey":"([^"]+)"/);
      if (dashSesskeyMatch) {
        if (epoch !== sessionEpoch) {
          throw new Error('Session changed during login');
        }
        const sesskey = dashSesskeyMatch[1];
        await setStoredSesskey(sesskey);

        if (!baseUrl) {
          const myUrlMatch = dashboardRes.url.match(/^(https:\/\/[^/]+\/(?:[0-9]{4}\/)?)/);
          baseUrl = myUrlMatch ? myUrlMatch[1].replace(/\/$/, '') : 'https://moodle.tau.ac.il';
        }

        // Reuse the token-reset logic to get a fresh wstoken
        let scrapedToken: string | null = null;
        try {
          const manageUrl = `${baseUrl}/user/managetoken.php`;
          const manageRes = await fetch(manageUrl, { credentials: 'include' });
          const manageHtml = await manageRes.text();
          const trs = manageHtml.split(/<tr/i);
          const targetTr = trs.find(t => /moodle\s+mobile\s+web\s+service/i.test(t) || /moodle_mobile_app/i.test(t))
                        || trs.find(t => /mobile/i.test(t));
          const tokenMatch = targetTr ? targetTr.match(/action=resetwstoken(?:&amp;|&)tokenid=(\d+)/i) : null;
          if (tokenMatch) {
            if (epoch !== sessionEpoch) {
              throw new Error('Session changed during login');
            }
            const tokenId = tokenMatch[1];
            const resetUrl = `${manageUrl}?action=resetwstoken&tokenid=${tokenId}&confirm=1&sesskey=${sesskey}`;
            const resetRes = await fetch(resetUrl, { credentials: 'include' });
            const resetHtml = await resetRes.text();
            const finalTokenMatch = resetHtml.match(/id="copytoclipboardtoken"[^>]*>([a-f0-9]{32})<\/div>/i) || resetHtml.match(/([a-f0-9]{32})/);
            if (finalTokenMatch) {
              scrapedToken = finalTokenMatch[1].trim();
            }
          }
        } catch (e) {
          if (epoch !== sessionEpoch) throw e;
          console.warn('[loginTauSso] Could not scrape mobile token from dashboard session:', e);
        }

        if (epoch !== sessionEpoch) {
          throw new Error('Session changed during login');
        }
        const finalToken = scrapedToken || `web_session_${Date.now()}`;
        await setStoredToken(finalToken);
        console.log('[loginTauSso] Recovered token from existing dashboard session');
        return finalToken;
      }
    }
    throw new Error('Did not redirect to TAU SSO. URL: ' + ssoUrl);
  }

  // 2. Parse the auto-submitting form that sets up the SAML session
  let html1 = await (await fetch(ssoUrl, { credentials: 'include' })).text();
  const formActionMatch1 = html1.match(/<form[^>]+action=["']([^"']+)["']/i);
  if (formActionMatch1) {
    const action = formActionMatch1[1];
    ssoUrl = action.startsWith('http') ? action : new URL(action, 'https://nidp.tau.ac.il').href;

    const params = new URLSearchParams();
    const inputs = [...html1.matchAll(/<input[^>]+name=["']([^"']+)["'][^>]+value=["']([^"']+)["']/gi)];
    inputs.forEach(m => params.append(decodeHTMLEntities(m[1]), decodeHTMLEntities(m[2])));

    await fetch(ssoUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      credentials: 'include',
      body: params
    });
  }

  // 3. Initiate login sequence
  await fetch(ssoUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    credentials: 'include',
    body: 'option=credential&initiateLoginSequence=true&isAjax=true'
  });

  // 4. Submit credentials
  const credRes = await fetch(ssoUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    credentials: 'include',
    body: `option=credential&isAjax=true&Ecom_User_ID=${encodeURIComponent(username)}&Ecom_User_Pid=${encodeURIComponent(idNumber)}&Ecom_Password=${encodeURIComponent(pass)}`
  });

  const credText = await credRes.text();

  if (credText.replace(/\s/g, '').includes('"isError":true')) {
    let errorCode = 'Invalid username, ID, or password';
    try {
      const credData = JSON.parse(credText);
      errorCode = credData.errorCode === 'WRONG_USERNAME_OR_PASSWORD' ? 'שם משתמש ת.ז. או סיסמה אינם נכונים' : credData.errorCode;
    } catch (e) { }
    throw new Error(errorCode);
  }

  // 5. Complete SSO.
  const finalSsoRes = await fetch(ssoUrl, { credentials: 'include' });
  const html2 = await finalSsoRes.text();

  let samlResponse = '';
  let relayState = '';
  const finalInputs = [...html2.matchAll(/<input([^>]+)>/gi)];
  for (const m of finalInputs) {
    const nMatch = m[1].match(/name=["']([^"']+)["']/i);
    const vMatch = m[1].match(/value=["']([^"']+)["']/i);
    if (nMatch && vMatch) {
      if (nMatch[1] === 'SAMLResponse') samlResponse = vMatch[1];
      if (nMatch[1] === 'RelayState') relayState = vMatch[1];
    }
  }

  const actionMatch = html2.match(/<form[^>]+action=["']([^"']+)["']/i);

  if (!actionMatch || !samlResponse) {
    const debugHtml = html2.length > 500 ? html2.substring(0, 500) + '...' : html2;
    throw new Error('SAML Parsing Failed. HTML: ' + debugHtml);
  }

  const actionUrl = decodeHTMLEntities(actionMatch[1]);
  samlResponse = decodeHTMLEntities(samlResponse);
  relayState = relayState ? decodeHTMLEntities(relayState) : '';

  const bodyParams = new URLSearchParams();
  bodyParams.append('SAMLResponse', samlResponse);
  if (relayState) {
    bodyParams.append('RelayState', relayState);
  }

  // 6. Submit SAML response back to Moodle.
  const moodleRes = await fetch(actionUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    credentials: 'include',
    body: bodyParams
  });

  const moodleHtml = await moodleRes.text();
  const sesskeyMatch = moodleHtml.match(/"sesskey":"([^"]+)"/);
  
  if (!sesskeyMatch) {
    throw new Error('Failed to extract sesskey from Moodle dashboard after SSO login');
  }
  
  if (!baseUrl) {
     const myUrlMatch = moodleRes.url.match(/^(https:\/\/[^/]+\/(?:[0-9]{4}\/)?)/);
     baseUrl = myUrlMatch ? myUrlMatch[1].replace(/\/$/, '') : 'https://moodle.tau.ac.il';
  }

  if (epoch !== sessionEpoch) {
    throw new Error('Session changed during login');
  }

  const sesskey = sesskeyMatch[1];
  await setStoredSesskey(sesskey);
  
    // 7. Try to scrape managetoken.php and reset the token for Moodle Mobile App
  let scrapedToken: string | null = null;
  try {
    const manageUrl = `${baseUrl}/user/managetoken.php`;
    const manageRes = await fetch(manageUrl, { credentials: 'include' });
    const manageHtml = await manageRes.text();
    
    // Split by tr to ensure we only get the token for the mobile app
    const trs = manageHtml.split(/<tr/i);
    const targetTr = trs.find(t => /moodle\s+mobile\s+web\s+service/i.test(t) || /moodle_mobile_app/i.test(t))
                  || trs.find(t => /mobile/i.test(t));
    
    const tokenMatch = targetTr ? targetTr.match(/action=resetwstoken(?:&amp;|&)tokenid=(\d+)/i) : null;
    
    if (tokenMatch) {
      if (epoch !== sessionEpoch) {
        throw new Error('Session changed during login');
      }
      const tokenId = tokenMatch[1];
      
      // Reset the token via GET confirmation link
      const resetUrl = `${manageUrl}?action=resetwstoken&tokenid=${tokenId}&confirm=1&sesskey=${sesskey}`;
      const resetRes = await fetch(resetUrl, { credentials: 'include' });
      const resetHtml = await resetRes.text();
      
      // Read the redirected HTML to find the newly generated 32-hex wstoken
      const finalTokenMatch = resetHtml.match(/id="copytoclipboardtoken"[^>]*>([a-f0-9]{32})<\/div>/i) || resetHtml.match(/([a-f0-9]{32})/);
      if (finalTokenMatch) {
        scrapedToken = finalTokenMatch[1].trim();
      }
    }
  } catch (e) {
    if (epoch !== sessionEpoch) throw e;
    console.warn('[loginTauSso] Could not scrape mobile token, proceeding with web session fallback:', e);
  }

  if (epoch !== sessionEpoch) {
    throw new Error('Session changed during login');
  }

  const finalToken = scrapedToken || `web_session_${Date.now()}`;
  await setStoredToken(finalToken);
  return finalToken;
}

// --------------------------------------------------------------------------
// Hidden-Tab Panopto SSO Auto-Login
// --------------------------------------------------------------------------

export interface PanoptoStepResult {
  status: string;
  detail?: string;
}

/**
 * Secret-free probe executed in MAIN world solely to inspect `window.Panopto.user`.
 */
export function probePanoptoMainWorldUser(): PanoptoStepResult | null {
  try {
    const win = window as any;
    const host = window.location.hostname.toLowerCase();
    const isPanoptoHost =
      host === 'panopto.eu' ||
      host.endsWith('.panopto.eu') ||
      host === 'panopto.tau.ac.il' ||
      host.endsWith('.panopto.tau.ac.il');
    if (!isPanoptoHost) {
      return null;
    }
    const panoptoUser = win.Panopto?.user;
    const isPanoptoAuthed = Boolean(
      panoptoUser?.isAuthenticated &&
        panoptoUser?.userId &&
        String(panoptoUser.userId) !== '00000000-0000-0000-0000-000000000000'
    );
    if (!isPanoptoAuthed) {
      return null;
    }
    const href = window.location.href;
    const now = Date.now();
    if (href.includes('/Auth/Login.aspx')) {
      if (!win.__noodleAuthedRedirectAt || now - win.__noodleAuthedRedirectAt > 3000) {
        win.__noodleAuthedRedirectAt = now;
        window.location.href = 'https://tau.cloud.panopto.eu/Panopto/Pages/Home.aspx';
      }
      return { status: 'panopto_already_authenticated_redirecting', detail: href };
    }
    return { status: 'panopto_already_authenticated', detail: href };
  } catch {
    return null;
  }
}

/**
 * Self-contained DOM script injected into the hidden Panopto/SSO tab.
 * Mirrors the Playwright login flow from `legacy/clients/panopto_client.py`:
 * 1. Clicks `#PageContentPlaceholder_loginControl_externalLoginButton` on `tau.cloud.panopto.eu`
 * 2. Detects NIDP invalid-credential errors immediately and submits credentials at most once
 * 3. Waits for redirect back to `/Panopto/Pages/**`
 */
export function injectedPanoptoLoginStep(
  username: string,
  idNumber: string,
  password: string
): PanoptoStepResult {
  try {
    const win = window as any;
    const now = Date.now();
    const host = window.location.hostname.toLowerCase();
    const href = window.location.href;

    // 1. On Panopto domain: check if already authenticated or trigger external SSO login
    if (
      host === 'panopto.eu' ||
      host.endsWith('.panopto.eu') ||
      host === 'panopto.tau.ac.il' ||
      host.endsWith('.panopto.tau.ac.il')
    ) {
      const panoptoUser = win.Panopto?.user;
      const isPanoptoAuthed = Boolean(
        panoptoUser?.isAuthenticated &&
          panoptoUser?.userId &&
          String(panoptoUser.userId) !== '00000000-0000-0000-0000-000000000000'
      );
      if (isPanoptoAuthed) {
        if (href.includes('/Auth/Login.aspx')) {
          if (!win.__noodleAuthedRedirectAt || now - win.__noodleAuthedRedirectAt > 3000) {
            win.__noodleAuthedRedirectAt = now;
            window.location.href = 'https://tau.cloud.panopto.eu/Panopto/Pages/Home.aspx';
          }
          return { status: 'panopto_already_authenticated_redirecting', detail: href };
        }
        return { status: 'panopto_already_authenticated', detail: href };
      }

      const providerSelect = document.querySelector<HTMLSelectElement>(
        '#PageContentPlaceholder_loginControl_providerDropdown, select[id*="providerDropdown"]'
      );
      if (providerSelect && (!providerSelect.value || providerSelect.value === 'panoptointernal')) {
        const options = Array.from(providerSelect.options);
        const currentYear = String(new Date().getFullYear());
        const moodleOpt =
          options.find((o) => o.value === `Moodle${currentYear}`) ||
          options.find((o) => o.value.toLowerCase().startsWith('moodle'));
        if (moodleOpt) {
          providerSelect.value = moodleOpt.value;
          providerSelect.dispatchEvent(new Event('change', { bubbles: true }));
        }
      }

      const extBtn = document.querySelector<HTMLElement>(
        '#PageContentPlaceholder_loginControl_externalLoginButton, [id*="externalLoginButton"]'
      );
      if (extBtn) {
        if (!win.__noodleExtLoginClickedAt) {
          win.__noodleExtLoginClickedAt = now;
          extBtn.click();
          return { status: 'clicked_external_login', detail: href };
        }
        // Fallback for Brave hidden tabs where Panopto.Login.checkStorageAccess() stalls onclick navigation
        if (now - win.__noodleExtLoginClickedAt > 2500 && href.includes('/Auth/Login.aspx')) {
          win.__noodleExtLoginClickedAt = now;
          const selectedInstance =
            (providerSelect?.value && providerSelect.value !== 'panoptointernal'
              ? providerSelect.value
              : '') || `Moodle${new Date().getFullYear()}`;
          const sep = window.location.search.indexOf('?') === -1 ? '?' : '&';
          window.location.search += `${sep}instance=${encodeURIComponent(selectedInstance)}&AllowBounce=true`;
          return { status: 'redirected_external_login_fallback', detail: href };
        }
        return { status: 'waiting_after_external_login_click', detail: href };
      }

      // If landed on Home.aspx in guest/unauthenticated mode with a Sign-In button, click it
      const signInBtn = document.querySelector<HTMLElement>('#loginButton, a[href*="Login.aspx"]');
      if (signInBtn && href.includes('/Home.aspx')) {
        if (!win.__noodleSignInClickedAt || now - win.__noodleSignInClickedAt > 4000) {
          win.__noodleSignInClickedAt = now;
          signInBtn.click();
          return { status: 'clicked_home_sign_in', detail: href };
        }
      }

      return { status: 'on_panopto_page', detail: href };
    }

    // 2. On Moodle login page (if Panopto SSO bounces via Moodle): click SAML login button
    if ((host === 'moodle.tau.ac.il' || host.endsWith('.moodle.tau.ac.il')) && href.includes('/login/')) {
      const samlBtn = document.querySelector<HTMLElement>(
        'a[href*="/auth/saml2/login.php"], .login-btn, a.btn-primary'
      );
      if (samlBtn && (!win.__noodleMoodleSamlClickedAt || now - win.__noodleMoodleSamlClickedAt > 4000)) {
        win.__noodleMoodleSamlClickedAt = now;
        samlBtn.click();
        return { status: 'clicked_moodle_saml_btn', detail: href };
      }
      return { status: 'on_moodle_login', detail: href };
    }

    // 3. On TAU NIDP portal (exact hostname nidp.tau.ac.il): check for invalid credentials errors FIRST before submitting
    if (host === 'nidp.tau.ac.il') {
      const errNodes = Array.from(
        document.querySelectorAll<HTMLElement>('.error, .alert-danger, [role="alert"]')
      );
      const visibleBannerText = errNodes
        .filter((el) => {
          const style = typeof window.getComputedStyle === 'function' ? window.getComputedStyle(el) : null;
          return !style || (style.display !== 'none' && style.visibility !== 'hidden');
        })
        .map((el) => (el.textContent || '').trim())
        .filter(Boolean)
        .join(' ');
      const bodyText = document.body?.innerText || document.body?.textContent || '';
      const combinedText = `${visibleBannerText}\n${bodyText}`;
      if (
        visibleBannerText.length > 0 ||
        /WRONG_USERNAME_OR_PASSWORD/i.test(combinedText) ||
        /Invalid username or password/i.test(combinedText) ||
        combinedText.includes('שגוי') ||
        combinedText.includes('לא תקינים')
      ) {
        return { status: 'invalid_credentials', detail: visibleBannerText || href };
      }

      const userEl = document.querySelector<HTMLInputElement>('#Ecom_User_ID, input[name="Ecom_User_ID"]');
      const pidEl = document.querySelector<HTMLInputElement>('#Ecom_User_Pid, input[name="Ecom_User_Pid"]');
      const passEl = document.querySelector<HTMLInputElement>('#Ecom_Password, input[name="Ecom_Password"]');

      if (userEl && pidEl && passEl) {
        if (!username || !idNumber || !password) {
          return { status: 'nidp_form_visible_no_creds', detail: href };
        }
        // Submit credentials AT MOST ONCE per hidden tab to avoid NIDP lockout
        if (win.__noodleNidpSubmittedOnce) {
          return { status: 'waiting_after_nidp_submit', detail: href };
        }
        win.__noodleNidpSubmittedOnce = true;

        const setField = (el: HTMLInputElement, val: string) => {
          el.focus();
          const descriptor = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value');
          if (descriptor && descriptor.set) {
            descriptor.set.call(el, val);
          } else {
            el.value = val;
          }
          el.dispatchEvent(new Event('input', { bubbles: true }));
          el.dispatchEvent(new Event('change', { bubbles: true }));
        };

        setField(userEl, username);
        setField(pidEl, idNumber);
        setField(passEl, password);

        const form = passEl.closest('form') || document.querySelector('form');
        const submitBtn =
          document.querySelector<HTMLElement>(
            '#loginButton2, button[type="submit"], input[type="submit"], input[type="image"], [onclick*="submit" i], [onclick*="login" i]'
          ) || (form ? form.querySelector<HTMLElement>('button, input[type="button"]') : null);

        if (submitBtn) {
          submitBtn.click();
        } else {
          const enterOpts = {
            key: 'Enter',
            code: 'Enter',
            keyCode: 13,
            which: 13,
            bubbles: true,
            cancelable: true,
          };
          passEl.dispatchEvent(new KeyboardEvent('keydown', enterOpts));
          passEl.dispatchEvent(new KeyboardEvent('keypress', enterOpts));
          passEl.dispatchEvent(new KeyboardEvent('keyup', enterOpts));
          if (form) {
            if (typeof (form as any).requestSubmit === 'function') {
              (form as any).requestSubmit();
            } else {
              form.submit();
            }
          }
        }

        return { status: 'submitted_nidp_credentials', detail: href };
      }
    }

    // 4. SAML auto-post relay form fallback if background tab throttling delayed onload submit
    const samlInput = document.querySelector('input[name="SAMLResponse"], input[name="SAMLRequest"], input[name="wresult"]');
    if (samlInput) {
      const form = samlInput.closest('form');
      if (form && (!win.__noodleSamlFormSubmittedAt || now - win.__noodleSamlFormSubmittedAt > 3000)) {
        win.__noodleSamlFormSubmittedAt = now;
        form.submit();
        return { status: 'submitted_saml_relay_form', detail: href };
      }
    }

    return { status: 'idle', detail: href };
  } catch (err: any) {
    return { status: 'error', detail: err?.message || String(err) };
  }
}

const PANOPTO_HOST = 'tau.cloud.panopto.eu';

function appliesToPanoptoHost(cookie: browser.Cookies.Cookie): boolean {
  const cleanDomain = (cookie.domain || '').replace(/^\./, '').toLowerCase();
  if (!cleanDomain) return false;
  if (cleanDomain === PANOPTO_HOST) return true;
  if (cookie.hostOnly === true) return false;
  return PANOPTO_HOST.endsWith(`.${cleanDomain}`);
}

function shouldPreferPanoptoCookie(
  candidate: browser.Cookies.Cookie,
  existing: browser.Cookies.Cookie
): boolean {
  const candPartitioned = Boolean((candidate as CookieWithPartitionKey).partitionKey);
  const existPartitioned = Boolean((existing as CookieWithPartitionKey).partitionKey);
  if (candPartitioned !== existPartitioned) {
    return !candPartitioned;
  }
  const candClean = (candidate.domain || '').replace(/^\./, '').toLowerCase();
  const existClean = (existing.domain || '').replace(/^\./, '').toLowerCase();
  if (candClean !== existClean) {
    if (candClean === PANOPTO_HOST) return true;
    if (existClean === PANOPTO_HOST) return false;
  }
  const candExp = candidate.expirationDate ?? Infinity;
  const existExp = existing.expirationDate ?? Infinity;
  return candExp > existExp;
}

export async function getPanoptoCookies(): Promise<browser.Cookies.Cookie[]> {
  const collected: browser.Cookies.Cookie[] = [];
  try {
    const standard = await browser.cookies.getAll({ domain: 'panopto.eu' });
    collected.push(...standard);
  } catch {
    // Ignore
  }
  try {
    // Also query CHIPS / partitioned cookies in Brave & Chromium 119+
    const partitioned = await browser.cookies.getAll({
      domain: 'panopto.eu',
      partitionKey: {},
    } as any);
    collected.push(...partitioned);
  } catch {
    // Ignore on browsers that do not support partitionKey filter
  }

  const deduped = new Map<string, browser.Cookies.Cookie>();
  for (const c of collected) {
    if (!appliesToPanoptoHost(c)) continue;
    const cleanDomain = (c.domain || '').replace(/^\./, '').toLowerCase();
    const key = `${cleanDomain}|${c.name}`;
    const prev = deduped.get(key);
    if (!prev || shouldPreferPanoptoCookie(c, prev)) {
      deduped.set(key, c);
    }
  }
  return Array.from(deduped.values());
}

const PANOPTO_COOKIE_DNR_RULE_ID = 2026;

function getExtensionOriginHost(): string | null {
  try {
    const baseUrl = browser.runtime?.getURL?.('');
    if (!baseUrl) return null;
    const parsed = new URL(baseUrl);
    const host = parsed.hostname;
    if (host && /^[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$/i.test(host)) {
      return host;
    }
  } catch {
    // Ignore invalid runtime URL
  }
  return null;
}

export async function syncPanoptoCookieToDnr(): Promise<void> {
  try {
    const epoch = sessionEpoch;
    const dnr =
      (typeof chrome !== 'undefined' && (chrome as any).declarativeNetRequest) ||
      (browser as any).declarativeNetRequest;
    if (!dnr || typeof dnr.updateDynamicRules !== 'function') return;

    const nowSec = Date.now() / 1000;
    const rawCookies = (await getPanoptoCookies()).filter(
      (c) => Boolean(c.value) && (!c.expirationDate || c.expirationDate > nowSec)
    );
    if (epoch !== sessionEpoch) return;

    // Deduplicate by cookie name across host/domain levels so Cookie header has unique names
    const byName = new Map<string, browser.Cookies.Cookie>();
    for (const c of rawCookies) {
      const prev = byName.get(c.name);
      if (!prev || shouldPreferPanoptoCookie(c, prev)) {
        byName.set(c.name, c);
      }
    }
    const cookies = Array.from(byName.values());

    const aspxCookie = cookies.find((c) => c.name.toUpperCase().includes('ASPXAUTH'));
    if (!aspxCookie) {
      await dnr.updateDynamicRules({ removeRuleIds: [PANOPTO_COOKIE_DNR_RULE_ID] }).catch(() => {});
      return;
    }

    const cookieHeaderValue = cookies
      .map((c) => `${c.name}=${c.value}`)
      .join('; ');

    const extensionOriginHost = getExtensionOriginHost();
    const buildRule = (includeInitiatorDomains: boolean) => ({
      id: PANOPTO_COOKIE_DNR_RULE_ID,
      priority: 10,
      action: {
        type: 'modifyHeaders',
        requestHeaders: [
          {
            header: 'Cookie',
            operation: 'set',
            value: cookieHeaderValue,
          },
        ],
      },
      condition: {
        urlFilter: '||tau.cloud.panopto.eu',
        resourceTypes: ['xmlhttprequest'],
        ...(includeInitiatorDomains && extensionOriginHost
          ? { initiatorDomains: [extensionOriginHost] }
          : {}),
      },
    });

    if (epoch !== sessionEpoch) return;
    try {
      await dnr.updateDynamicRules({
        removeRuleIds: [PANOPTO_COOKIE_DNR_RULE_ID],
        addRules: [buildRule(Boolean(extensionOriginHost))],
      });
    } catch (ruleErr) {
      // Some Firefox versions reject moz-extension UUIDs in initiatorDomains
      if (extensionOriginHost && isFirefoxExtensionRuntime()) {
        await dnr.updateDynamicRules({
          removeRuleIds: [PANOPTO_COOKIE_DNR_RULE_ID],
          addRules: [buildRule(false)],
        });
      } else {
        throw ruleErr;
      }
    }
    console.log('[Panopto][DNR] Attached Panopto cookies via declarativeNetRequest dynamic rule.');
  } catch (err) {
    console.warn('[Panopto][DNR] Could not configure dynamic cookie rule:', err);
  }
}

async function hasPanoptoAuthCookie(): Promise<boolean> {
  try {
    const cookies = await getPanoptoCookies();
    const nowSec = Date.now() / 1000;
    return cookies.some(
      (c) =>
        c.name.toUpperCase().includes('ASPXAUTH') &&
        Boolean(c.value) &&
        (!c.expirationDate || c.expirationDate > nowSec + 30)
    );
  } catch {
    return false;
  }
}

async function clearPanoptoAuthCookies(): Promise<void> {
  try {
    const dnr =
      (typeof chrome !== 'undefined' && (chrome as any).declarativeNetRequest) ||
      (browser as any).declarativeNetRequest;
    if (dnr && typeof dnr.updateDynamicRules === 'function') {
      await dnr.updateDynamicRules({ removeRuleIds: [PANOPTO_COOKIE_DNR_RULE_ID] }).catch(() => {});
    }
    const cookies: browser.Cookies.Cookie[] = [
      ...(await browser.cookies.getAll({ domain: 'panopto.eu' }).catch(() => [])),
    ];
    try {
      const partitioned = await browser.cookies.getAll({
        domain: 'panopto.eu',
        partitionKey: {},
      } as any);
      cookies.push(...partitioned);
    } catch {
      // Ignore on browsers that do not support partitionKey filter
    }
    for (const cookie of cookies) {
      if (cookie.name.toUpperCase().includes('ASPXAUTH')) {
        const cleanDomain = cookie.domain.startsWith('.') ? cookie.domain.substring(1) : cookie.domain;
        const url = `http${cookie.secure ? 's' : ''}://${cleanDomain}${cookie.path}`;
        const removeDetails: any = { url, name: cookie.name };
        if (cookie.storeId) removeDetails.storeId = cookie.storeId;
        if ((cookie as any).partitionKey) removeDetails.partitionKey = (cookie as any).partitionKey;
        await browser.cookies.remove(removeDetails).catch(() => {});
      }
    }
  } catch (e) {
    console.warn('[Panopto][HiddenTab] Failed to clear stale .ASPXAUTH cookie:', e);
  }
}

async function isPanoptoServerSessionAuthenticated(): Promise<boolean> {
  await syncPanoptoCookieToDnr();
  try {
    // 1. Fast check against Panopto's REST user profile endpoint (returns 401 when unauthenticated, 200 OK when logged in)
    const meRes = await fetch('https://tau.cloud.panopto.eu/Panopto/Api/v1/users/me', {
      method: 'GET',
      credentials: 'include',
      headers: {
        Accept: 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
      },
    });
    if (meRes.ok) {
      const meData = await meRes.json().catch(() => null);
      const userId = String(meData?.UserId || meData?.userId || '');
      if (userId && userId !== '00000000-0000-0000-0000-000000000000') {
        return true;
      }
    }
  } catch {
    // Fallback to Data.svc check below
  }

  try {
    const currentYear = String(new Date().getFullYear());
    const res = await fetch('https://tau.cloud.panopto.eu/Panopto/Services/Data.svc/GetSessions', {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        Accept: 'application/json, text/javascript, */*; q=0.01',
        'X-Requested-With': 'XMLHttpRequest',
      },
      body: JSON.stringify({
        queryParameters: {
          query: currentYear,
          sortColumn: 1,
          sortAscending: false,
          maxResults: 5,
          page: 0,
          startDate: null,
          endDate: null,
          folderID: null,
          bookmarked: false,
          getFolderData: true,
          isSharedWithMe: false,
          includePlaylists: false,
        },
      }),
    });
    if (!res.ok) return false;
    const data = await res.json();
    const d = data?.d || data;
    const isPublicDemoFolder = (name: string) => /open2019|get started with panopto/i.test(name);
    const results: any[] = Array.isArray(d?.Results) ? d.Results : [];
    const subfolders: any[] = Array.isArray(d?.Subfolders) ? d.Subfolders : [];
    const hasPrivateResult = results.some(
      (r) => !isPublicDemoFolder(String(r?.FolderName || r?.SessionName || ''))
    );
    const hasPrivateSubfolder = subfolders.some(
      (sf) => !isPublicDemoFolder(String(sf?.Name || sf?.FolderName || ''))
    );
    return hasPrivateResult || hasPrivateSubfolder;
  } catch {
    return false;
  }
}

let activePanoptoHiddenTabPromise: Promise<boolean> | null = null;

export async function ensurePanoptoAuthViaHiddenTab(
  creds?: { username: string; idNumber: string; password: string },
  forceRefresh = false
): Promise<boolean> {
  if (activePanoptoHiddenTabPromise) {
    return await activePanoptoHiddenTabPromise;
  }

  activePanoptoHiddenTabPromise = (async () => {
    const epoch = sessionEpoch;
    let tabId: number | undefined;
    try {
      // Verify whether the current .ASPXAUTH cookie is genuinely active on Panopto's Data.svc API
      if (await isPanoptoServerSessionAuthenticated()) {
        if (epoch !== sessionEpoch) return false;
        if (!forceRefresh) {
          console.log('[Panopto][HiddenTab] Active Panopto server session verified via Data.svc; skipping hidden-tab login.');
        } else {
          console.log(
            '[Panopto][HiddenTab] Verified existing .ASPXAUTH session is active on Data.svc (course folder is simply empty); skipping hidden-tab login.'
          );
        }
        return true;
      }
      if (epoch !== sessionEpoch) return false;

      const gate = canAttemptAutoReauth(await getSessionKeepAliveState());
      if (!gate.allowed) {
        console.warn(`[Panopto][HiddenTab] Auto-reauth blocked (${gate.reason}); skipping hidden-tab login.`);
        return false;
      }

      const resolvedCreds = creds || (await getMoodleCredentials()) || undefined;
      if (epoch !== sessionEpoch) return false;

      // In Firefox/Zen, verify if host permissions for panopto.eu are actually granted
      if (typeof browser !== 'undefined' && browser.permissions?.contains) {
        try {
          const hasHostPerm = await browser.permissions.contains({
            origins: ['https://*.panopto.eu/*'],
          });
          if (!hasHostPerm) {
            console.warn(
              '[Panopto][HiddenTab] Host permission for "https://*.panopto.eu/*" is NOT granted in this browser! In Firefox/Zen, grant this in about:addons -> Noodle -> Permissions tab or via Extension Settings.'
            );
            return false;
          }
        } catch {
          // Ignore
        }
      }
      if (epoch !== sessionEpoch) return false;

      // Only clear cookies if an explicit force refresh was requested
      if (forceRefresh && (await hasPanoptoAuthCookie())) {
        await clearPanoptoAuthCookies();
      }
      if (epoch !== sessionEpoch) return false;

      console.log('[Panopto][HiddenTab] Opening hidden background tab for Panopto SSO login...');
      const tab = await browser.tabs.create({
        url: 'https://tau.cloud.panopto.eu/Panopto/Pages/Auth/Login.aspx',
        active: false,
      });
      tabId = tab.id;
      if (tabId === undefined) {
        console.warn('[Panopto][HiddenTab] Created tab has no ID.');
        return false;
      }
      if (epoch !== sessionEpoch) {
        return false;
      }

      const scriptingApi: any =
        (typeof chrome !== 'undefined' && (chrome as any).scripting) || (browser as any).scripting;

      const normalizeStepResults = (rawRes: any): PanoptoStepResult[] => {
        if (!Array.isArray(rawRes)) return [];
        return rawRes
          .map((r: any): PanoptoStepResult | null => {
            const val = r?.result;
            if (!val) return null;
            if (typeof val === 'object' && typeof val.status === 'string') {
              return { status: val.status, detail: typeof val.detail === 'string' ? val.detail : undefined };
            }
            return { status: String(val) };
          })
          .filter((x): x is PanoptoStepResult => x !== null);
      };

      const executeStepInTab = async (
        targetTabId: number,
        currentUrl: string
      ): Promise<PanoptoStepResult[]> => {
        if (!scriptingApi || typeof scriptingApi.executeScript !== 'function') {
          return [];
        }

        let hostname = '';
        try {
          hostname = new URL(currentUrl).hostname.toLowerCase();
        } catch {
          hostname = '';
        }

        // Secret-free MAIN-world probe solely to inspect window.Panopto.user
        const isPanoptoHost =
          hostname === 'panopto.eu' ||
          hostname.endsWith('.panopto.eu') ||
          hostname === 'panopto.tau.ac.il' ||
          hostname.endsWith('.panopto.tau.ac.il');
        if (isPanoptoHost) {
          try {
            const probeRes = await scriptingApi.executeScript({
              target: { tabId: targetTabId, allFrames: false },
              world: 'MAIN',
              func: probePanoptoMainWorldUser,
            });
            const normalizedProbe = normalizeStepResults(probeRes);
            if (
              normalizedProbe.some(
                (s) =>
                  s.status === 'panopto_already_authenticated' ||
                  s.status === 'panopto_already_authenticated_redirecting'
              )
            ) {
              return normalizedProbe;
            }
          } catch {
            // Ignore if world: 'MAIN' is unsupported on this browser
          }
        }

        const isExactNidpHost = hostname === 'nidp.tau.ac.il';
        const argList = isExactNidpHost
          ? [
              resolvedCreds?.username || '',
              resolvedCreds?.idNumber || '',
              resolvedCreds?.password || '',
            ]
          : ['', '', ''];

        try {
          const res = await scriptingApi.executeScript({
            target: { tabId: targetTabId, allFrames: false },
            world: 'ISOLATED',
            func: injectedPanoptoLoginStep,
            args: argList,
          });
          return normalizeStepResults(res);
        } catch {
          try {
            // Omit world (defaults to ISOLATED) for browsers that reject explicit world param
            const res = await scriptingApi.executeScript({
              target: { tabId: targetTabId, allFrames: false },
              func: injectedPanoptoLoginStep,
              args: argList,
            });
            return normalizeStepResults(res);
          } catch (e2) {
            console.warn('[Panopto][HiddenTab] executeScript failed in tab:', e2);
            return [];
          }
        }
      };

      const startTime = Date.now();
      const timeoutMs = 25000;
      let lastLoggedStatus = '';
      let unauthedHomeTicks = 0;

      while (Date.now() - startTime < timeoutMs) {
        if (epoch !== sessionEpoch) return false;
        await new Promise((r) => setTimeout(r, 650));
        if (epoch !== sessionEpoch) return false;

        let currentTab: any;
        try {
          currentTab = await browser.tabs.get(tabId);
        } catch {
          console.warn('[Panopto][HiddenTab] Hidden tab was closed before authentication finished.');
          if (epoch !== sessionEpoch) return false;
          return await isPanoptoServerSessionAuthenticated();
        }
        if (epoch !== sessionEpoch) return false;

        const currentUrl = String(currentTab?.url || '');
        const hasAuthCookie = await hasPanoptoAuthCookie();

        // Check if we landed back on Panopto Pages authenticated with a live .ASPXAUTH session
        if (
          currentUrl.includes('panopto.eu/Panopto/Pages/') &&
          !currentUrl.includes('/Auth/Login.aspx')
        ) {
          if (await isPanoptoServerSessionAuthenticated()) {
            if (epoch !== sessionEpoch) return false;
            console.log(
              `[Panopto][HiddenTab] Authenticated Panopto session at ${currentUrl} (serverReady=true)! Closing hidden tab.`
            );
            return true;
          }
          if (currentTab?.status === 'complete') {
            unauthedHomeTicks++;
            if (unauthedHomeTicks >= 3) {
              unauthedHomeTicks = 0;
              await browser.tabs
                .update(tabId, { url: 'https://tau.cloud.panopto.eu/Panopto/Pages/Auth/Login.aspx' })
                .catch(() => {});
              continue;
            }
          }
        }

        // Only inject once the tab has navigated to an http/https URL
        if (currentUrl.startsWith('http')) {
          try {
            const stepStates = await executeStepInTab(tabId, currentUrl);
            if (epoch !== sessionEpoch) return false;
            const summary = stepStates
              .map((s) => (s.detail ? `${s.status} (${s.detail})` : s.status))
              .join(' | ');
            if (summary && summary !== lastLoggedStatus) {
              lastLoggedStatus = summary;
              console.log(`[Panopto][HiddenTab] Step: ${summary}`);
            }

            if (stepStates.some((s) => s.status === 'invalid_credentials')) {
              if (epoch !== sessionEpoch) return false;
              console.warn('[Panopto][HiddenTab] NIDP returned invalid credentials; tripping circuit breaker and closing hidden tab.');
              const prevState = await getSessionKeepAliveState();
              const wasInvalidated = prevState.credentialsInvalidatedAt !== null;
              await setSessionKeepAliveState(recordAutoReauthFailure(prevState, 'invalid_credentials'));
              if (!wasInvalidated) {
                await notifyCredentialsInvalidated();
              }
              return false;
            }

            if (stepStates.some((s) => s.status === 'panopto_already_authenticated')) {
              if (epoch !== sessionEpoch) return false;
              const serverOk = await isPanoptoServerSessionAuthenticated();
              if (epoch !== sessionEpoch) return false;
              console.log(
                `[Panopto][HiddenTab] Tab confirmed authenticated Panopto session (serverOk=${serverOk}, hasAuthCookie=${hasAuthCookie}). Closing hidden tab.`
              );
              return true;
            }
          } catch {
            // Tab may be mid-navigation between origins; retry on next tick
          }
        }
      }

      if (epoch !== sessionEpoch) return false;
      const finalCookieCheck = (await hasPanoptoAuthCookie()) || (await isPanoptoServerSessionAuthenticated());
      if (epoch !== sessionEpoch) return false;
      console.warn(
        `[Panopto][HiddenTab] Timed out after ${timeoutMs}ms waiting for Panopto redirect (authenticated=${finalCookieCheck}).`
      );
      return finalCookieCheck;
    } catch (err) {
      console.warn('[Panopto][HiddenTab] Error during hidden-tab Panopto login:', err);
      return false;
    } finally {
      if (tabId !== undefined) {
        await browser.tabs.remove(tabId).catch(() => {});
      }
      activePanoptoHiddenTabPromise = null;
    }
  })();

  return await activePanoptoHiddenTabPromise;
}


