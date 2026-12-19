import {
  canAttemptAutoReauth,
  classifySsoLoginErrorCategory,
  ensureMoodleWebSessionWithCreds,
  ensurePanoptoAuthenticated,
  isSessionRecentlyVerified,
  recordAutoReauthFailure,
  recordAutoReauthSuccess,
  touchMoodleWebSession,
} from '@tautracker/moodle-client';
import {
  clearCredentials,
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

async function runKeepMobileSessionsAlive(
  options?: KeepMobileSessionsAliveOptions
): Promise<KeepMobileSessionsAliveResult> {
  const settings = getLocalSettingsSnapshot();
  if (!settings.keepSessionsAlive && !options?.force) {
    return {
      moodleAlive: false,
      panoptoAlive: false,
      credentialsInvalidated: false,
      skippedReason: 'disabled',
    };
  }

  let state = getMobileSessionKeepAliveState();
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
      const touchRes = await touchMoodleWebSession({ sesskey }).catch(() => ({
        alive: false,
        reason: 'network_error' as const,
        sesskey: null as string | null,
      }));

      if (touchRes.alive) {
        moodleAlive = true;
        if (
          touchRes.sesskey &&
          touchRes.sesskey !== sesskey &&
          typeof saveSesskey === 'function'
        ) {
          await saveSesskey(touchRes.sesskey).catch(() => {});
        }
        state = recordAutoReauthSuccess(state, 'moodle');
      } else if (touchRes.reason === 'network_error') {
        state = recordAutoReauthFailure(state, 'network_timeout');
      } else {
        const creds =
          allowCredsReauth && typeof getStoredCredentials === 'function'
            ? await getStoredCredentials().catch(() => null)
            : null;
        const hasCreds = Boolean(
          creds && creds.username && creds.idNumber && creds.password
        );

        const nativeRes = await fetchMoodleMobileTokenViaLaunchNative(
          hasCreds ? creds! : undefined
        );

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
          moodleAlive = true;
          state = recordAutoReauthSuccess(state, 'moodle');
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
              state = recordAutoReauthSuccess(state, 'moodle');
            } else {
              state = recordAutoReauthFailure(state, 'generic');
            }
          } else if (!allowCredsReauth) {
            skippedReason = skippedReason || reauthCheck.reason;
          }
        } else if (hasCreds) {
          state = recordAutoReauthFailure(
            state,
            classifySsoLoginErrorCategory(nativeRes.errorCode)
          );
        } else if (!allowCredsReauth) {
          skippedReason = skippedReason || reauthCheck.reason;
        }
      }
    }
  }

  if (runPanopto && !credentialsInvalidated) {
    if (
      !options?.force &&
      isSessionRecentlyVerified(state.panoptoLastVerifiedAt, SESSION_RECENT_TTL_MS)
    ) {
      panoptoAlive = true;
    } else {
      const creds =
        allowCredsReauth && typeof getStoredCredentials === 'function'
          ? await getStoredCredentials().catch(() => null)
          : null;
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
        panoptoAlive = true;
        state = recordAutoReauthSuccess(state, 'panopto');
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
          panoptoAlive = true;
          state = recordAutoReauthSuccess(state, 'panopto');
        } else if (hasCreds) {
          state = recordAutoReauthFailure(state, 'generic');
        } else if (!allowCredsReauth) {
          skippedReason = skippedReason || reauthCheck.reason;
        }
      } else if (hasCreds) {
        state = recordAutoReauthFailure(
          state,
          classifySsoLoginErrorCategory(nativeRes.errorCode)
        );
      } else if (!allowCredsReauth) {
        skippedReason = skippedReason || reauthCheck.reason;
      }
    }
  }

  saveMobileSessionKeepAliveState(state);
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
  if (activeKeepAlivePromise) {
    const reqTarget = options?.target ?? 'all';
    const actTarget = activeKeepAliveOptions?.target ?? 'all';
    const targetCovered = actTarget === 'all' || actTarget === reqTarget;
    const forceCovered = !options?.force || Boolean(activeKeepAliveOptions?.force);
    if (targetCovered && forceCovered) {
      return activeKeepAlivePromise;
    }
    return activeKeepAlivePromise
      .catch(() => {})
      .then(() => keepMobileSessionsAlive(options));
  }
  const promise = runKeepMobileSessionsAlive(options).finally(() => {
    if (activeKeepAlivePromise === promise) {
      activeKeepAlivePromise = null;
      activeKeepAliveOptions = null;
    }
  });
  activeKeepAlivePromise = promise;
  activeKeepAliveOptions = options ?? {};
  return promise;
}
