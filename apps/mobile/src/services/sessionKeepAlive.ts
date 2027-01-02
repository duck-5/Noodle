import {
  canAttemptAutoReauth,
  classifySsoLoginErrorCategory,
  ensureMoodleWebSessionWithCreds,
  ensurePanoptoAuthenticated,
  isSessionRecentlyVerified,
  recordAutoReauthFailure,
  recordAutoReauthSuccess,
  touchMoodleWebSession,
  type SessionKeepAliveState,
} from '@tautracker/moodle-client';
import {
  clearCredentials,
  getAuthSessionEpoch,
  getStoredCredentials,
  getStoredSesskey,
  savePrivateToken,
  saveSesskey,
  saveToken,
  tryExtractTokenBundleFromUrl,
} from './auth';
import {
  ensurePanoptoSsoNative,
  fetchMoodleMobileTokenViaLaunchNative,
  flushCookiesNative,
} from './nativeBridge';
import { getLocalSettingsSnapshot } from './settingsSyncService';
import {
  SESSION_KEEP_ALIVE_PREF,
  clearMobileSessionKeepAliveState,
  getMobileSessionKeepAliveState,
  resetMobileCircuitBreaker,
  saveMobileSessionKeepAliveState,
  subscribeCredentialsInvalidated,
  tripMobileInvalidCredentialsBreaker,
} from './sessionKeepAliveStore';

export {
  SESSION_KEEP_ALIVE_PREF,
  clearMobileSessionKeepAliveState,
  getMobileSessionKeepAliveState,
  resetMobileCircuitBreaker,
  saveMobileSessionKeepAliveState,
  subscribeCredentialsInvalidated,
  tripMobileInvalidCredentialsBreaker,
};

export const SESSION_RECENT_TTL_MS = 3 * 60 * 1000;

export interface KeepMobileSessionsAliveOptions {
  force?: boolean;
  target?: 'all' | 'moodle' | 'panopto';
  sampleCourseId?: number;
}

export interface KeepMobileSessionsAliveResult {
  moodleAlive: boolean;
  panoptoAlive: boolean;
  credentialsInvalidated: boolean;
  skippedReason?: string;
}

let activeKeepAlivePromise: Promise<KeepMobileSessionsAliveResult> | null = null;
let activeKeepAliveOptions: KeepMobileSessionsAliveOptions | null = null;
let activeKeepAliveEpoch = 0;

function readAuthSessionEpoch(): number {
  return typeof getAuthSessionEpoch === 'function' ? getAuthSessionEpoch() : 0;
}

