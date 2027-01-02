import React from 'react';
import * as RN from 'react-native';
import { act, fireEvent, render } from '@testing-library/react-native';
import { Colors } from '@/constants/theme';
import { translate } from '@/services/i18n';
import { DEFAULT_MOBILE_SETTINGS } from '@/services/settingsSyncService';

declare const __dirname: string;
// eslint-disable-next-line @typescript-eslint/no-require-imports
const nodeFs = require('fs') as { readFileSync: (filePath: string, encoding: string) => string };
// eslint-disable-next-line @typescript-eslint/no-require-imports
const nodePath = require('path') as { resolve: (...segments: string[]) => string };

describe('Always Stay Logged In & In-App Authenticated WebView Viewer', () => {
  beforeEach(() => {
    jest.unmock('@/services/auth');
    jest.unmock('@/services/database');
    jest.unmock('@/services/nativeBridge');
    jest.unmock('@/services/settingsSyncService');
    jest.unmock('@/services/sessionKeepAlive');
    jest.unmock('@/services/sessionKeepAliveStore');
    jest.unmock('@/services/moodleLink');
    jest.unmock('@tautracker/moodle-client');
    jest.unmock('expo-secure-store');
    jest.unmock('@/hooks/use-app-state');
    jest.unmock('@/hooks/use-preferences');
    jest.unmock('@/hooks/use-responsive-layout');
    jest.unmock('expo-router');
    jest.unmock('expo-document-picker');
    jest.unmock('react-native-safe-area-context');
    jest.unmock('react-native-webview');
  });

  afterEach(() => {
    jest.restoreAllMocks();
    jest.useRealTimers();
  });

  describe('moodleLink.ts routing & resolveAutoLoginUrl', () => {
    it('routes Moodle & Panopto in-app when enabled, and sends Zoom, mailto, external, forceExternal, web, or disabled to Linking.openURL', async () => {
      await jest.isolateModulesAsync(async () => {
        const originalOs = RN.Platform.OS;
        Object.defineProperty(RN.Platform, 'OS', { value: 'android', configurable: true });
        try {
          const prefs = new Map<string, string>();
          jest.doMock('@/services/database', () => ({
            getPreference: jest.fn((k: string) => (prefs.has(k) ? prefs.get(k)! : null)),
          }));
          jest.doMock('@/services/auth', () => ({
            getStoredToken: jest.fn(async () => null),
            getStoredSesskey: jest.fn(async () => null),
            getStoredPrivateToken: jest.fn(async () => null),
          }));

          const openSpy = jest.spyOn(RN.Linking, 'openURL').mockResolvedValue(true as any);
          // eslint-disable-next-line @typescript-eslint/no-require-imports
          const moodleLink = require('@/services/moodleLink');

          const inAppHandler = jest.fn(async () => {});
          moodleLink.registerInAppBrowserHandler(inAppHandler);

          // 1. Moodle & Panopto route to in-app WebView handler
          expect(
            await moodleLink.openMoodleUrl('/mod/assign/view.php?id=10', undefined, {
              title: 'HW 1',
              courseId: 101,
            })
          ).toBe(true);
          expect(inAppHandler).toHaveBeenLastCalledWith({
            url: 'https://moodle.tau.ac.il/mod/assign/view.php?id=10',
            title: 'HW 1',
            targetKind: 'moodle',
            courseId: 101,
          });

          expect(
            await moodleLink.openMoodleUrl(
              'https://tau.cloud.panopto.eu/Panopto/Pages/Viewer.aspx?id=abc-123'
            )
          ).toBe(true);
          expect(inAppHandler).toHaveBeenLastCalledWith({
            url: 'https://tau.cloud.panopto.eu/Panopto/Pages/Viewer.aspx?id=abc-123',
            title: undefined,
            targetKind: 'panopto',
            courseId: undefined,
          });
          expect(openSpy).not.toHaveBeenCalled();

          // 2. Zoom, mailto, and external URLs always use Linking.openURL
          inAppHandler.mockClear();
          await moodleLink.openMoodleUrl('zoomus://zoom.us/join?confno=123');
          await moodleLink.openMoodleUrl('https://tau-ac-il.zoom.us/j/999');
          await moodleLink.openMoodleUrl('mailto:noodle.d3v@gmail.com');
          await moodleLink.openMoodleUrl('https://github.com/duck-5/Noodle');
          await moodleLink.openMoodleUrl('https://noodle.mantin.dev/');
          expect(inAppHandler).not.toHaveBeenCalled();
          expect(openSpy).toHaveBeenCalledTimes(5);

          // 3. forceExternal: true bypasses in-app handler
          openSpy.mockClear();
          await moodleLink.openMoodleUrl('/my/', undefined, { forceExternal: true });
          expect(inAppHandler).not.toHaveBeenCalled();
          expect(openSpy).toHaveBeenCalledWith('https://moodle.tau.ac.il/my/');

          // 4. keepSessionsAlive = false bypasses in-app handler
          openSpy.mockClear();
          prefs.set('keep_sessions_alive', 'false');
          await moodleLink.openMoodleUrl('/my/');
          expect(inAppHandler).not.toHaveBeenCalled();
          expect(openSpy).toHaveBeenCalledWith('https://moodle.tau.ac.il/my/');

          // 5. Platform.OS === 'web' bypasses in-app handler
          prefs.set('keep_sessions_alive', 'true');
          openSpy.mockClear();
          Object.defineProperty(RN.Platform, 'OS', { value: 'web', configurable: true });
          await moodleLink.openMoodleUrl('/my/');
          expect(inAppHandler).not.toHaveBeenCalled();
          expect(openSpy).toHaveBeenCalledWith('https://moodle.tau.ac.il/my/');

          moodleLink.unregisterInAppBrowserHandler(inAppHandler);
        } finally {
          Object.defineProperty(RN.Platform, 'OS', { value: originalOs, configurable: true });
        }
      });
    });

    it('passes privateToken to getAutoLoginKey and never reuses a consumed single-use key across calls', async () => {
      await jest.isolateModulesAsync(async () => {
        const originalOs = RN.Platform.OS;
        Object.defineProperty(RN.Platform, 'OS', { value: 'android', configurable: true });
        try {
          const getAutoLoginKeyMock = jest
            .fn()
            .mockResolvedValueOnce({
              key: 'single_use_key_1',
              autologinurl: 'https://moodle.tau.ac.il/admin/tool/mobile/autologin.php',
            })
            .mockResolvedValueOnce({
              key: 'single_use_key_2',
              autologinurl: 'https://moodle.tau.ac.il/admin/tool/mobile/autologin.php',
            });
          const getSiteInfoMock = jest.fn(async () => ({ userid: 4242 }));

          jest.doMock('@tautracker/moodle-client', () => {
            const actual = jest.requireActual('@tautracker/moodle-client');
            return {
              ...actual,
              MoodleClient: jest.fn().mockImplementation(() => ({
                getSiteInfo: getSiteInfoMock,
                getAutoLoginKey: getAutoLoginKeyMock,
              })),
            };
          });
          jest.doMock('@/services/auth', () => ({
            getStoredToken: jest.fn(async () => '0123456789abcdef0123456789abcdef'),
            getStoredSesskey: jest.fn(async () => 'sess_1'),
            getStoredPrivateToken: jest.fn(async () => 'priv_token_abc'),
          }));
          jest.doMock('@/services/database', () => ({
            getPreference: jest.fn(() => null),
          }));

          // eslint-disable-next-line @typescript-eslint/no-require-imports
          const { resolveAutoLoginUrl } = require('@/services/moodleLink');

          const first = await resolveAutoLoginUrl('https://moodle.tau.ac.il/course/view.php?id=1');
          const second = await resolveAutoLoginUrl('https://moodle.tau.ac.il/course/view.php?id=2');

          expect(getAutoLoginKeyMock).toHaveBeenCalledTimes(2);
          expect(getAutoLoginKeyMock).toHaveBeenNthCalledWith(1, 'priv_token_abc');
          expect(getAutoLoginKeyMock).toHaveBeenNthCalledWith(2, 'priv_token_abc');
          expect(first).toContain('key=single_use_key_1');
          expect(second).toContain('key=single_use_key_2');

          // Web platform skips getAutoLoginKey cleanly
          Object.defineProperty(RN.Platform, 'OS', { value: 'web', configurable: true });
          const webUrl = await resolveAutoLoginUrl('https://moodle.tau.ac.il/my/');
          expect(webUrl).toBe('https://moodle.tau.ac.il/my/');
          expect(getAutoLoginKeyMock).toHaveBeenCalledTimes(2);
        } finally {
          Object.defineProperty(RN.Platform, 'OS', { value: originalOs, configurable: true });
        }
      });
    });

    it('returns targetUrl immediately without network calls when privateToken is missing', async () => {
      await jest.isolateModulesAsync(async () => {
        const originalOs = RN.Platform.OS;
        Object.defineProperty(RN.Platform, 'OS', { value: 'android', configurable: true });
        try {
          const getAutoLoginKeyMock = jest.fn();
          const getSiteInfoMock = jest.fn();
          jest.doMock('@tautracker/moodle-client', () => {
            const actual = jest.requireActual('@tautracker/moodle-client');
            return {
              ...actual,
              MoodleClient: jest.fn().mockImplementation(() => ({
                getSiteInfo: getSiteInfoMock,
                getAutoLoginKey: getAutoLoginKeyMock,
              })),
            };
          });
          jest.doMock('@/services/auth', () => ({
            getStoredToken: jest.fn(async () => '0123456789abcdef0123456789abcdef'),
            getStoredSesskey: jest.fn(async () => 'sess_1'),
            getStoredPrivateToken: jest.fn(async () => null),
          }));
          jest.doMock('@/services/database', () => ({
            getPreference: jest.fn(() => null),
          }));

          // eslint-disable-next-line @typescript-eslint/no-require-imports
          const { resolveAutoLoginUrl } = require('@/services/moodleLink');
          const url = await resolveAutoLoginUrl('https://moodle.tau.ac.il/course/view.php?id=99');
          expect(url).toBe('https://moodle.tau.ac.il/course/view.php?id=99');
          expect(getSiteInfoMock).not.toHaveBeenCalled();
          expect(getAutoLoginKeyMock).not.toHaveBeenCalled();
        } finally {
          Object.defineProperty(RN.Platform, 'OS', { value: originalOs, configurable: true });
        }
      });
    });
  });

  describe('privatetoken extraction & Kotlin native contract', () => {
    it('extracts and persists privateToken from native launch & moodlemobile:// URLs and clears on logout', async () => {
      await jest.isolateModulesAsync(async () => {
        const prefs = new Map<string, string>();
        const secureMap = new Map<string, string>();
        const validToken = '0123456789abcdef0123456789abcdef';
        const privateTok = 'priv_secret_987654321';
        const encoded = btoa(`sig:::${validToken}:::${privateTok}`);

        jest.doMock('@/services/database', () => ({
          getPreference: jest.fn((k: string) => (prefs.has(k) ? prefs.get(k)! : null)),
          setPreference: jest.fn((k: string, v: string) => prefs.set(k, v)),
          removePreference: jest.fn((k: string) => prefs.delete(k)),
          clearUserTablesOnLogout: jest.fn(),
        }));
        jest.doMock('expo-secure-store', () => ({
          getItemAsync: jest.fn(async (k: string) => secureMap.get(k) ?? null),
          setItemAsync: jest.fn(async (k: string, v: string) => {
            secureMap.set(k, v);
          }),
          deleteItemAsync: jest.fn(async (k: string) => {
            secureMap.delete(k);
          }),
        }));
        const mockNativeLaunch = jest.fn(async () => ({
          token: validToken,
          privateToken: privateTok,
          redirectUrl: `moodlemobile://token=${encoded}`,
        }));
        jest.doMock('@/services/nativeBridge', () => ({
          clearAllCookiesNative: jest.fn(async () => true),
          fetchMoodleMobileTokenViaLaunchNative: mockNativeLaunch,
        }));

        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const auth = require('@/services/auth');
        expect(auth.tryExtractTokenBundleFromUrl(`moodlemobile://token=${encoded}`)).toEqual({
          token: validToken,
          privateToken: privateTok,
        });
        expect(auth.tryExtractTokenFromUrl(`moodlemobile://token=${encoded}`)).toBe(validToken);

        const tok = await auth.loginTauSso('alice', '123456782', 'secret');
        expect(tok).toBe(validToken);
        expect(await auth.getStoredPrivateToken()).toBe(privateTok);

        await auth.logoutAndTeardownSession();
        expect(await auth.getStoredPrivateToken()).toBeNull();
        expect(await auth.getStoredToken()).toBeNull();
      });
    });

    it('verifies NoodleNativeModule.kt extracts and returns privateToken with bounds check', () => {
      const moduleKtPath = nodePath.resolve(
        __dirname,
        '../../native/android/com/noodle/tau/NoodleNativeModule.kt'
      );
      const moduleKt = nodeFs.readFileSync(moduleKtPath, 'utf8');
      expect(moduleKt).toContain('private data class ExtractedMoodleToken');
      expect(moduleKt).toContain('if (parts.size > 2)');
      expect(moduleKt).toContain('putString("privateToken", outcome.privateToken)');
    });
  });

  describe('backgroundSync.ts INVALID_CREDENTIALS circuit breaker guard', () => {
    it('aborts immediately on native INVALID_CREDENTIALS without JS fallback and trips circuit breaker', async () => {
      await jest.isolateModulesAsync(async () => {
        const prefs = new Map<string, string>();
        const clearCredentialsMock = jest.fn(async () => {});
        const ensurePanoptoSsoNativeMock = jest.fn(
          async (): Promise<{ authenticated: boolean; errorCode?: string }> => ({
            authenticated: false,
            errorCode: 'INVALID_CREDENTIALS',
          })
        );
        const ensurePanoptoAuthJsMock = jest.fn(async () => false);
        let capturedPanoptoAuthCb: ((forceRefresh?: boolean) => Promise<boolean>) | null = null;

        jest.doMock('@/services/database', () => ({
          getPreference: jest.fn((k: string) => (prefs.has(k) ? prefs.get(k)! : null)),
          setPreference: jest.fn((k: string, v: string) => prefs.set(k, v)),
          removePreference: jest.fn((k: string) => prefs.delete(k)),
          getTrackedCourses: jest.fn(() => [{ moodle_id: 101, is_active: 1 }]),
          getCourseStaffMap: jest.fn(() => ({})),
          getAssignments: jest.fn(() => []),
          saveSyncResultToDatabase: jest.fn(),
        }));
        jest.doMock('@/services/nativeBridge', () => ({
          isNoodleNativeAvailable: () => true,
          ensurePanoptoSsoNative: ensurePanoptoSsoNativeMock,
          flushCookiesNative: jest.fn(async () => true),
        }));
        jest.doMock('@/services/auth', () => ({
          getStoredToken: jest.fn(async () => '0123456789abcdef0123456789abcdef'),
          getStoredSesskey: jest.fn(async () => 'sess_1'),
          getStoredCredentials: jest.fn(async () => ({
            username: 'alice',
            idNumber: '123456782',
            password: 'wrong-password',
          })),
          clearCredentials: clearCredentialsMock,
          saveSesskey: jest.fn(async () => {}),
          saveToken: jest.fn(async () => {}),
          renewTokenSilently: jest.fn(async () => null),
        }));
        jest.doMock('@/services/settingsSyncService', () => ({
          getLocalSettingsSnapshot: () => ({
            ...DEFAULT_MOBILE_SETTINGS,
            panoptoEnabled: true,
            trackedCourseIds: [101],
          }),
          performSettingsSync: jest.fn(async () => true),
        }));
        jest.doMock('@tautracker/moodle-client', () => {
          const actual = jest.requireActual('@tautracker/moodle-client');
          return {
            ...actual,
            ensurePanoptoAuthenticated: ensurePanoptoAuthJsMock,
            runSync: jest.fn(
              async (
                _token: string,
                _ids: number[],
                _onProg: any,
                _a: any,
                _b: any,
                _c: any,
                _d: any,
                _onPartial: any,
                opts: any
              ) => {
                capturedPanoptoAuthCb = opts.onEnsurePanoptoAuth;
                const authOk = await opts.onEnsurePanoptoAuth(false);
                expect(authOk).toBe(false);
                return {
                  courses: [],
                  assignments: [],
                  files: [],
                  meetings: [],
                  recordings: [],
                  errors: [],
                  syncedAt: '2026-12-16T00:00:00Z',
                };
              }
            ),
          };
        });

        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const keepAliveStore = require('@/services/sessionKeepAliveStore');
        const invalidatedListener = jest.fn();
        const unsub = keepAliveStore.subscribeCredentialsInvalidated(invalidatedListener);

        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const { triggerForegroundSync } = require('@/services/backgroundSync');
        await triggerForegroundSync();

        expect(ensurePanoptoSsoNativeMock).toHaveBeenCalledTimes(1);
        expect(ensurePanoptoAuthJsMock).not.toHaveBeenCalled();
        expect(clearCredentialsMock).toHaveBeenCalledTimes(1);
        expect(invalidatedListener).toHaveBeenCalledTimes(1);
        const state = keepAliveStore.getMobileSessionKeepAliveState();
        expect(state.credentialsInvalidatedAt).toBeTruthy();
        expect(state.lastErrorCategory).toBe('invalid_credentials');

        // Subsequent call while breaker is tripped does NOT pass creds to native
        ensurePanoptoSsoNativeMock.mockClear();
        ensurePanoptoSsoNativeMock.mockResolvedValueOnce({ authenticated: false });
        await capturedPanoptoAuthCb!(false);
        expect(ensurePanoptoSsoNativeMock).toHaveBeenCalledWith(
          expect.objectContaining({ username: undefined, password: undefined })
        );
        unsub();
      });
    });
  });

  describe('sessionKeepAlive.ts service', () => {
    it('performs cookie-first check, respects 3-min TTL throttle & force, and deduplicates concurrent calls', async () => {
      await jest.isolateModulesAsync(async () => {
        const prefs = new Map<string, string>();
        let resolveTouch: ((val: any) => void) | null = null;
        const touchMoodleMock = jest.fn(
          () =>
            new Promise((resolve) => {
              resolveTouch = resolve;
            })
        );
        const ensurePanoptoNativeMock = jest.fn(async () => ({ authenticated: true }));
        const flushCookiesMock = jest.fn(async () => true);
        const saveSesskeyMock = jest.fn(async () => {});

        jest.doMock('@/services/database', () => ({
          getPreference: jest.fn((k: string) => (prefs.has(k) ? prefs.get(k)! : null)),
          setPreference: jest.fn((k: string, v: string) => prefs.set(k, v)),
          removePreference: jest.fn((k: string) => prefs.delete(k)),
        }));
        jest.doMock('@/services/auth', () => ({
          getStoredCredentials: jest.fn(async () => ({
            username: 'alice',
            idNumber: '123456782',
            password: 'secret',
          })),
          getStoredSesskey: jest.fn(async () => 'old_sess'),
          saveSesskey: saveSesskeyMock,
          saveToken: jest.fn(async () => {}),
          savePrivateToken: jest.fn(async () => {}),
          clearCredentials: jest.fn(async () => {}),
          tryExtractTokenBundleFromUrl: jest.fn(() => null),
        }));
        jest.doMock('@/services/nativeBridge', () => ({
          fetchMoodleMobileTokenViaLaunchNative: jest.fn(),
          ensurePanoptoSsoNative: ensurePanoptoNativeMock,
          flushCookiesNative: flushCookiesMock,
        }));
        jest.doMock('@/services/settingsSyncService', () => ({
          getLocalSettingsSnapshot: () => ({
            ...DEFAULT_MOBILE_SETTINGS,
            keepSessionsAlive: true,
            panoptoEnabled: true,
          }),
        }));
        jest.doMock('@tautracker/moodle-client', () => {
          const actual = jest.requireActual('@tautracker/moodle-client');
          return {
            ...actual,
            touchMoodleWebSession: touchMoodleMock,
          };
        });

        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const { keepMobileSessionsAlive } = require('@/services/sessionKeepAlive');

        // 1. Concurrent calls share single in-flight promise
        const p1 = keepMobileSessionsAlive();
        const p2 = keepMobileSessionsAlive();
        expect(p1).toBe(p2);
        await Promise.resolve();
        await Promise.resolve();
        expect(touchMoodleMock).toHaveBeenCalledTimes(1);

        resolveTouch!({ alive: true, sesskey: 'fresh_sess', reason: 'dashboard_alive' });
        const [r1, r2] = await Promise.all([p1, p2]);
        expect(r1).toEqual({
          moodleAlive: true,
          panoptoAlive: true,
          credentialsInvalidated: false,
        });
        expect(r2).toEqual(r1);
        expect(saveSesskeyMock).toHaveBeenCalledWith('fresh_sess');
        expect(flushCookiesMock).toHaveBeenCalled();

        // 2. Subsequent call within 3-minute TTL skips network probes
        touchMoodleMock.mockClear();
        ensurePanoptoNativeMock.mockClear();
        const throttledRes = await keepMobileSessionsAlive();
        expect(throttledRes.moodleAlive).toBe(true);
        expect(throttledRes.panoptoAlive).toBe(true);
        expect(touchMoodleMock).not.toHaveBeenCalled();
        expect(ensurePanoptoNativeMock).not.toHaveBeenCalled();

        // 3. force: true bypasses 3-minute TTL
        touchMoodleMock.mockResolvedValueOnce({
          alive: true,
          sesskey: 'fresh_sess',
          reason: 'touched',
        });
        const forcedRes = await keepMobileSessionsAlive({ force: true });
        expect(forcedRes.moodleAlive).toBe(true);
        expect(touchMoodleMock).toHaveBeenCalledTimes(1);
        expect(ensurePanoptoNativeMock).toHaveBeenCalledTimes(1);
      });
    });

    it('quarantines invalid credentials on native/JS failure and notifies subscribers', async () => {
      await jest.isolateModulesAsync(async () => {
        const prefs = new Map<string, string>();
        const clearCredentialsMock = jest.fn(async () => {});
        const nativeLaunchMock = jest.fn(async () => ({
          errorCode: 'INVALID_CREDENTIALS',
        }));

        jest.doMock('@/services/database', () => ({
          getPreference: jest.fn((k: string) => (prefs.has(k) ? prefs.get(k)! : null)),
          setPreference: jest.fn((k: string, v: string) => prefs.set(k, v)),
          removePreference: jest.fn((k: string) => prefs.delete(k)),
        }));
        jest.doMock('@/services/auth', () => ({
          getStoredCredentials: jest.fn(async () => ({
            username: 'alice',
            idNumber: '123456782',
            password: 'bad-password',
          })),
          getStoredSesskey: jest.fn(async () => 'sess'),
          saveSesskey: jest.fn(async () => {}),
          saveToken: jest.fn(async () => {}),
          savePrivateToken: jest.fn(async () => {}),
          clearCredentials: clearCredentialsMock,
          tryExtractTokenBundleFromUrl: jest.fn(() => null),
        }));
        jest.doMock('@/services/nativeBridge', () => ({
          fetchMoodleMobileTokenViaLaunchNative: nativeLaunchMock,
          ensurePanoptoSsoNative: jest.fn(),
          flushCookiesNative: jest.fn(async () => true),
        }));
        jest.doMock('@/services/settingsSyncService', () => ({
          getLocalSettingsSnapshot: () => ({
            ...DEFAULT_MOBILE_SETTINGS,
            keepSessionsAlive: true,
            panoptoEnabled: true,
          }),
        }));
        jest.doMock('@tautracker/moodle-client', () => {
          const actual = jest.requireActual('@tautracker/moodle-client');
          return {
            ...actual,
            touchMoodleWebSession: jest.fn(async () => ({ alive: false, reason: 'expired' })),
          };
        });

        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const keepAlive = require('@/services/sessionKeepAlive');
        const listener = jest.fn();
        keepAlive.subscribeCredentialsInvalidated(listener);

        const res = await keepAlive.keepMobileSessionsAlive({ target: 'moodle' });
        expect(res).toEqual({
          moodleAlive: false,
          panoptoAlive: false,
          credentialsInvalidated: true,
          skippedReason: 'credentials_invalidated',
        });
        expect(clearCredentialsMock).toHaveBeenCalledTimes(1);
        expect(listener).toHaveBeenCalledTimes(1);

        // Second call even with force: true NEVER passes credentials to native launch
        nativeLaunchMock.mockClear();
        nativeLaunchMock.mockResolvedValueOnce({ errorCode: 'NO_ACTIVE_SESSION' });
        const secondRes = await keepAlive.keepMobileSessionsAlive({
          force: true,
          target: 'moodle',
        });
        expect(secondRes.credentialsInvalidated).toBe(true);
        expect(nativeLaunchMock).toHaveBeenCalledWith(undefined);
      });
    });

    it('merges keep-alive state onto fresh store read so concurrent credentialsInvalidatedAt is never clobbered', async () => {
      await jest.isolateModulesAsync(async () => {
        const prefs = new Map<string, string>();
        jest.doMock('@/services/database', () => ({
          getPreference: jest.fn((k: string) => (prefs.has(k) ? prefs.get(k)! : null)),
          setPreference: jest.fn((k: string, v: string) => prefs.set(k, v)),
          removePreference: jest.fn((k: string) => prefs.delete(k)),
        }));
        jest.doMock('@/services/auth', () => ({
          getAuthSessionEpoch: jest.fn(() => 0),
          getStoredCredentials: jest.fn(async () => ({
            username: 'alice',
            idNumber: '123456782',
            password: 'secret',
          })),
          getStoredSesskey: jest.fn(async () => 'sess'),
          saveSesskey: jest.fn(async () => {}),
          saveToken: jest.fn(async () => {}),
          savePrivateToken: jest.fn(async () => {}),
          clearCredentials: jest.fn(async () => {}),
          tryExtractTokenBundleFromUrl: jest.fn(() => null),
        }));

        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const store = require('@/services/sessionKeepAliveStore');

        jest.doMock('@/services/nativeBridge', () => ({
          fetchMoodleMobileTokenViaLaunchNative: jest.fn(),
          ensurePanoptoSsoNative: jest.fn(async () => {
            // Simulate concurrent invalid-credentials breaker trip mid-flight
            store.tripMobileInvalidCredentialsBreaker(1234567);
            return { authenticated: false };
          }),
          flushCookiesNative: jest.fn(async () => true),
        }));
        jest.doMock('@/services/settingsSyncService', () => ({
          getLocalSettingsSnapshot: () => ({
            ...DEFAULT_MOBILE_SETTINGS,
            keepSessionsAlive: true,
            panoptoEnabled: true,
          }),
        }));
        jest.doMock('@tautracker/moodle-client', () => {
          const actual = jest.requireActual('@tautracker/moodle-client');
          return {
            ...actual,
            touchMoodleWebSession: jest.fn(async () => ({ alive: true, sesskey: 'sess', reason: 'alive' })),
          };
        });

        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const keepAlive = require('@/services/sessionKeepAlive');
        const res = await keepAlive.keepMobileSessionsAlive({ force: true });
        expect(res.credentialsInvalidated).toBe(true);
        const persisted = store.getMobileSessionKeepAliveState();
        expect(persisted.credentialsInvalidatedAt).toBe(1234567);
        expect(persisted.lastErrorCategory).toBe('invalid_credentials');
        expect(persisted.moodleLastVerifiedAt).toBeGreaterThan(0);
      });
    });

    it('renewTokenSilently enforces single-flight, backoff_active, native-only failure recording, and authSessionEpoch cancellation', async () => {
      await jest.isolateModulesAsync(async () => {
        const prefs = new Map<string, string>();
        const secureMap = new Map<string, string>();
        let resolveLaunch: ((v: any) => void) | null = null;
        const nativeLaunchMock = jest.fn(
          () =>
            new Promise((resolve) => {
              resolveLaunch = resolve;
            })
        );
        const performLoginMock = jest.fn();

        jest.doMock('@/services/database', () => ({
          getPreference: jest.fn((k: string) => (prefs.has(k) ? prefs.get(k)! : null)),
          setPreference: jest.fn((k: string, v: string) => prefs.set(k, v)),
          removePreference: jest.fn((k: string) => prefs.delete(k)),
          clearUserTablesOnLogout: jest.fn(),
        }));
        jest.doMock('expo-secure-store', () => ({
          getItemAsync: jest.fn(async (k: string) => secureMap.get(k) ?? null),
          setItemAsync: jest.fn(async (k: string, v: string) => {
            secureMap.set(k, v);
          }),
          deleteItemAsync: jest.fn(async (k: string) => {
            secureMap.delete(k);
          }),
        }));
        jest.doMock('@/services/nativeBridge', () => ({
          clearAllCookiesNative: jest.fn(async () => true),
          fetchMoodleMobileTokenViaLaunchNative: nativeLaunchMock,
        }));
        jest.doMock('@tautracker/moodle-client', () => {
          const actual = jest.requireActual('@tautracker/moodle-client');
          return {
            ...actual,
            performLogin: performLoginMock,
          };
        });

        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const auth = require('@/services/auth');
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const store = require('@/services/sessionKeepAliveStore');

        await auth.saveCredentials('alice', '123456782', 'secret');

        // 1. Concurrent renewTokenSilently calls share one flight; native failure does NOT call JS fallback
        const p1 = auth.renewTokenSilently();
        const p2 = auth.renewTokenSilently();
        expect(p1).toBe(p2);
        for (let i = 0; i < 6; i++) {
          await Promise.resolve();
        }
        expect(nativeLaunchMock).toHaveBeenCalledTimes(1);

        resolveLaunch!({ errorCode: 'TOKEN_LAUNCH_FAILED' });
        expect(await p1).toBeNull();
        expect(performLoginMock).not.toHaveBeenCalled();

        // 2. Transient failure recorded backoff (backoff_active -> next call does NOT submit creds)
        const stateAfterFail = store.getMobileSessionKeepAliveState();
        expect(stateAfterFail.consecutiveTransientFailures).toBe(1);
        expect(stateAfterFail.nextRetryAt).toBeGreaterThan(Date.now());

        nativeLaunchMock.mockClear();
        nativeLaunchMock.mockResolvedValueOnce({ errorCode: 'NO_ACTIVE_SESSION' });
        await auth.renewTokenSilently();
        expect(nativeLaunchMock).toHaveBeenCalledWith(undefined);

        // 3. authSessionEpoch bump during flight discards result without saving token
        store.resetMobileCircuitBreaker();
        nativeLaunchMock.mockImplementationOnce(
          () =>
            new Promise((resolve) => {
              resolveLaunch = resolve;
            })
        );
        const inflight = auth.renewTokenSilently();
        for (let i = 0; i < 6; i++) {
          await Promise.resolve();
        }
        auth.bumpAuthSessionEpoch();
        resolveLaunch!({ token: '0123456789abcdef0123456789abcdef' });
        expect(await inflight).toBeNull();
        expect(await auth.getStoredToken()).toBeNull();
      });
    });

    it('renewTokenSilently JS fallback skips persisting wstoken when authSessionEpoch advances mid-flight', async () => {
      await jest.isolateModulesAsync(async () => {
        const prefs = new Map<string, string>();
        const secureMap = new Map<string, string>();
        let resolveJsLogin: ((tok: string) => void) | null = null;
        const performLoginMock = jest.fn(
          () =>
            new Promise<string>((resolve) => {
              resolveJsLogin = resolve;
            })
        );

        jest.doMock('@/services/database', () => ({
          getPreference: jest.fn((k: string) => (prefs.has(k) ? prefs.get(k)! : null)),
          setPreference: jest.fn((k: string, v: string) => prefs.set(k, v)),
          removePreference: jest.fn((k: string) => prefs.delete(k)),
          clearUserTablesOnLogout: jest.fn(),
        }));
        jest.doMock('expo-secure-store', () => ({
          getItemAsync: jest.fn(async (k: string) => secureMap.get(k) ?? null),
          setItemAsync: jest.fn(async (k: string, v: string) => {
            secureMap.set(k, v);
          }),
          deleteItemAsync: jest.fn(async (k: string) => {
            secureMap.delete(k);
          }),
        }));
        jest.doMock('@/services/nativeBridge', () => ({
          clearAllCookiesNative: jest.fn(async () => true),
          fetchMoodleMobileTokenViaLaunchNative: jest.fn(async () => ({ unsupported: true })),
        }));
        jest.doMock('@tautracker/moodle-client', () => {
          const actual = jest.requireActual('@tautracker/moodle-client');
          return {
            ...actual,
            performLogin: performLoginMock,
          };
        });

        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const auth = require('@/services/auth');
        await auth.saveCredentials('alice', '123456782', 'secret');

        const inflight = auth.renewTokenSilently();
        for (let i = 0; i < 6; i++) {
          await Promise.resolve();
        }
        expect(performLoginMock).toHaveBeenCalledTimes(1);

        auth.bumpAuthSessionEpoch();
        resolveJsLogin!('0123456789abcdef0123456789abcdef');
        expect(await inflight).toBeNull();
        expect(await auth.getStoredToken()).toBeNull();
      });
    });

    it('immediately persists Moodle transient failure so runPanopto sees backoff and cannot double-count or wipe it', async () => {
      await jest.isolateModulesAsync(async () => {
        const prefs = new Map<string, string>();
        const ensurePanoptoNativeMock = jest.fn(async () => ({ authenticated: true }));

        jest.doMock('@/services/database', () => ({
          getPreference: jest.fn((k: string) => (prefs.has(k) ? prefs.get(k)! : null)),
          setPreference: jest.fn((k: string, v: string) => prefs.set(k, v)),
          removePreference: jest.fn((k: string) => prefs.delete(k)),
        }));
        jest.doMock('@/services/auth', () => ({
          getAuthSessionEpoch: jest.fn(() => 0),
          getStoredCredentials: jest.fn(async () => ({
            username: 'alice',
            idNumber: '123456782',
            password: 'secret',
          })),
          getStoredSesskey: jest.fn(async () => 'sess'),
          saveSesskey: jest.fn(async () => {}),
          saveToken: jest.fn(async () => {}),
          savePrivateToken: jest.fn(async () => {}),
          clearCredentials: jest.fn(async () => {}),
          tryExtractTokenBundleFromUrl: jest.fn(() => null),
        }));
        jest.doMock('@/services/nativeBridge', () => ({
          fetchMoodleMobileTokenViaLaunchNative: jest.fn(),
          ensurePanoptoSsoNative: ensurePanoptoNativeMock,
          flushCookiesNative: jest.fn(async () => true),
        }));
        jest.doMock('@/services/settingsSyncService', () => ({
          getLocalSettingsSnapshot: () => ({
            ...DEFAULT_MOBILE_SETTINGS,
            keepSessionsAlive: true,
            panoptoEnabled: true,
          }),
        }));
        jest.doMock('@tautracker/moodle-client', () => {
          const actual = jest.requireActual('@tautracker/moodle-client');
          return {
            ...actual,
            touchMoodleWebSession: jest.fn(async () => ({
              alive: false,
              reason: 'network_error',
            })),
          };
        });

        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const keepAlive = require('@/services/sessionKeepAlive');
        const res = await keepAlive.keepMobileSessionsAlive({ target: 'all' });

        expect(res.moodleAlive).toBe(false);
        expect(res.panoptoAlive).toBe(true);
        // runPanopto saw Moodle's backoff immediately, so it did not pass stored credentials
        expect(ensurePanoptoNativeMock).toHaveBeenCalledWith({
          forceRefresh: false,
          sampleCourseId: undefined,
        });

        // Panopto cookie-only success updated panoptoLastVerifiedAt without wiping Moodle's backoff
        const persisted = keepAlive.getMobileSessionKeepAliveState();
        expect(persisted.consecutiveTransientFailures).toBe(1);
        expect(persisted.nextRetryAt).toBeGreaterThan(Date.now());
        expect(persisted.lastErrorCategory).toBe('network_timeout');
        expect(persisted.panoptoLastVerifiedAt).toBeGreaterThan(0);
      });
    });
  });

  describe('AuthenticatedWebViewModal', () => {
    it('renders toolbar controls, configures WebView media/cookie props, handles external fallback & NIDP invalid credentials', async () => {
      await jest.isolateModulesAsync(async () => {
        jest.doMock('react', () => React);
        jest.doMock('react-native', () => RN);
        const originalOs = RN.Platform.OS;
        Object.defineProperty(RN.Platform, 'OS', { value: 'android', configurable: true });

        try {
          let capturedWebViewProps: any = null;
          const mockGoBack = jest.fn();
          const mockGoForward = jest.fn();
          const mockReload = jest.fn();
          const mockInjectJs = jest.fn();

          jest.doMock('react-native-webview', () => {
            const WebViewMock = React.forwardRef((props: any, ref: any) => {
              capturedWebViewProps = props;
              React.useImperativeHandle(ref, () => ({
                goBack: mockGoBack,
                goForward: mockGoForward,
                reload: mockReload,
                injectJavaScript: mockInjectJs,
              }));
              return null;
            });
            WebViewMock.displayName = 'WebViewMock';
            return { WebView: WebViewMock, default: WebViewMock };
          });
          jest.doMock('react-native-safe-area-context', () => ({
            SafeAreaView: RN.View,
          }));
          jest.doMock('@/hooks/use-preferences', () => ({
            usePreferences: () => ({
              theme: Colors.noodle,
              language: 'en',
              isRtl: false,
              t: (key: string, params?: Record<string, string | number>) =>
                translate(key, params, 'en'),
            }),
          }));
          jest.doMock('@/hooks/use-app-state', () => ({
            useAppState: () => ({
              settings: { ...DEFAULT_MOBILE_SETTINGS, keepSessionsAlive: true },
            }),
          }));

          const prefs = new Map<string, string>();
          jest.doMock('@/services/database', () => ({
            getPreference: jest.fn((k: string) => (prefs.has(k) ? prefs.get(k)! : null)),
            setPreference: jest.fn((k: string, v: string) => prefs.set(k, v)),
            removePreference: jest.fn((k: string) => prefs.delete(k)),
          }));
          const clearCredentialsMock = jest.fn(async () => {});
          jest.doMock('@/services/auth', () => ({
            getStoredToken: jest.fn(async () => null),
            getStoredSesskey: jest.fn(async () => null),
            getStoredPrivateToken: jest.fn(async () => null),
            getStoredCredentials: jest.fn(async () => ({
              username: 'alice',
              idNumber: '123456782',
              password: 'secret',
            })),
            clearCredentials: clearCredentialsMock,
            saveSesskey: jest.fn(async () => {}),
            saveToken: jest.fn(async () => {}),
            savePrivateToken: jest.fn(async () => {}),
            tryExtractTokenBundleFromUrl: jest.fn(() => null),
          }));
          const keepAliveMock = jest.fn(async () => ({
            moodleAlive: true,
            panoptoAlive: true,
            credentialsInvalidated: false,
          }));
          const tripBreakerMock = jest.fn();
          jest.doMock('@/services/sessionKeepAlive', () => ({
            SESSION_RECENT_TTL_MS: 180_000,
            getMobileSessionKeepAliveState: jest.fn(() => ({
              moodleLastVerifiedAt: Date.now(),
              panoptoLastVerifiedAt: Date.now(),
              credentialsInvalidatedAt: null,
              consecutiveTransientFailures: 0,
              nextRetryAt: null,
              lastErrorCategory: null,
            })),
            keepMobileSessionsAlive: keepAliveMock,
            tripMobileInvalidCredentialsBreaker: tripBreakerMock,
          }));
          jest.doMock('@/services/nativeBridge', () => ({
            flushCookiesNative: jest.fn(async () => true),
          }));

          const openSpy = jest.spyOn(RN.Linking, 'openURL').mockResolvedValue(true as any);
          // eslint-disable-next-line @typescript-eslint/no-require-imports
          const moodleLink = require('@/services/moodleLink');
          // eslint-disable-next-line @typescript-eslint/no-require-imports
          const { AuthenticatedWebViewModal } = require('@/components/AuthenticatedWebViewModal');

          const view = render(React.createElement(AuthenticatedWebViewModal, null));
          try {
            expect(view.queryByTestId('inapp-webview-modal')).toBeNull();

            await act(async () => {
              await moodleLink.openMoodleUrl(
                'https://tau.cloud.panopto.eu/Panopto/Pages/Viewer.aspx?id=video-1',
                undefined,
                { title: 'Lecture 1', courseId: 101 }
              );
            });

            expect(view.getByTestId('inapp-webview-modal')).toBeTruthy();
            expect(view.getByText('Lecture 1')).toBeTruthy();
            expect(capturedWebViewProps.allowsFullscreenVideo).toBe(true);
            expect(capturedWebViewProps.allowsInlineMediaPlayback).toBe(true);
            expect(capturedWebViewProps.mediaPlaybackRequiresUserAction).toBe(false);
            expect(capturedWebViewProps.sharedCookiesEnabled).toBe(true);
            expect(capturedWebViewProps.thirdPartyCookiesEnabled).toBe(true);
            expect(capturedWebViewProps.setSupportMultipleWindows).toBe(false);

            // Navigation state enables back/forward buttons
            act(() => {
              capturedWebViewProps.onNavigationStateChange({
                url: 'https://tau.cloud.panopto.eu/Panopto/Pages/Viewer.aspx?id=video-1',
                title: 'Lecture 1 Video',
                loading: false,
                canGoBack: true,
                canGoForward: true,
              });
            });

            fireEvent.press(view.getByTestId('inapp-webview-back-btn'));
            expect(mockGoBack).toHaveBeenCalledTimes(1);
            fireEvent.press(view.getByTestId('inapp-webview-forward-btn'));
            expect(mockGoForward).toHaveBeenCalledTimes(1);
            fireEvent.press(view.getByTestId('inapp-webview-reload-btn'));
            expect(mockReload).toHaveBeenCalledTimes(1);

            // Open in Browser toolbar action
            fireEvent.press(view.getByTestId('inapp-webview-open-external-btn'));
            await act(async () => {
              await Promise.resolve();
            });
            expect(openSpy).toHaveBeenCalledWith(
              'https://tau.cloud.panopto.eu/Panopto/Pages/Viewer.aspx?id=video-1'
            );

            // Intercepts zoomus: scheme externally
            openSpy.mockClear();
            expect(
              capturedWebViewProps.onShouldStartLoadWithRequest({
                url: 'zoomus://zoom.us/join?confno=555',
              })
            ).toBe(false);
            expect(openSpy).toHaveBeenCalledWith('zoomus://zoom.us/join?confno=555');

            // NIDP_INVALID_CREDENTIALS message trips circuit breaker and clears stored creds
            act(() => {
              capturedWebViewProps.onMessage({
                nativeEvent: {
                  data: JSON.stringify({
                    type: 'NIDP_INVALID_CREDENTIALS',
                    message: 'Wrong username or password',
                  }),
                },
              });
            });
            expect(tripBreakerMock).toHaveBeenCalledTimes(1);
            expect(clearCredentialsMock).toHaveBeenCalledTimes(1);

            // Close button dismisses modal
            fireEvent.press(view.getByTestId('inapp-webview-close-btn'));
            expect(view.queryByTestId('inapp-webview-modal')).toBeNull();
          } finally {
            view.unmount();
          }
        } finally {
          Object.defineProperty(RN.Platform, 'OS', { value: originalOs, configurable: true });
        }
      });
    });

    it('falls back cleanly to Linking.openURL when react-native-webview is missing', async () => {
      await jest.isolateModulesAsync(async () => {
        jest.doMock('react', () => React);
        jest.doMock('react-native', () => RN);
        const originalOs = RN.Platform.OS;
        Object.defineProperty(RN.Platform, 'OS', { value: 'android', configurable: true });

        try {
          jest.doMock('react-native-webview', () => ({}));
          jest.doMock('react-native-safe-area-context', () => ({
            SafeAreaView: RN.View,
          }));
          jest.doMock('@/hooks/use-preferences', () => ({
            usePreferences: () => ({
              theme: Colors.noodle,
              language: 'en',
              isRtl: false,
              t: (key: string, params?: Record<string, string | number>) =>
                translate(key, params, 'en'),
            }),
          }));
          jest.doMock('@/hooks/use-app-state', () => ({
            useAppState: () => ({
              settings: { ...DEFAULT_MOBILE_SETTINGS, keepSessionsAlive: true },
            }),
          }));
          jest.doMock('@/services/database', () => ({
            getPreference: jest.fn(() => null),
          }));
          jest.doMock('@/services/auth', () => ({
            getStoredToken: jest.fn(async () => null),
            getStoredSesskey: jest.fn(async () => null),
            getStoredPrivateToken: jest.fn(async () => null),
            getStoredCredentials: jest.fn(async () => null),
            clearCredentials: jest.fn(async () => {}),
          }));

          const openSpy = jest.spyOn(RN.Linking, 'openURL').mockResolvedValue(true as any);
          // eslint-disable-next-line @typescript-eslint/no-require-imports
          const moodleLink = require('@/services/moodleLink');
          // eslint-disable-next-line @typescript-eslint/no-require-imports
          const { AuthenticatedWebViewModal } = require('@/components/AuthenticatedWebViewModal');

          const view = render(React.createElement(AuthenticatedWebViewModal, null));
          try {
            await act(async () => {
              await moodleLink.openMoodleUrl('https://moodle.tau.ac.il/mod/assign/view.php?id=77');
            });
            expect(openSpy).toHaveBeenCalledWith(
              'https://moodle.tau.ac.il/mod/assign/view.php?id=77'
            );
            expect(view.queryByTestId('inapp-webview-modal')).toBeNull();
          } finally {
            view.unmount();
          }
        } finally {
          Object.defineProperty(RN.Platform, 'OS', { value: originalOs, configurable: true });
        }
      });
    });
  });

  describe('AppState keep-alive integration', () => {
    it('throttles AppState resume keep-alive to >= 15 min and sets sessionExpired on credentialsInvalidated event', async () => {
      await jest.isolateModulesAsync(async () => {
        jest.useFakeTimers();
        jest.setSystemTime(new Date('2026-12-16T10:00:00Z'));
        jest.doMock('react', () => React);
        jest.doMock('react-native', () => RN);

        let appStateChangeCb: ((state: any) => void) | null = null;
        const removeSubMock = jest.fn();
        jest.spyOn(RN.AppState, 'addEventListener').mockImplementation((_evt: any, cb: any) => {
          appStateChangeCb = cb;
          return { remove: removeSubMock } as any;
        });

        const keepAliveMock = jest.fn(async () => ({
          moodleAlive: true,
          panoptoAlive: true,
          credentialsInvalidated: false,
        }));
        let invalidationCb: (() => void) | null = null;
        const prefs = new Map<string, string>([
          ['tracked_course_ids', '[101]'],
          ['onboarding_completed', 'true'],
        ]);

        jest.doMock('@/services/database', () => ({
          getPreference: jest.fn((k: string) => (prefs.has(k) ? prefs.get(k)! : null)),
          setPreference: jest.fn((k: string, v: string) => prefs.set(k, v)),
          removePreference: jest.fn((k: string) => prefs.delete(k)),
          getTrackedCourses: jest.fn(() => [{ moodle_id: 101, is_active: 1 }]),
          saveTrackedCourses: jest.fn(),
          loadSyncResultFromDatabase: jest.fn(() => ({
            assignments: [],
            files: [],
            meetings: [],
            recordings: [],
            errors: [],
            syncedAt: '',
          })),
          getCourseStaffMap: jest.fn(() => ({})),
          clearUserTablesOnLogout: jest.fn(),
        }));
        jest.doMock('@/services/auth', () => ({
          getStoredToken: jest.fn(async () => '0123456789abcdef0123456789abcdef'),
          saveToken: jest.fn(async () => {}),
          getStoredSesskey: jest.fn(async () => 'sess_1'),
          saveSesskey: jest.fn(async () => {}),
          getStoredCredentials: jest.fn(async () => null),
          saveCredentials: jest.fn(async () => {}),
          clearCredentials: jest.fn(async () => {}),
          loginTauSso: jest.fn(async () => '0123456789abcdef0123456789abcdef'),
          renewTokenSilently: jest.fn(async () => null),
          logoutAndTeardownSession: jest.fn(async () => {}),
        }));
        jest.doMock('@/services/backgroundSync', () => ({
          isTokenAuthError: () => false,
          migrateLegacyDiscoveredPanoptoFolders: jest.fn(),
          registerBackgroundSyncTask: jest.fn(async () => {}),
          triggerForegroundSync: jest.fn(async () => null),
          unregisterBackgroundSyncTask: jest.fn(async () => {}),
        }));
        jest.doMock('@/services/settingsSyncService', () => {
          const actual = jest.requireActual('@/services/settingsSyncService');
          return {
            ...actual,
            getLocalSettingsSnapshot: () => ({
              ...actual.DEFAULT_MOBILE_SETTINGS,
              keepSessionsAlive: true,
              trackedCourseIds: [101],
            }),
            performSettingsSync: jest.fn(async () => true),
            resetSettingsSyncThrottle: jest.fn(),
          };
        });
        jest.doMock('@/services/sessionKeepAlive', () => ({
          clearMobileSessionKeepAliveState: jest.fn(),
          keepMobileSessionsAlive: keepAliveMock,
          resetMobileCircuitBreaker: jest.fn(),
          subscribeCredentialsInvalidated: jest.fn((cb: () => void) => {
            invalidationCb = cb;
            return jest.fn();
          }),
        }));
        const mockRefreshPreferences = jest.fn();
        jest.doMock('@/hooks/use-preferences', () => ({
          usePreferences: () => ({ refreshPreferences: mockRefreshPreferences }),
        }));

        jest.dontMock('@/hooks/use-app-state');
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const { AppStateProvider, useAppState } = require('@/hooks/use-app-state');
        let latestState: any = null;
        function Probe() {
          latestState = useAppState();
          return null;
        }

        const view = render(
          React.createElement(AppStateProvider, null, React.createElement(Probe, null))
        );
        try {
          await act(async () => {
            for (let i = 0; i < 8; i++) {
              await Promise.resolve();
            }
          });

          // Bootstrap triggered initial silent keep-alive
          expect(keepAliveMock).toHaveBeenCalledTimes(1);
          expect(appStateChangeCb).toBeTruthy();

          // Resume after 5 minutes -> throttled (no call)
          jest.advanceTimersByTime(5 * 60 * 1000);
          act(() => {
            appStateChangeCb!('background');
            appStateChangeCb!('active');
          });
          expect(keepAliveMock).toHaveBeenCalledTimes(1);

          // Resume after >= 15 minutes -> triggers keep-alive
          jest.advanceTimersByTime(11 * 60 * 1000);
          act(() => {
            appStateChangeCb!('background');
            appStateChangeCb!('active');
          });
          expect(keepAliveMock).toHaveBeenCalledTimes(2);

          // Credentials invalidated event sets sessionExpired = true immediately
          expect(latestState.sessionExpired).toBe(false);
          act(() => {
            invalidationCb!();
          });
          expect(latestState.sessionExpired).toBe(true);
        } finally {
          view.unmount();
        }
        expect(removeSubMock).toHaveBeenCalledTimes(1);
      });
    });

    it('clears google_tasks_client_secret on disconnectAccount and bumps authSessionEpoch on login/reconnect', async () => {
      await jest.isolateModulesAsync(async () => {
        jest.doMock('react', () => React);
        jest.doMock('react-native', () => RN);

        const bumpEpochMock = jest.fn();
        const saveTokenMock = jest.fn(async () => {});
        const setGoogleAccessTokenMock = jest.fn(async () => {});
        const setGoogleRefreshTokenMock = jest.fn(async () => {});
        const setGoogleClientSecretMock = jest.fn(async () => {});
        const callOrder: string[] = [];
        bumpEpochMock.mockImplementation(() => {
          callOrder.push('bump');
          return callOrder.filter((x) => x === 'bump').length;
        });
        saveTokenMock.mockImplementation(async () => {
          callOrder.push('saveToken');
        });

        const prefs = new Map<string, string>([
          ['tracked_course_ids', '[101]'],
          ['onboarding_completed', 'true'],
        ]);

        jest.doMock('@/services/database', () => ({
          getPreference: jest.fn((k: string) => (prefs.has(k) ? prefs.get(k)! : null)),
          setPreference: jest.fn((k: string, v: string) => prefs.set(k, v)),
          removePreference: jest.fn((k: string) => prefs.delete(k)),
          getTrackedCourses: jest.fn(() => [{ moodle_id: 101, is_active: 1 }]),
          saveTrackedCourses: jest.fn(),
          loadSyncResultFromDatabase: jest.fn(() => ({
            assignments: [],
            files: [],
            meetings: [],
            recordings: [],
            errors: [],
            syncedAt: '',
          })),
          getCourseStaffMap: jest.fn(() => ({})),
          clearUserTablesOnLogout: jest.fn(),
        }));
        jest.doMock('@/services/auth', () => ({
          bumpAuthSessionEpoch: bumpEpochMock,
          getAuthSessionEpoch: jest.fn(() => 0),
          getStoredToken: jest.fn(async () => null),
          saveToken: saveTokenMock,
          getStoredSesskey: jest.fn(async () => null),
          saveSesskey: jest.fn(async () => {}),
          getStoredCredentials: jest.fn(async () => null),
          saveCredentials: jest.fn(async () => {}),
          clearCredentials: jest.fn(async () => {}),
          loginTauSso: jest.fn(async () => '0123456789abcdef0123456789abcdef'),
          renewTokenSilently: jest.fn(async () => null),
          logoutAndTeardownSession: jest.fn(async () => {}),
        }));
        jest.doMock('@/services/googleTasks', () => ({
          performGoogleTasksSync: jest.fn(async () => ({ success: true, message: '' })),
          setGoogleAccessToken: setGoogleAccessTokenMock,
          setGoogleRefreshToken: setGoogleRefreshTokenMock,
          setGoogleClientSecret: setGoogleClientSecretMock,
        }));
        jest.doMock('@/services/backgroundSync', () => ({
          invalidateActiveSyncSession: jest.fn(),
          isTokenAuthError: () => false,
          migrateLegacyDiscoveredPanoptoFolders: jest.fn(),
          registerBackgroundSyncTask: jest.fn(async () => {}),
          triggerForegroundSync: jest.fn(async () => null),
          unregisterBackgroundSyncTask: jest.fn(async () => {}),
        }));
        jest.doMock('@/services/fileDownloadService', () => ({
          clearFileDownloadCache: jest.fn(async () => {}),
        }));
        jest.doMock('@/services/notifications', () => ({
          requestNotificationPermissions: jest.fn(async () => true),
          scheduleDeadlineNotifications: jest.fn(async () => {}),
        }));
        jest.doMock('@/services/settingsSyncService', () => {
          const actual = jest.requireActual('@/services/settingsSyncService');
          return {
            ...actual,
            getLocalSettingsSnapshot: () => ({
              ...actual.DEFAULT_MOBILE_SETTINGS,
              trackedCourseIds: [101],
            }),
            performSettingsSync: jest.fn(async () => true),
            resetSettingsSyncThrottle: jest.fn(),
          };
        });
        jest.doMock('@/services/sessionKeepAlive', () => ({
          clearMobileSessionKeepAliveState: jest.fn(),
          keepMobileSessionsAlive: jest.fn(async () => ({
            moodleAlive: true,
            panoptoAlive: true,
            credentialsInvalidated: false,
          })),
          resetMobileCircuitBreaker: jest.fn(),
          subscribeCredentialsInvalidated: jest.fn(() => jest.fn()),
        }));
        jest.doMock('@tautracker/moodle-client', () => {
          const actual = jest.requireActual('@tautracker/moodle-client');
          return {
            ...actual,
            MoodleClient: jest.fn().mockImplementation(() => ({
              getSiteInfo: jest.fn(async () => ({ fullname: 'Alice' })),
            })),
          };
        });
        const mockRefreshPreferences = jest.fn();
        jest.doMock('@/hooks/use-preferences', () => ({
          usePreferences: () => ({ refreshPreferences: mockRefreshPreferences }),
        }));

        jest.dontMock('@/hooks/use-app-state');
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const { AppStateProvider, useAppState } = require('@/hooks/use-app-state');
        let latestState: any = null;
        function Probe() {
          latestState = useAppState();
          return null;
        }

        const view = render(
          React.createElement(AppStateProvider, null, React.createElement(Probe, null))
        );
        try {
          await act(async () => {
            for (let i = 0; i < 6; i++) {
              await Promise.resolve();
            }
          });

          await act(async () => {
            await latestState.loginWithSso('alice', '123456782', 'secret', false);
          });
          await act(async () => {
            await latestState.loginWithToken('0123456789abcdef0123456789abcdef');
          });
          await act(async () => {
            await latestState.reconnectWithToken('fedcba9876543210fedcba9876543210');
          });
          expect(callOrder).toEqual([
            'bump',
            'saveToken',
            'bump',
            'saveToken',
            'bump',
            'saveToken',
          ]);

          await act(async () => {
            await latestState.disconnectAccount();
          });
          expect(setGoogleAccessTokenMock).toHaveBeenCalledWith(null);
          expect(setGoogleRefreshTokenMock).toHaveBeenCalledWith(null);
          expect(setGoogleClientSecretMock).toHaveBeenCalledWith(null);
          expect(bumpEpochMock).toHaveBeenCalledTimes(4);
        } finally {
          view.unmount();
        }
      });
    });

    it('bails out chained keepMobileSessionsAlive(force) if authSessionEpoch changes while waiting', async () => {
      await jest.isolateModulesAsync(async () => {
        let authEpoch = 1;
        let resolveTouch!: (v: any) => void;
        const touchMoodleMock = jest.fn(
          () =>
            new Promise((resolve) => {
              resolveTouch = resolve;
            })
        );
        const prefs = new Map<string, string>();

        jest.doMock('@/services/database', () => ({
          getPreference: jest.fn((k: string) => (prefs.has(k) ? prefs.get(k)! : null)),
          setPreference: jest.fn((k: string, v: string) => prefs.set(k, v)),
          removePreference: jest.fn((k: string) => prefs.delete(k)),
        }));
        jest.doMock('@/services/auth', () => ({
          getAuthSessionEpoch: () => authEpoch,
          getStoredCredentials: jest.fn(async () => ({
            username: 'alice',
            idNumber: '123456782',
            password: 'secret',
          })),
          getStoredSesskey: jest.fn(async () => 'sess'),
          saveSesskey: jest.fn(async () => {}),
          saveToken: jest.fn(async () => {}),
          savePrivateToken: jest.fn(async () => {}),
          clearCredentials: jest.fn(async () => {}),
          tryExtractTokenBundleFromUrl: jest.fn(() => null),
        }));
        jest.doMock('@/services/nativeBridge', () => ({
          fetchMoodleMobileTokenViaLaunchNative: jest.fn(),
          ensurePanoptoSsoNative: jest.fn(async () => ({ ok: true })),
          flushCookiesNative: jest.fn(async () => true),
        }));
        jest.doMock('@/services/settingsSyncService', () => ({
          getLocalSettingsSnapshot: () => ({
            ...DEFAULT_MOBILE_SETTINGS,
            keepSessionsAlive: true,
            panoptoEnabled: false,
          }),
        }));
        jest.doMock('@tautracker/moodle-client', () => {
          const actual = jest.requireActual('@tautracker/moodle-client');
          return {
            ...actual,
            touchMoodleWebSession: touchMoodleMock,
          };
        });

        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const { keepMobileSessionsAlive } = require('@/services/sessionKeepAlive');

        const p1 = keepMobileSessionsAlive({ target: 'moodle' });
        const p2 = keepMobileSessionsAlive({ target: 'moodle', force: true });
        await Promise.resolve();
        await Promise.resolve();

        authEpoch = 2; // Logout / account switch happens while p1 is awaiting
        resolveTouch!({ alive: true, sesskey: 'sess', reason: 'touched' });

        const [, r2] = await Promise.all([p1, p2]);
        expect(r2.skippedReason).toBe('session_changed');
        expect(touchMoodleMock).toHaveBeenCalledTimes(1);
      });
    });
  });
});