async function runKeepMobileSessionsAlive(
  options?: KeepMobileSessionsAliveOptions
): Promise<KeepMobileSessionsAliveResult> {
  const epochAtStart = readAuthSessionEpoch();
  const isStaleSession = () => readAuthSessionEpoch() !== epochAtStart;

  const settings = getLocalSettingsSnapshot();
  if (!settings.keepSessionsAlive && !options?.force) {
    return {
      moodleAlive: false,
      panoptoAlive: false,
      credentialsInvalidated: false,
      skippedReason: 'disabled',
    };
  }

  const state = getMobileSessionKeepAliveState();
  const reauthCheck = canAttemptAutoReauth(state);
  const credsInvalidated = reauthCheck.reason === 'credentials_invalidated';
  const allowCredsReauth =
    !credsInvalidated && (reauthCheck.allowed || Boolean(options?.force));

  const target = options?.target ?? 'all';
  const runMoodle = target === 'all' || target === 'moodle';
  const runPanopto =
    settings.panoptoEnabled && (target === 'all' || target === 'panopto');

  let moodleAlive = false;
  let panoptoAlive = false;
  let credentialsInvalidated = credsInvalidated;
  let skippedReason: string | undefined = credsInvalidated
    ? 'credentials_invalidated'
    : !reauthCheck.allowed && !options?.force
      ? reauthCheck.reason
      : undefined;

  let moodleTransientFailed = false;
  let runPanoptoStarted = false;
  const applyKeepAliveMutation = (
    mutate: (s: SessionKeepAliveState) => SessionKeepAliveState
  ) => {
    if (isStaleSession()) return;
    const fresh = getMobileSessionKeepAliveState();
    const concurrentBreakerTripped = Boolean(
      fresh.credentialsInvalidatedAt !== null && fresh.credentialsInvalidatedAt > 0
    );
    let next = mutate(fresh);
    if (concurrentBreakerTripped) {
      next = {
        ...next,
        credentialsInvalidatedAt: fresh.credentialsInvalidatedAt,
        lastErrorCategory: 'invalid_credentials',
      };
      credentialsInvalidated = true;
      skippedReason = 'credentials_invalidated';
    }
    saveMobileSessionKeepAliveState(next);
  };
  const recordSuccess = (which: 'moodle' | 'panopto') => {
    const now = Date.now();
    applyKeepAliveMutation((s) => {
      const updated = recordAutoReauthSuccess(s, which, now);
      if (which === 'panopto' && moodleTransientFailed) {
        return {
          ...s,
          panoptoLastVerifiedAt: updated.panoptoLastVerifiedAt,
        };
      }
      return updated;
    });
  };
  const recordFailure = (category: ReturnType<typeof classifySsoLoginErrorCategory>) => {
    const now = Date.now();
    if (!runPanoptoStarted && category !== 'invalid_credentials') {
      moodleTransientFailed = true;
    }
    applyKeepAliveMutation((s) => recordAutoReauthFailure(s, category, now));
  };

  if (runMoodle) {
    if (
      !options?.force &&
      isSessionRecentlyVerified(state.moodleLastVerifiedAt, SESSION_RECENT_TTL_MS)
    ) {
      moodleAlive = true;
    } else {
      const sesskey =
        typeof getStoredSesskey === 'function'
          ? await getStoredSesskey().catch(() => null)
          : null;
      if (isStaleSession()) {
        return { moodleAlive: false, panoptoAlive: false, credentialsInvalidated: false, skippedReason: 'session_changed' };
      }

      const touchRes = await touchMoodleWebSession({ sesskey }).catch(() => ({
        alive: false,
        reason: 'network_error' as const,
        sesskey: null as string | null,
      }));
      if (isStaleSession()) {
        return { moodleAlive: false, panoptoAlive: false, credentialsInvalidated: false, skippedReason: 'session_changed' };
      }

      if (touchRes.alive) {
        moodleAlive = true;
        if (
          touchRes.sesskey &&
          touchRes.sesskey !== sesskey &&
          typeof saveSesskey === 'function'
        ) {
          await saveSesskey(touchRes.sesskey).catch(() => {});
        }
        if (isStaleSession()) {
          return { moodleAlive: false, panoptoAlive: false, credentialsInvalidated: false, skippedReason: 'session_changed' };
        }
        recordSuccess('moodle');
      } else if (touchRes.reason === 'network_error') {
        recordFailure('network_timeout');
      } else {
        const creds =
          allowCredsReauth && typeof getStoredCredentials === 'function'
            ? await getStoredCredentials().catch(() => null)
            : null;
        if (isStaleSession()) {
          return { moodleAlive: false, panoptoAlive: false, credentialsInvalidated: false, skippedReason: 'session_changed' };
        }
        const hasCreds = Boolean(
          creds && creds.username && creds.idNumber && creds.password
        );

        const nativeRes = await fetchMoodleMobileTokenViaLaunchNative(
          hasCreds ? creds! : undefined
        );
        if (isStaleSession()) {
          return { moodleAlive: false, panoptoAlive: false, credentialsInvalidated: false, skippedReason: 'session_changed' };
        }

        if (nativeRes.errorCode === 'INVALID_CREDENTIALS') {
          tripMobileInvalidCredentialsBreaker();
          if (typeof clearCredentials === 'function') {
            await clearCredentials().catch(() => {});
          }
          return {
            moodleAlive: false,
            panoptoAlive: false,
            credentialsInvalidated: true,
            skippedReason: 'credentials_invalidated',
          };
        }

        if (nativeRes.token) {
          if (typeof saveToken === 'function') {
            await saveToken(nativeRes.token).catch(() => {});
          }
          const urlBundle =
            nativeRes.redirectUrl &&
            typeof tryExtractTokenBundleFromUrl === 'function'
              ? tryExtractTokenBundleFromUrl(nativeRes.redirectUrl)
              : null;
          const pt = nativeRes.privateToken || urlBundle?.privateToken;
          if (pt && typeof savePrivateToken === 'function') {
            await savePrivateToken(pt).catch(() => {});
          }
          await flushCookiesNative().catch(() => false);
          if (isStaleSession()) {
            return { moodleAlive: false, panoptoAlive: false, credentialsInvalidated: false, skippedReason: 'session_changed' };
          }
          moodleAlive = true;
          recordSuccess('moodle');
        } else if (nativeRes.unsupported) {
          if (hasCreds && creds) {
            let jsInvalidCreds = false;
            let extractedSesskey: string | null = null;
            const ok = await ensureMoodleWebSessionWithCreds(
              'https://moodle.tau.ac.il',
              creds,
              null,
              {
                useNativeCookies: true,
                onInvalidCredentials: () => {
                  jsInvalidCreds = true;
                },
                onSesskeyExtracted: (sk) => {
                  extractedSesskey = sk;
                },
              }
            ).catch(() => false);
            if (isStaleSession()) {
              return { moodleAlive: false, panoptoAlive: false, credentialsInvalidated: false, skippedReason: 'session_changed' };
            }

            if (jsInvalidCreds) {
              tripMobileInvalidCredentialsBreaker();
              if (typeof clearCredentials === 'function') {
                await clearCredentials().catch(() => {});
              }
              return {
                moodleAlive: false,
                panoptoAlive: false,
                credentialsInvalidated: true,
                skippedReason: 'credentials_invalidated',
              };
            }
            if (ok) {
              if (extractedSesskey && typeof saveSesskey === 'function') {
                await saveSesskey(extractedSesskey).catch(() => {});
              }
              await flushCookiesNative().catch(() => false);
              moodleAlive = true;
              recordSuccess('moodle');
            } else {
              recordFailure('generic');
            }
          } else if (!allowCredsReauth) {
            skippedReason = skippedReason || reauthCheck.reason;
          }
        } else if (hasCreds) {
          recordFailure(classifySsoLoginErrorCategory(nativeRes.errorCode));
        } else if (!allowCredsReauth) {
          skippedReason = skippedReason || reauthCheck.reason;
        }
      }
    }
  }

  runPanoptoStarted = true;
  if (runPanopto && !credentialsInvalidated) {
    if (
      !options?.force &&
      isSessionRecentlyVerified(state.panoptoLastVerifiedAt, SESSION_RECENT_TTL_MS)
    ) {
      panoptoAlive = true;
    } else {
      const latestCheck = canAttemptAutoReauth(getMobileSessionKeepAliveState());
      const panoptoCredsAllowed =
        latestCheck.reason !== 'credentials_invalidated' &&
        (latestCheck.allowed || Boolean(options?.force));
      const creds =
        panoptoCredsAllowed && typeof getStoredCredentials === 'function'
          ? await getStoredCredentials().catch(() => null)
          : null;
      if (isStaleSession()) {
        return { moodleAlive: false, panoptoAlive: false, credentialsInvalidated: false, skippedReason: 'session_changed' };
      }
      const hasCreds = Boolean(
        creds && creds.username && creds.idNumber && creds.password
      );

      const nativeRes = await ensurePanoptoSsoNative({
        ...(hasCreds && creds
          ? {
              username: creds.username,
              idNumber: creds.idNumber,
              password: creds.password,
            }
          : {}),
        forceRefresh: Boolean(options?.force),
        sampleCourseId: options?.sampleCourseId,
      });
      if (isStaleSession()) {
        return { moodleAlive: false, panoptoAlive: false, credentialsInvalidated: false, skippedReason: 'session_changed' };
      }

      if (nativeRes.errorCode === 'INVALID_CREDENTIALS') {
        tripMobileInvalidCredentialsBreaker();
        if (typeof clearCredentials === 'function') {
          await clearCredentials().catch(() => {});
        }
        return {
          moodleAlive,
          panoptoAlive: false,
          credentialsInvalidated: true,
          skippedReason: 'credentials_invalidated',
        };
      }

      if (nativeRes.authenticated) {
        await flushCookiesNative().catch(() => false);
        if (isStaleSession()) {
          return { moodleAlive: false, panoptoAlive: false, credentialsInvalidated: false, skippedReason: 'session_changed' };
        }
        panoptoAlive = true;
        recordSuccess('panopto');
      } else if (nativeRes.unsupported) {
        let jsInvalidCreds = false;
        let extractedSesskey: string | null = null;
        const ok = await ensurePanoptoAuthenticated(
          undefined,
          undefined,
          null,
          hasCreds && creds ? creds : undefined,
          {
            useNativeCookies: true,
            sampleCourseId: options?.sampleCourseId,
            onInvalidCredentials: () => {
              jsInvalidCreds = true;
            },
            onSesskeyExtracted: (sk) => {
              extractedSesskey = sk;
            },
          }
        ).catch(() => false);
        if (isStaleSession()) {
          return { moodleAlive: false, panoptoAlive: false, credentialsInvalidated: false, skippedReason: 'session_changed' };
        }

        if (jsInvalidCreds) {
          tripMobileInvalidCredentialsBreaker();
          if (typeof clearCredentials === 'function') {
            await clearCredentials().catch(() => {});
          }
          return {
            moodleAlive,
            panoptoAlive: false,
            credentialsInvalidated: true,
            skippedReason: 'credentials_invalidated',
          };
        }

        if (ok) {
          if (extractedSesskey && typeof saveSesskey === 'function') {
            await saveSesskey(extractedSesskey).catch(() => {});
          }
          await flushCookiesNative().catch(() => false);
          if (isStaleSession()) {
            return { moodleAlive: false, panoptoAlive: false, credentialsInvalidated: false, skippedReason: 'session_changed' };
          }
          panoptoAlive = true;
          recordSuccess('panopto');
        } else if (hasCreds) {
          recordFailure('generic');
        } else if (!panoptoCredsAllowed) {
          skippedReason = skippedReason || latestCheck.reason;
        }
      } else if (hasCreds) {
        recordFailure(classifySsoLoginErrorCategory(nativeRes.errorCode));
      } else if (!panoptoCredsAllowed) {
        skippedReason = skippedReason || latestCheck.reason;
      }
    }
  }

  if (isStaleSession()) {
    return { moodleAlive: false, panoptoAlive: false, credentialsInvalidated: false, skippedReason: 'session_changed' };
  }

  const latestState = getMobileSessionKeepAliveState();
  if (
    latestState.credentialsInvalidatedAt !== null &&
    latestState.credentialsInvalidatedAt > 0
  ) {
    credentialsInvalidated = true;
    skippedReason = 'credentials_invalidated';
  }
  await flushCookiesNative().catch(() => false);

  return {
    moodleAlive,
    panoptoAlive,
    credentialsInvalidated,
    ...(skippedReason ? { skippedReason } : {}),
  };
}

/**
 * Probes and refreshes Moodle web (`MoodleSession`) and Panopto (`.ASPXAUTH`)
 * sessions using cookie-first checks and single-flight deduplication.
 */
export function keepMobileSessionsAlive(
  options?: KeepMobileSessionsAliveOptions
): Promise<KeepMobileSessionsAliveResult> {
  const currentEpoch = readAuthSessionEpoch();
  if (activeKeepAlivePromise && activeKeepAliveEpoch === currentEpoch) {
    const reqTarget = options?.target ?? 'all';
    const actTarget = activeKeepAliveOptions?.target ?? 'all';
    const targetCovered = actTarget === 'all' || actTarget === reqTarget;
    const forceCovered = !options?.force || Boolean(activeKeepAliveOptions?.force);
    if (targetCovered && forceCovered) {
      return activeKeepAlivePromise;
    }
    return activeKeepAlivePromise
      .catch(() => {})
      .then(() => {
        if (readAuthSessionEpoch() !== currentEpoch) {
          return {
            moodleAlive: false,
            panoptoAlive: false,
            credentialsInvalidated: false,
            skippedReason: 'session_changed',
          };
        }
        return keepMobileSessionsAlive(options);
      });
  }
  const promise = runKeepMobileSessionsAlive(options).finally(() => {
    if (activeKeepAlivePromise === promise) {
      activeKeepAlivePromise = null;
      activeKeepAliveOptions = null;
    }
  });
  activeKeepAlivePromise = promise;
  activeKeepAliveOptions = options ?? {};
  activeKeepAliveEpoch = currentEpoch;
  return promise;
}
