import { jest, describe, it, expect, beforeEach, afterEach } from '@jest/globals';
import browser from 'webextension-polyfill';
import {
  classifyAuthTarget,
  extractMoodleInstanceBaseUrl,
  createDefaultSessionKeepAliveState,
  recordAutoReauthFailure,
} from '@tautracker/moodle-client';
import {
  getSettings,
  setSettings,
  updateSettings,
  setTrackedCourseIds,
  getSettingsTimestamps,
  getMoodleCredentials,
  setMoodleCredentials,
  getStoredToken,
  setStoredToken,
  getStoredSesskey,
  setStoredSesskey,
  getSessionKeepAliveState,
  setSessionKeepAliveState,
  resolveKeepSessionsAliveEnabled,
} from '../src/shared/storage.js';
import {
  SESSION_KEEP_ALIVE_ALARM,
  dispatchServiceWorkerMessage,
  ensureMoodleWebSessionAlive,
  ensurePanoptoWebSessionAlive,
  ensurePanoptoAuthViaHiddenTab,
  promotePartitionedPanoptoCookieIfNeeded,
  getPanoptoCookies,
  syncPanoptoCookieToDnr,
  setupSessionKeepAliveAlarm,
  clearUserSession,
  performSettingsSync,
  performBackgroundSync,
  reauthenticateForLocalFs,
  injectedPanoptoLoginStep,
  messageHandler,
  handleStorageChanged,
} from '../src/background/serviceWorker.js';
import {
  resetAllExtensionMocks,
  getMockAlarms,
  getMockCookies,
  seedMockCookies,
  getMockNotifications,
  getMockSyncStorage,
  seedMockSyncStorage,
  seedMockStorage,
  setMockPermissions,
  mockState,
} from './__mocks__/webextensionPolyfill.js';

function makeResponse(
  body: string,
  options: { status?: number; url?: string; contentType?: string } = {}
): Response {
  const status = options.status ?? 200;
  const url = options.url ?? 'https://moodle.tau.ac.il/my/';
  return {
    ok: status >= 200 && status < 300,
    status,
    url,
    headers: {
      get: (name: string) =>
        name.toLowerCase() === 'content-type'
          ? options.contentType || 'text/html; charset=utf-8'
          : null,
    },
    text: async () => body,
    json: async () => JSON.parse(body),
  } as unknown as Response;
}

describe('Always Stay Logged In — Session Keep-Alive & Circuit Breaker', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    resetAllExtensionMocks('chrome');
    jest.restoreAllMocks();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    jest.useRealTimers();
  });

  describe('Machine-local settings & storage isolation', () => {
    it('defaults keepSessionsAlive to true when credentials exist and false otherwise when unset', () => {
      expect(resolveKeepSessionsAliveEnabled({}, true)).toBe(true);
      expect(resolveKeepSessionsAliveEnabled({}, false)).toBe(false);
      expect(resolveKeepSessionsAliveEnabled({ keepSessionsAlive: false }, true)).toBe(false);
      expect(resolveKeepSessionsAliveEnabled({ keepSessionsAlive: true }, false)).toBe(true);
    });

    it('never writes keepSessionsAlive to storage.sync and ignores stale storage.sync keepSessionsAlive', async () => {
      seedMockSyncStorage({
        settings: {
          language: 'en',
          keepSessionsAlive: true,
        },
      });

      // Before local override, keepSessionsAlive from sync must be ignored
      const initial = await getSettings();
      expect(initial.keepSessionsAlive).toBeUndefined();

      await setSettings({ keepSessionsAlive: false });
      const syncAfter = getMockSyncStorage().settings as Record<string, unknown>;
      expect('keepSessionsAlive' in syncAfter).toBe(false);

      const resolved = await getSettings();
      expect(resolved.keepSessionsAlive).toBe(false);
    });

    it('excludes keepSessionsAlive from Moodle NOODLE_SYNC_DATA upload and ignores remote keepSessionsAlive', async () => {
      await setStoredToken('a'.repeat(32));
      await setStoredSesskey('sk_initial');
      await setSettings({ keepSessionsAlive: false, language: 'en' });

      let uploadedPayload: Record<string, unknown> | null = null;
      let remoteDescription = JSON.stringify({
        language: { value: 'he', updatedAt: 1, deviceId: 'other-pc' },
      });

      globalThis.fetch = jest.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const bodyStr = init?.body ? String(init.body) : '';
        if (url.includes('core_calendar_get_calendar_events') || bodyStr.includes('core_calendar_get_calendar_events')) {
          return makeResponse(
            JSON.stringify({
              events: [
                {
                  id: 101,
                  name: 'NOODLE_SYNC_DATA',
                  description: remoteDescription,
                },
              ],
            }),
            { url }
          );
        }
        if (url.includes('core_calendar_create_calendar_events') || bodyStr.includes('core_calendar_create_calendar_events')) {
          const params = new URLSearchParams(bodyStr || url.split('?')[1] || '');
          const rawVal = params.get('events[0][description]');
          if (rawVal) {
            uploadedPayload = JSON.parse(rawVal);
          }
          return makeResponse(JSON.stringify({ events: [{ id: 102 }], warnings: [] }), { url });
        }
        if (url.includes('core_calendar_delete_calendar_events') || bodyStr.includes('core_calendar_delete_calendar_events')) {
          return makeResponse(JSON.stringify({ warnings: [] }), { url });
        }
        return makeResponse(JSON.stringify({}), { url });
      }) as unknown as typeof fetch;

      await performSettingsSync();

      expect(uploadedPayload).not.toBeNull();
      expect(Object.prototype.hasOwnProperty.call(uploadedPayload, 'keepSessionsAlive')).toBe(false);

      // Even if a legacy remote payload includes keepSessionsAlive=true, local keepSessionsAlive=false is preserved
      remoteDescription = JSON.stringify({
        keepSessionsAlive: { value: true, updatedAt: Date.now() + 10000, deviceId: 'other-pc' },
        language: { value: 'he', updatedAt: Date.now() + 10000, deviceId: 'other-pc' },
      });
      await performSettingsSync();
      const finalSettings = await getSettings();
      expect(finalSettings.keepSessionsAlive).toBe(false);
      expect(finalSettings.language).toBe('he');
    });

    it('clears circuit breaker when setMoodleCredentials saves valid credentials', async () => {
      const tripped = recordAutoReauthFailure(createDefaultSessionKeepAliveState(), 'invalid_credentials', 1000);
      await setSessionKeepAliveState(tripped);

      await setMoodleCredentials({
        username: 'student',
        idNumber: '123456782',
        password: 'new-password',
      });

      const nextState = await getSessionKeepAliveState();
      expect(nextState.credentialsInvalidatedAt).toBeNull();
      expect(nextState.lastErrorCategory).toBeNull();
    });

    it('CLEAR_SAVED_CREDENTIALS removes credentials, alarm, and state without clearing wstoken', async () => {
      await setStoredToken('b'.repeat(32));
      await setStoredSesskey('sk_keep');
      await setMoodleCredentials({ username: 'u', idNumber: '123456782', password: 'p' });
      await setupSessionKeepAliveAlarm();
      expect(getMockAlarms().has(SESSION_KEEP_ALIVE_ALARM)).toBe(true);

      const res = await dispatchServiceWorkerMessage({ type: 'CLEAR_SAVED_CREDENTIALS' });
      expect(res).toEqual({ success: true });
      expect(await getMoodleCredentials()).toBeNull();
      expect(await getStoredToken()).toBe('b'.repeat(32));
      expect(await getStoredSesskey()).toBe('sk_keep');
      expect(getMockAlarms().has(SESSION_KEEP_ALIVE_ALARM)).toBe(false);
    });
  });

  describe('URL classification & ENSURE_AUTH_AND_OPEN_URL', () => {
    it('classifies Moodle, multi-year archive Moodle, Panopto, and external Zoom URLs accurately', () => {
      expect(classifyAuthTarget('https://moodle.tau.ac.il/mod/assign/view.php?id=10')).toBe('moodle');
      expect(classifyAuthTarget('https://moodle.tau.ac.il/2025/course/view.php?id=99')).toBe('moodle');
      expect(extractMoodleInstanceBaseUrl('https://moodle.tau.ac.il/2025/course/view.php?id=99')).toBe(
        'https://moodle.tau.ac.il/2025'
      );
      expect(classifyAuthTarget('https://tau.cloud.panopto.eu/Panopto/Pages/Viewer.aspx?id=123')).toBe('panopto');
      expect(classifyAuthTarget('https://tau-ac-il.zoom.us/j/123456')).toBe('other');
    });

    it('touches archive Moodle base URL before opening tab without leaking primary sesskey and preserves active=false', async () => {
      await setStoredToken('c'.repeat(32));
      await setStoredSesskey('sk_old');
      await setMoodleCredentials({ username: 'u', idNumber: '123456782', password: 'p' });

      const calledUrls: string[] = [];
      globalThis.fetch = jest.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        calledUrls.push(url);
        if (url.startsWith('https://moodle.tau.ac.il/2025/my/')) {
          return makeResponse('<html><script>var M = {"sesskey":"sk_2025"};</script></html>', { url });
        }
        return makeResponse('', { status: 404, url });
      }) as unknown as typeof fetch;

      const archiveUrl = 'https://moodle.tau.ac.il/2025/course/view.php?id=42';
      const res = await dispatchServiceWorkerMessage({
        type: 'ENSURE_AUTH_AND_OPEN_URL',
        url: archiveUrl,
        active: false,
      });

      expect(res?.success).toBe(true);
      expect(res?.opened).toBe(true);
      expect(calledUrls.some((u) => u.startsWith('https://moodle.tau.ac.il/2025/my/'))).toBe(true);
      expect(calledUrls.some((u) => u.includes('sk_old'))).toBe(false);
      expect(mockState.tabsCreatedDetails).toContainEqual({ url: archiveUrl, active: false });
    });

    it('opens Zoom/external URLs immediately without probing Moodle or Panopto', async () => {
      const fetchSpy = jest.fn();
      globalThis.fetch = fetchSpy as unknown as typeof fetch;

      const zoomUrl = 'https://tau-ac-il.zoom.us/j/987654321';
      const res = await dispatchServiceWorkerMessage({
        type: 'ENSURE_AUTH_AND_OPEN_URL',
        url: zoomUrl,
        active: true,
      });

      expect(res).toEqual({
        success: true,
        opened: true,
        reauthenticated: false,
        credentialsInvalidated: false,
      });
      expect(fetchSpy).not.toHaveBeenCalled();
      expect(mockState.tabsCreated).toEqual([zoomUrl]);
    });
  });

  describe('ensureMoodleWebSessionAlive', () => {
    it('touches core_session_touch without resetting wstoken or calling Panopto Logout', async () => {
      const originalToken = 'd'.repeat(32);
      await setStoredToken(originalToken);
      await setStoredSesskey('sk_live');
      await setMoodleCredentials({ username: 'u', idNumber: '123456782', password: 'p' });

      const calledUrls: string[] = [];
      globalThis.fetch = jest.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        calledUrls.push(url);
        if (url.includes('core_session_touch')) {
          return makeResponse(JSON.stringify([{ error: false, data: true }]), { url });
        }
        return makeResponse('', { status: 404, url });
      }) as unknown as typeof fetch;

      const res = await ensureMoodleWebSessionAlive();
      expect(res).toEqual({
        alive: true,
        reauthenticated: false,
        credentialsInvalidated: false,
      });
      expect(await getStoredToken()).toBe(originalToken);
      expect(calledUrls.some((u) => u.includes('Logout.aspx'))).toBe(false);
      expect(calledUrls.some((u) => u.includes('managetoken.php'))).toBe(false);
    });

    it('re-authenticates expired Moodle web session silently without calling Panopto Logout or resetting wstoken', async () => {
      const originalToken = 'e'.repeat(32);
      await setStoredToken(originalToken);
      await setStoredSesskey('sk_expired');
      await setMoodleCredentials({ username: 'student', idNumber: '123456782', password: 'secret' });

      const calledUrls: string[] = [];
      globalThis.fetch = jest.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        calledUrls.push(url);

        if (url.includes('core_session_touch')) {
          return makeResponse(JSON.stringify([{ error: true }]), { url });
        }
        if (url.includes('/my/')) {
          return makeResponse('<form id="login"><input name="logintoken" value="x"></form>', {
            url: 'https://moodle.tau.ac.il/login/index.php',
          });
        }
        if (url.includes('/login/index.php')) {
          return makeResponse('<form action="https://nidp.tau.ac.il/nidp/saml2/sso"></form>', {
            url: 'https://nidp.tau.ac.il/nidp/saml2/sso',
          });
        }
        if (url.includes('nidp.tau.ac.il') && init?.method === 'POST') {
          const body = String(init.body || '');
          if (body.includes('Ecom_Password')) {
            return makeResponse(JSON.stringify({ isError: false }), { url });
          }
          return makeResponse('<html></html>', { url });
        }
        if (url.includes('nidp.tau.ac.il')) {
          return makeResponse(
            '<form action="https://moodle.tau.ac.il/auth/saml2/sp/saml2-acs.php/moodle.tau.ac.il">' +
              '<input type="hidden" name="SAMLResponse" value="c2FtbA==" />' +
              '<input type="hidden" name="RelayState" value="rs" />' +
              '</form>',
            { url }
          );
        }
        if (url.includes('/auth/saml2/sp/saml2-acs.php')) {
          return makeResponse('<html><script>var M = {"sesskey":"sk_fresh_123"};</script></html>', {
            url: 'https://moodle.tau.ac.il/my/',
          });
        }
        return makeResponse('', { status: 404, url });
      }) as unknown as typeof fetch;

      const res = await ensureMoodleWebSessionAlive();
      expect(res).toEqual({
        alive: true,
        reauthenticated: true,
        credentialsInvalidated: false,
      });
      expect(await getStoredToken()).toBe(originalToken);
      expect(await getStoredSesskey()).toBe('sk_fresh_123');
      expect(calledUrls.some((u) => u.includes('Logout.aspx'))).toBe(false);
      expect(calledUrls.some((u) => u.includes('managetoken.php'))).toBe(false);
    });
  });

  describe('Panopto CHIPS cookie promotion & silent ensure', () => {
    it('promotes partitioned .ASPXAUTH cookie into unpartitioned cookie jar', async () => {
      seedMockCookies([
        {
          name: '.ASPXAUTH',
          value: 'chips_cookie_val',
          domain: 'tau.cloud.panopto.eu',
          path: '/',
          secure: true,
          httpOnly: true,
          sameSite: 'no_restriction',
          expirationDate: Math.floor(Date.now() / 1000) + 3600,
          partitionKey: { topLevelSite: 'https://moodle.tau.ac.il' },
        },
      ]);

      const promoted = await promotePartitionedPanoptoCookieIfNeeded();
      expect(promoted).toBe(true);
      expect(mockState.cookieSetCalls).toHaveLength(1);
      expect(mockState.cookieSetCalls[0].partitionKey).toBeUndefined();
      expect(mockState.cookieSetCalls[0].value).toBe('chips_cookie_val');

      const unpartitioned = getMockCookies().filter((c) => !c.partitionKey && c.name === '.ASPXAUTH');
      expect(unpartitioned).toHaveLength(1);
    });

    it('uses recently verified cache + unpartitioned cookie without hitting network', async () => {
      seedMockCookies([
        {
          name: '.ASPXAUTH',
          value: 'unpart_val',
          domain: 'tau.cloud.panopto.eu',
          path: '/',
          secure: true,
          expirationDate: Math.floor(Date.now() / 1000) + 3600,
        },
      ]);
      await setSessionKeepAliveState({
        ...createDefaultSessionKeepAliveState(),
        panoptoLastVerifiedAt: Date.now(),
      });

      const fetchSpy = jest.fn();
      globalThis.fetch = fetchSpy as unknown as typeof fetch;

      const res = await ensurePanoptoWebSessionAlive({ allowHiddenTab: false });
      expect(res).toEqual({
        alive: true,
        reauthenticated: false,
        credentialsInvalidated: false,
      });
      expect(fetchSpy).not.toHaveBeenCalled();
    });
  });

  describe('Circuit breaker on invalid_credentials & NIDP lockout prevention', () => {
    it('trips circuit breaker on invalid credentials, notifies once, blocks retries, and resets on UPDATE_SAVED_CREDENTIALS', async () => {
      await setStoredToken('f'.repeat(32));
      await setMoodleCredentials({ username: 'student', idNumber: '123456782', password: 'wrong-password' });

      let nidpPostCount = 0;
      let shouldRejectCreds = true;

      globalThis.fetch = jest.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.includes('core_session_touch')) {
          return makeResponse(JSON.stringify([{ error: true }]), { url });
        }
        if (url.includes('/my/')) {
          return makeResponse('<form id="login"><input name="logintoken" value="x"></form>', {
            url: 'https://moodle.tau.ac.il/login/index.php',
          });
        }
        if (url.includes('/login/index.php')) {
          return makeResponse('<form action="https://nidp.tau.ac.il/nidp/saml2/sso"></form>', {
            url: 'https://nidp.tau.ac.il/nidp/saml2/sso',
          });
        }
        if (url.includes('nidp.tau.ac.il') && init?.method === 'POST') {
          const body = String(init.body || '');
          if (body.includes('Ecom_Password')) {
            nidpPostCount++;
            if (shouldRejectCreds) {
              return makeResponse(JSON.stringify({ isError: true, errorCode: 'WRONG_USERNAME_OR_PASSWORD' }), { url });
            }
            return makeResponse(JSON.stringify({ isError: false }), { url });
          }
          return makeResponse('<html></html>', { url });
        }
        if (url.includes('nidp.tau.ac.il')) {
          return makeResponse(
            '<form action="https://moodle.tau.ac.il/auth/saml2/sp/saml2-acs.php/moodle.tau.ac.il">' +
              '<input type="hidden" name="SAMLResponse" value="c2FtbA==" />' +
              '</form>',
            { url }
          );
        }
        if (url.includes('/auth/saml2/sp/saml2-acs.php')) {
          return makeResponse('<html><script>var M = {"sesskey":"sk_recovered"};</script></html>', {
            url: 'https://moodle.tau.ac.il/my/',
          });
        }
        if (url.includes('panopto.eu/Panopto/Api/v1/users/me')) {
          return makeResponse(JSON.stringify({ UserId: '11111111-1111-1111-1111-111111111111' }), { url });
        }
        return makeResponse('', { status: 404, url });
      }) as unknown as typeof fetch;

      // 1st attempt rejects -> trips circuit breaker & fires single notification
      const first = await ensureMoodleWebSessionAlive({ force: true });
      expect(first.alive).toBe(false);
      expect(first.credentialsInvalidated).toBe(true);
      expect(nidpPostCount).toBe(1);
      expect(getMockNotifications()).toHaveLength(1);

      // 2nd attempt MUST NOT hit NIDP at all!
      const second = await ensureMoodleWebSessionAlive({ force: true });
      expect(second.alive).toBe(false);
      expect(second.credentialsInvalidated).toBe(true);
      expect(nidpPostCount).toBe(1);
      expect(getMockNotifications()).toHaveLength(1);

      // Now user saves updated valid credentials -> breaker resets & refreshes sessions
      shouldRejectCreds = false;
      seedMockCookies([
        {
          name: '.ASPXAUTH',
          value: 'fresh_aspx',
          domain: 'tau.cloud.panopto.eu',
          path: '/',
          secure: true,
          expirationDate: Math.floor(Date.now() / 1000) + 3600,
        },
      ]);

      const updateRes = await dispatchServiceWorkerMessage({
        type: 'UPDATE_SAVED_CREDENTIALS',
        username: 'student',
        idNumber: '123456782',
        password: 'correct-password',
      });
      expect(updateRes).toEqual({ success: true });
      expect(nidpPostCount).toBe(2);

      const finalState = await getSessionKeepAliveState();
      expect(finalState.credentialsInvalidatedAt).toBeNull();
      expect(finalState.moodleLastVerifiedAt).not.toBeNull();
      expect(finalState.panoptoLastVerifiedAt).not.toBeNull();
    });

    it('injectedPanoptoLoginStep detects NIDP error banner immediately and submits credentials at most once', () => {
      const prevWindow = (globalThis as Record<string, unknown>).window;
      const prevDocument = (globalThis as Record<string, unknown>).document;
      const prevEvent = (globalThis as Record<string, unknown>).Event;

      try {
        (globalThis as Record<string, unknown>).Event = class MockEvent {
          type: string;
          constructor(type: string) {
            this.type = type;
          }
        };

        const MockHtmlInputElement = function () {};
        const mockWin: {
          location: { hostname: string; href: string; search: string };
          HTMLInputElement: typeof MockHtmlInputElement;
          getComputedStyle: () => { display: string; visibility: string };
          __noodleNidpSubmittedOnce?: boolean;
        } = {
          location: { hostname: 'nidp.tau.ac.il', href: 'https://nidp.tau.ac.il/nidp/saml2/sso', search: '' },
          HTMLInputElement: MockHtmlInputElement,
          getComputedStyle: () => ({ display: 'block', visibility: 'visible' }),
        };

        let clickCount = 0;
        const makeInput = () => ({
          value: '',
          focus: () => {},
          dispatchEvent: () => {},
          closest: () => ({ submit: () => {} }),
        });
        const userEl = makeInput();
        const pidEl = makeInput();
        const passEl = makeInput();
        const submitBtn = { click: () => { clickCount++; } };

        let errorNodes: Array<{ textContent: string }> = [];
        let bodyText = '';

        (globalThis as Record<string, unknown>).window = mockWin;
        (globalThis as Record<string, unknown>).document = {
          body: { get innerText() { return bodyText; } },
          querySelectorAll: (sel: string) => (sel.includes('.error') ? errorNodes : []),
          querySelector: (sel: string) => {
            if (sel.includes('Ecom_User_ID')) return userEl;
            if (sel.includes('Ecom_User_Pid')) return pidEl;
            if (sel.includes('Ecom_Password')) return passEl;
            if (sel.includes('loginButton2')) return submitBtn;
            return null;
          },
        };

        // First call submits once
        const firstStep = injectedPanoptoLoginStep('u', '123456782', 'p');
        expect(firstStep.status).toBe('submitted_nidp_credentials');
        expect(clickCount).toBe(1);
        expect(mockWin.__noodleNidpSubmittedOnce).toBe(true);

        // Second call while waiting does NOT re-submit
        const secondStep = injectedPanoptoLoginStep('u', '123456782', 'p');
        expect(secondStep.status).toBe('waiting_after_nidp_submit');
        expect(clickCount).toBe(1);

        // Once NIDP displays an error banner, immediately return invalid_credentials
        errorNodes = [{ textContent: 'שם משתמש או סיסמה שגויים (WRONG_USERNAME_OR_PASSWORD)' }];
        bodyText = 'שם משתמש או סיסמה שגויים';
        const errorStep = injectedPanoptoLoginStep('u', '123456782', 'p');
        expect(errorStep.status).toBe('invalid_credentials');
        expect(clickCount).toBe(1);
      } finally {
        (globalThis as Record<string, unknown>).window = prevWindow;
        (globalThis as Record<string, unknown>).document = prevDocument;
        (globalThis as Record<string, unknown>).Event = prevEvent;
      }
    });

    it('clearUserSession clears keep-alive alarm and sessionKeepAliveState', async () => {
      await setStoredToken('g'.repeat(32));
      await setMoodleCredentials({ username: 'u', idNumber: '123456782', password: 'p' });
      await setupSessionKeepAliveAlarm();
      expect(getMockAlarms().has(SESSION_KEEP_ALIVE_ALARM)).toBe(true);

      globalThis.fetch = jest.fn(async () => makeResponse('', { status: 200 })) as unknown as typeof fetch;

      await clearUserSession();
      expect(getMockAlarms().has(SESSION_KEEP_ALIVE_ALARM)).toBe(false);
      expect(await getSessionKeepAliveState()).toEqual(createDefaultSessionKeepAliveState());
    });
  });

  describe('Security, isolation & reliability hardening', () => {
    it('injectedPanoptoLoginStep refuses to autofill credentials on non-nidp.tau.ac.il hostnames', () => {
      const prevWindow = (globalThis as Record<string, unknown>).window;
      const prevDocument = (globalThis as Record<string, unknown>).document;
      try {
        const userEl = { value: '', focus: () => {}, dispatchEvent: () => {}, closest: () => null };
        const pidEl = { value: '', focus: () => {}, dispatchEvent: () => {}, closest: () => null };
        const passEl = { value: '', focus: () => {}, dispatchEvent: () => {}, closest: () => null };

        (globalThis as Record<string, unknown>).window = {
          location: { hostname: 'nidp.tau.ac.il.evil.com', href: 'https://nidp.tau.ac.il.evil.com/login', search: '' },
          HTMLInputElement: function () {},
        };
        (globalThis as Record<string, unknown>).document = {
          body: { innerText: '' },
          querySelectorAll: () => [],
          querySelector: (sel: string) => {
            if (sel.includes('Ecom_User_ID')) return userEl;
            if (sel.includes('Ecom_User_Pid')) return pidEl;
            if (sel.includes('Ecom_Password')) return passEl;
            return null;
          },
        };

        const res = injectedPanoptoLoginStep('attacker', '123456782', 'secret');
        expect(res.status).toBe('idle');
        expect(userEl.value).toBe('');
        expect(pidEl.value).toBe('');
        expect(passEl.value).toBe('');
      } finally {
        (globalThis as Record<string, unknown>).window = prevWindow;
        (globalThis as Record<string, unknown>).document = prevDocument;
      }
    });

    it('ensurePanoptoAuthViaHiddenTab passes credentials only on exact nidp.tau.ac.il in ISOLATED world and returns false immediately when host permission is missing', async () => {
      const browserAny = browser as unknown as Record<string, unknown>;
      const prevScripting = browserAny.scripting;
      const prevSetTimeout = globalThis.setTimeout;

      try {
        // 1. Missing host permission -> return false immediately without opening tab
        setMockPermissions(['https://nidp.tau.ac.il/*', 'https://moodle.tau.ac.il/*']);
        globalThis.fetch = jest.fn(async () => makeResponse('Unauthorized', { status: 401 })) as unknown as typeof fetch;

        const denied = await ensurePanoptoAuthViaHiddenTab(
          { username: 'u', idNumber: '123456782', password: 'p' },
          false
        );
        expect(denied).toBe(false);
        expect(mockState.tabsCreated).toHaveLength(0);

        // 2. With permission granted -> verify ISOLATED + allFrames:false + secret-free MAIN probe
        setMockPermissions([
          'https://nidp.tau.ac.il/*',
          'https://moodle.tau.ac.il/*',
          'https://*.panopto.eu/*',
        ]);

        const scriptCalls: Array<{
          world?: string;
          allFrames?: boolean;
          args?: unknown[];
          funcName?: string;
        }> = [];

        let serverAuthed = false;
        globalThis.fetch = jest.fn(async (input: RequestInfo | URL) => {
          const url = String(input);
          if (url.includes('/Panopto/Api/v1/users/me')) {
            return serverAuthed
              ? makeResponse(JSON.stringify({ UserId: '11111111-1111-1111-1111-111111111111' }), { url })
              : makeResponse('Unauthorized', { status: 401, url });
          }
          if (url.includes('GetSessions')) {
            return makeResponse(JSON.stringify({ d: { Results: [], Subfolders: [] } }), { url });
          }
          return makeResponse('', { status: 404, url });
        }) as unknown as typeof fetch;

        let stepPhase = 0;
        browserAny.scripting = {
          executeScript: async (details: {
            target: { tabId: number; allFrames?: boolean };
            world?: string;
            func: { name?: string };
            args?: unknown[];
          }) => {
            scriptCalls.push({
              world: details.world,
              allFrames: details.target.allFrames,
              args: details.args,
              funcName: details.func?.name,
            });
            if (details.world === 'MAIN') {
              return [{ result: null }];
            }
            stepPhase++;
            if (stepPhase === 1) {
              // Navigate hidden tab to NIDP
              await browser.tabs.update(details.target.tabId, {
                url: 'https://nidp.tau.ac.il/nidp/saml2/sso',
              });
              return [{ result: { status: 'clicked_external_login' } }];
            }
            // On NIDP -> submit and redirect back to Panopto
            serverAuthed = true;
            await browser.tabs.update(details.target.tabId, {
              url: 'https://tau.cloud.panopto.eu/Panopto/Pages/Home.aspx',
            });
            return [{ result: { status: 'submitted_nidp_credentials' } }];
          },
        };

        // Speed up polling sleep inside ensurePanoptoAuthViaHiddenTab
        globalThis.setTimeout = ((fn: (...args: unknown[]) => void) =>
          prevSetTimeout(fn, 1)) as unknown as typeof setTimeout;

        const ok = await ensurePanoptoAuthViaHiddenTab(
          { username: 'student', idNumber: '123456782', password: 'secret' },
          false
        );
        expect(ok).toBe(true);

        // MAIN world calls must never receive args/credentials
        const mainCalls = scriptCalls.filter((c) => c.world === 'MAIN');
        expect(mainCalls.length).toBeGreaterThanOrEqual(1);
        for (const mc of mainCalls) {
          expect(mc.args).toBeUndefined();
          expect(mc.allFrames).toBe(false);
        }

        // ISOLATED calls on Panopto URL get empty credentials; only NIDP gets real credentials
        const isolatedCalls = scriptCalls.filter((c) => c.world === 'ISOLATED');
        expect(isolatedCalls).toHaveLength(2);
        expect(isolatedCalls[0].allFrames).toBe(false);
        expect(isolatedCalls[0].args).toEqual(['', '', '']);
        expect(isolatedCalls[1].allFrames).toBe(false);
        expect(isolatedCalls[1].args).toEqual(['student', '123456782', 'secret']);
      } finally {
        browserAny.scripting = prevScripting;
        globalThis.setTimeout = prevSetTimeout;
      }
    });

    it('ENSURE_AUTH_AND_OPEN_URL rejects non-http/https schemes', async () => {
      for (const badUrl of ['javascript:alert(1)', 'data:text/html,<script>alert(1)</script>', 'file:///etc/passwd']) {
        const res = await dispatchServiceWorkerMessage({
          type: 'ENSURE_AUTH_AND_OPEN_URL',
          url: badUrl,
        });
        expect(res?.success).toBe(false);
        expect(res?.opened).toBe(false);
      }
      expect(mockState.tabsCreated).toHaveLength(0);
    });

    it('reauthenticateForLocalFs checks ensureMoodleWebSessionAlive first, never calls Panopto Logout.aspx, and never double-submits bad credentials', async () => {
      await setStoredToken('a'.repeat(32));
      await setMoodleCredentials({ username: 'student', idNumber: '123456782', password: 'bad' });

      let nidpPosts = 0;
      const calledUrls: string[] = [];
      globalThis.fetch = jest.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        calledUrls.push(url);
        if (url.includes('core_session_touch') || url.includes('/my/')) {
          return makeResponse('<form id="login"><input name="logintoken" value="x"></form>', {
            url: 'https://moodle.tau.ac.il/login/index.php',
          });
        }
        if (url.includes('/login/index.php')) {
          return makeResponse('<form action="https://nidp.tau.ac.il/nidp/saml2/sso"></form>', {
            url: 'https://nidp.tau.ac.il/nidp/saml2/sso',
          });
        }
        if (url.includes('nidp.tau.ac.il') && init?.method === 'POST') {
          if (String(init.body || '').includes('Ecom_Password')) {
            nidpPosts++;
            return makeResponse(JSON.stringify({ isError: true, errorCode: 'WRONG_USERNAME_OR_PASSWORD' }), { url });
          }
          return makeResponse('<html></html>', { url });
        }
        return makeResponse('', { status: 404, url });
      }) as unknown as typeof fetch;

      const tokenRes = await reauthenticateForLocalFs();
      expect(tokenRes).toBeNull();
      expect(nidpPosts).toBe(1);
      expect(calledUrls.some((u) => u.includes('Logout.aspx'))).toBe(false);

      // Valid session + valid wstoken returns existing token without managetoken.php or Logout.aspx
      await setMoodleCredentials({ username: 'student', idNumber: '123456782', password: 'good' });
      await setStoredSesskey('sk_ok');
      calledUrls.length = 0;
      globalThis.fetch = jest.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const body = String(init?.body || '');
        calledUrls.push(url);
        if (url.includes('core_session_touch')) {
          return makeResponse(JSON.stringify([{ error: false, data: true }]), { url });
        }
        if (url.includes('core_webservice_get_site_info') || body.includes('core_webservice_get_site_info')) {
          return makeResponse(JSON.stringify({ userid: 42, username: 'student' }), { url });
        }
        return makeResponse('', { status: 404, url });
      }) as unknown as typeof fetch;

      const reusedToken = await reauthenticateForLocalFs();
      expect(reusedToken).toBe('a'.repeat(32));
      expect(calledUrls.some((u) => u.includes('managetoken.php'))).toBe(false);
      expect(calledUrls.some((u) => u.includes('Logout.aspx'))).toBe(false);
    });

    it('performBackgroundSync does not trigger auto-reauth on non-invalidtoken MoodleApiError and omits result on stale SYNC_COMPLETE', async () => {
      await setStoredToken('b'.repeat(32));
      await setTrackedCourseIds([101], true);
      await setMoodleCredentials({ username: 'u', idNumber: '123456782', password: 'p' });

      let nidpCalls = 0;
      globalThis.fetch = jest.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes('nidp.tau.ac.il')) nidpCalls++;
        if (url.includes('core_calendar_get_calendar_events')) {
          return makeResponse(JSON.stringify({ events: [] }), { url });
        }
        // MoodleApiError that is NOT invalidtoken
        return makeResponse(
          JSON.stringify({ exception: 'moodle_exception', errorcode: 'nopermission', message: 'No permission' }),
          { url }
        );
      }) as unknown as typeof fetch;

      await expect(performBackgroundSync(true, 'assignments')).rejects.toThrow(/No permission/);
      expect(nidpCalls).toBe(0);

      // Logout mid-sync omits result from SYNC_COMPLETE
      const sentMessages: Array<Record<string, unknown>> = [];
      const origSendMsg = browser.runtime.sendMessage;
      browser.runtime.sendMessage = (async (msg: unknown) => {
        sentMessages.push(msg as Record<string, unknown>);
        return { success: true };
      }) as typeof browser.runtime.sendMessage;

      try {
        globalThis.fetch = jest.fn(async (input: RequestInfo | URL) => {
          const url = String(input);
          if (url.includes('core_calendar_get_calendar_events')) {
            return makeResponse(JSON.stringify({ events: [] }), { url });
          }
          if (url.includes('core_webservice_get_site_info')) {
            // Trigger logout while sync is in progress
            await clearUserSession();
            return makeResponse(JSON.stringify({ userid: 1, username: 'u' }), { url });
          }
          return makeResponse(JSON.stringify([]), { url });
        }) as unknown as typeof fetch;

        await performBackgroundSync(true, 'assignments').catch(() => {});
        const completeMsg = sentMessages.find((m) => m.type === 'SYNC_COMPLETE');
        expect(completeMsg).toBeDefined();
        expect('result' in completeMsg!).toBe(false);
      } finally {
        browser.runtime.sendMessage = origSendMsg;
      }
    });

    it('ensureMoodleWebSessionAlive isolates per-base flights, preserves global sesskey for archives, and runs forced check after in-flight non-forced check', async () => {
      await setStoredSesskey('sk_main');
      let resolveFirstTouch!: () => void;
      const firstTouchGate = new Promise<void>((r) => {
        resolveFirstTouch = r;
      });
      let touchCount = 0;

      globalThis.fetch = jest.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes('/2025/')) {
          if (url.includes('core_session_touch')) {
            return makeResponse('not json', { url });
          }
          return makeResponse('<html><script>var M = {"sesskey":"sk_archive_2025"};</script></html>', {
            url: 'https://moodle.tau.ac.il/2025/my/',
          });
        }
        touchCount++;
        if (touchCount === 1) {
          await firstTouchGate;
        }
        return makeResponse(JSON.stringify([{ error: false, data: true }]), { url });
      }) as unknown as typeof fetch;

      // Archive instance check must not overwrite global sesskey
      const archiveRes = await ensureMoodleWebSessionAlive({ baseUrl: 'https://moodle.tau.ac.il/2025' });
      expect(archiveRes.alive).toBe(true);
      expect(await getStoredSesskey()).toBe('sk_main');

      // Forced call waits for in-flight non-forced check and runs a fresh check (touchCount === 2)
      const nonForcedPromise = ensureMoodleWebSessionAlive({ force: false });
      const forcedPromise = ensureMoodleWebSessionAlive({ force: true });
      resolveFirstTouch();
      const [r1, r2] = await Promise.all([nonForcedPromise, forcedPromise]);
      expect(r1.alive).toBe(true);
      expect(r2.alive).toBe(true);
      expect(touchCount).toBe(2);
    });

    it('filters/deduplicates Panopto cookies, preserves httpOnly/storeId/hostOnly on CHIPS promotion, constrains DNR to initiatorDomains, and clears partitioned cookies on logout', async () => {
      const expSoon = Math.floor(Date.now() / 1000) + 1800;
      const expLater = Math.floor(Date.now() / 1000) + 7200;

      seedMockCookies([
        {
          name: '.ASPXAUTH',
          value: 'other_subdomain',
          domain: 'other.panopto.eu',
          path: '/',
          secure: true,
          httpOnly: true,
          expirationDate: expLater,
        },
        {
          name: '.ASPXAUTH',
          value: 'partitioned_val',
          domain: 'tau.cloud.panopto.eu',
          path: '/',
          secure: true,
          httpOnly: true,
          storeId: 'firefox-container-1',
          hostOnly: true,
          expirationDate: expSoon,
          partitionKey: { topLevelSite: 'https://moodle.tau.ac.il' },
        } as never,
      ]);

      const filtered = await getPanoptoCookies();
      expect(filtered).toHaveLength(1);
      expect(filtered[0].value).toBe('partitioned_val');

      const promoted = await promotePartitionedPanoptoCookieIfNeeded();
      expect(promoted).toBe(true);
      expect(mockState.cookieSetCalls[0].httpOnly).toBe(true);
      expect(mockState.cookieSetCalls[0].storeId).toBe('firefox-container-1');
      expect('domain' in mockState.cookieSetCalls[0]).toBe(false);

      // Add a partitioned cookie with same name alongside unpartitioned -> getPanoptoCookies prefers unpartitioned
      seedMockCookies([
        {
          name: '.ASPXAUTH',
          value: 'part_old',
          domain: 'tau.cloud.panopto.eu',
          path: '/',
          secure: true,
          expirationDate: expLater,
          partitionKey: { topLevelSite: 'https://moodle.tau.ac.il' },
        },
        {
          name: '.ASPXAUTH',
          value: 'unpart_active',
          domain: 'tau.cloud.panopto.eu',
          path: '/',
          secure: true,
          expirationDate: expSoon,
        },
      ]);
      const deduped = await getPanoptoCookies();
      expect(deduped).toHaveLength(1);
      expect(deduped[0].value).toBe('unpart_active');

      // syncPanoptoCookieToDnr attaches initiatorDomains: ['test-ext-id']
      const browserAny = browser as unknown as Record<string, unknown>;
      const prevDnr = browserAny.declarativeNetRequest;
      const dnrUpdates: unknown[] = [];
      browserAny.declarativeNetRequest = {
        updateDynamicRules: async (opts: unknown) => {
          dnrUpdates.push(opts);
        },
      };
      try {
        await syncPanoptoCookieToDnr();
        expect(dnrUpdates).toHaveLength(1);
        const ruleCall = dnrUpdates[0] as {
          addRules: Array<{ condition: { initiatorDomains?: string[] } }>;
        };
        expect(ruleCall.addRules[0].condition.initiatorDomains).toEqual(['test-ext-id']);
      } finally {
        browserAny.declarativeNetRequest = prevDnr;
      }

      // clearUserSession also deletes partitioned cookies on nidp/moodle/panopto
      seedMockCookies([
        {
          name: 'MoodleSession',
          value: 'part_ms',
          domain: 'moodle.tau.ac.il',
          path: '/',
          secure: true,
          partitionKey: { topLevelSite: 'https://moodle.tau.ac.il' },
        },
        {
          name: '.ASPXAUTH',
          value: 'part_px',
          domain: 'tau.cloud.panopto.eu',
          path: '/',
          secure: true,
          partitionKey: { topLevelSite: 'https://moodle.tau.ac.il' },
        },
      ]);
      globalThis.fetch = jest.fn(async () => makeResponse('', { status: 200 })) as unknown as typeof fetch;
      await clearUserSession();
      expect(getMockCookies()).toHaveLength(0);
    });

    it('performSettingsSync excludes googleTasksEnabled/googleClientId and un-timestamped defaults; storage prefers local settings and serializes trackedCourseIds timestamps', async () => {
      await setStoredToken('c'.repeat(32));
      await setStoredSesskey('sk_sync');
      await setSettings({ googleTasksEnabled: true, googleClientId: 'custom-id', language: 'en' });

      let uploaded: Record<string, unknown> | null = null;
      globalThis.fetch = jest.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const bodyStr = init?.body ? String(init.body) : '';
        if (url.includes('core_calendar_get_calendar_events') || bodyStr.includes('core_calendar_get_calendar_events')) {
          return makeResponse(JSON.stringify({ events: [] }), { url });
        }
        if (url.includes('core_calendar_create_calendar_events') || bodyStr.includes('core_calendar_create_calendar_events')) {
          const params = new URLSearchParams(bodyStr || url.split('?')[1] || '');
          const rawVal = params.get('events[0][description]');
          if (rawVal) uploaded = JSON.parse(rawVal);
          return makeResponse(JSON.stringify({ events: [{ id: 1 }], warnings: [] }), { url });
        }
        return makeResponse(JSON.stringify({ warnings: [] }), { url });
      }) as unknown as typeof fetch;

      await performSettingsSync();
      expect(uploaded).not.toBeNull();
      expect(uploaded!['googleTasksEnabled']).toBeUndefined();
      expect(uploaded!['googleClientId']).toBeUndefined();
      // Un-timestamped defaults such as notificationsEnabled (true) must not be uploaded
      expect(uploaded!['notificationsEnabled']).toBeUndefined();
      expect((uploaded!['language'] as { value: string }).value).toBe('en');

      // storage.getSettings prefers local settings_local over stale storage.sync
      seedMockSyncStorage({ settings: { language: 'he' } });
      await setSettings({ language: 'en' }, true);
      // Re-inject stale sync value to verify local wins
      seedMockSyncStorage({ settings: { language: 'he' } });
      expect((await getSettings()).language).toBe('en');

      // Concurrent setSettings + setTrackedCourseIds preserve both timestamps
      await Promise.all([setSettings({ panoptoEnabled: false }), setTrackedCourseIds([101, 202])]);
      const ts = await getSettingsTimestamps();
      expect(typeof ts['panoptoEnabled']).toBe('number');
      expect(typeof ts['trackedCourseIds']).toBe('number');
    });

    it('messageHandler returns Promise when sendResponse is omitted and setupSessionKeepAliveAlarm honors resolveKeepSessionsAliveEnabled', async () => {
      const resultPromise = messageHandler({ type: 'GET_SYNC_STATUS' }, {});
      expect(resultPromise).toBeInstanceOf(Promise);
      await expect(resultPromise).resolves.toMatchObject({ success: true, isSyncing: false });

      const cbResult = messageHandler({ type: 'GET_SYNC_STATUS' }, {}, () => {});
      expect(cbResult).toBe(true);

      await setStoredToken('d'.repeat(32));
      await setSettings({ keepSessionsAlive: true }, true);
      await setupSessionKeepAliveAlarm();
      expect(getMockAlarms().has(SESSION_KEEP_ALIVE_ALARM)).toBe(true);

      await setSettings({ keepSessionsAlive: false }, true);
      await setupSessionKeepAliveAlarm();
      expect(getMockAlarms().has(SESSION_KEEP_ALIVE_ALARM)).toBe(false);
    });
  });

  describe('Round 2 fixes: settings-sync loop, per-key storage merge, archive TTL, sessionEpoch & while guards', () => {
    it('prevents Firefox 900ms settings-sync loop via performSettingsSync idempotency and handleStorageChanged snapshot/no-op guard', async () => {
      jest.useFakeTimers({ doNotFake: ['queueMicrotask'] });
      await setStoredToken('h'.repeat(32));
      await setStoredSesskey('sk_sync_loop');

      const remoteTs = 50000;
      const remoteDescription = JSON.stringify({
        language: { value: 'en', updatedAt: remoteTs, deviceId: 'other-pc' },
      });

      let syncFetchCount = 0;
      globalThis.fetch = jest.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const bodyStr = init?.body ? String(init.body) : '';
        if (url.includes('core_calendar_get_calendar_events') || bodyStr.includes('core_calendar_get_calendar_events')) {
          syncFetchCount++;
          return makeResponse(
            JSON.stringify({
              events: [{ id: 301, name: 'NOODLE_SYNC_DATA', description: remoteDescription }],
            }),
            { url }
          );
        }
        return makeResponse(JSON.stringify({ warnings: [] }), { url });
      }) as unknown as typeof fetch;

      await performSettingsSync();
      expect(syncFetchCount).toBe(1);
      const savedTs = await getSettingsTimestamps();
      expect(savedTs.language).toBe(remoteTs);

      // Simulate Firefox asynchronous storage.onChanged firing AFTER performSettingsSync returned
      handleStorageChanged(
        {
          settings_timestamps_local: {
            oldValue: {},
            newValue: { ...savedTs },
          },
        },
        'local'
      );
      await jest.advanceTimersByTimeAsync(1500);
      expect(syncFetchCount).toBe(1);

      // No-op storage.onChanged (oldValue deep-equals newValue) is also ignored
      handleStorageChanged(
        {
          settings_timestamps: {
            oldValue: { language: 99999 },
            newValue: { language: 99999 },
          },
        },
        'sync'
      );
      await jest.advanceTimersByTimeAsync(1500);
      expect(syncFetchCount).toBe(1);

      // Second performSettingsSync with identical timestamps/values must NOT write storage at all
      const localSetSpy = jest.spyOn(browser.storage.local, 'set');
      const syncSetSpy = jest.spyOn(browser.storage.sync, 'set');
      await performSettingsSync();
      expect(syncFetchCount).toBe(2);
      expect(localSetSpy).not.toHaveBeenCalled();
      expect(syncSetSpy).not.toHaveBeenCalled();
    });

    it('merges sync vs local settings per-key by timestamp in getSettings() and serializes updateSettings()', async () => {
      seedMockSyncStorage({
        settings: {
          language: 'en',
          theme: 'light',
          keepSessionsAlive: true,
        },
        settings_timestamps: {
          language: 2000,
          theme: 1500,
          keepSessionsAlive: 999999,
        },
      });
      seedMockStorage({
        settings_local: {
          language: 'he',
          theme: 'coffee',
          keepSessionsAlive: false,
        },
        settings_timestamps_local: {
          language: 1000,
          theme: 3000,
        },
      });

      const merged = await getSettings();
      // sync wins for language (2000 > 1000)
      expect(merged.language).toBe('en');
      // local wins for theme (3000 > 1500)
      expect(merged.theme).toBe('coffee');
      // keepSessionsAlive remains strictly machine-local
      expect(merged.keepSessionsAlive).toBe(false);

      // Concurrent updateSettings() calls serialize cleanly and return merged ExtensionSettings
      const [res1, res2] = await Promise.all([
        updateSettings((cur) => ({
          watchedRecordings: [...(cur.watchedRecordings || []), 'rec-1'],
        })),
        updateSettings((cur) => ({
          watchedRecordings: [...(cur.watchedRecordings || []), 'rec-2'],
        })),
      ]);
      expect(res1.watchedRecordings).toEqual(['rec-1']);
      expect(res2.watchedRecordings).toEqual(['rec-1', 'rec-2']);
      expect((await getSettings()).watchedRecordings).toEqual(['rec-1', 'rec-2']);
    });

    it('isolates primary Moodle TTL from archive Moodle instances and caches per-base archive TTL in memory', async () => {
      seedMockCookies([
        {
          name: 'MoodleSession',
          value: 'ms_cookie',
          domain: 'moodle.tau.ac.il',
          path: '/',
          secure: true,
          expirationDate: Math.floor(Date.now() / 1000) + 3600,
        },
      ]);
      await setStoredSesskey('sk_primary');
      await setSessionKeepAliveState({
        ...createDefaultSessionKeepAliveState(),
        moodleLastVerifiedAt: Date.now(),
      });

      const calledUrls: string[] = [];
      globalThis.fetch = jest.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        calledUrls.push(url);
        if (url.startsWith('https://moodle.tau.ac.il/2025/my/')) {
          return makeResponse('<html><script>var M = {"sesskey":"sk_archive_2025"};</script></html>', { url });
        }
        return makeResponse('', { status: 404, url });
      }) as unknown as typeof fetch;

      // Primary Moodle fast-paths via state.moodleLastVerifiedAt
      const primaryRes = await ensureMoodleWebSessionAlive();
      expect(primaryRes.alive).toBe(true);
      expect(calledUrls).toHaveLength(0);

      // Archive Moodle MUST NOT fast-path off primary moodleLastVerifiedAt or send primary sesskey
      const archiveFirst = await ensureMoodleWebSessionAlive({ baseUrl: 'https://moodle.tau.ac.il/2025' });
      expect(archiveFirst.alive).toBe(true);
      expect(calledUrls).toHaveLength(1);
      expect(calledUrls[0].startsWith('https://moodle.tau.ac.il/2025/my/')).toBe(true);
      expect(await getStoredSesskey()).toBe('sk_primary');

      // Second archive call within TTL fast-paths from per-base in-memory cache
      const archiveSecond = await ensureMoodleWebSessionAlive({ baseUrl: 'https://moodle.tau.ac.il/2025' });
      expect(archiveSecond.alive).toBe(true);
      expect(calledUrls).toHaveLength(1);

      // clearUserSession clears archive in-memory TTL cache too
      globalThis.fetch = jest.fn(async () => makeResponse('', { status: 200 })) as unknown as typeof fetch;
      await clearUserSession();
    });

    it('performBackgroundSync auto-relogin catch bails out immediately when sessionEpoch changes mid-relogin', async () => {
      await setStoredToken('i'.repeat(32));
      await setTrackedCourseIds([101], true);
      await setMoodleCredentials({ username: 'u', idNumber: '123456782', password: 'p' });

      globalThis.fetch = jest.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes('core_calendar_get_calendar_events')) {
          return makeResponse(JSON.stringify({ events: [] }), { url });
        }
        if (url.includes('core_webservice_get_site_info')) {
          return makeResponse(
            JSON.stringify({ exception: 'moodle_exception', errorcode: 'invalidtoken', message: 'Invalid token' }),
            { url }
          );
        }
        if (url.includes('/my/') || url.includes('/login/index.php')) {
          // Simulate logout happening concurrently during background auto-relogin
          await clearUserSession();
          throw new Error('WRONG_USERNAME_OR_PASSWORD');
        }
        return makeResponse('', { status: 404, url });
      }) as unknown as typeof fetch;

      await expect(performBackgroundSync(true, 'assignments')).rejects.toThrow();

      // Must NOT record invalid_credentials failure or show moodle_token_expired notification after logout
      const state = await getSessionKeepAliveState();
      expect(state.credentialsInvalidatedAt).toBeNull();
      expect(state.consecutiveTransientFailures).toBe(0);
      expect(getMockNotifications().some((n) => n.id === 'moodle_token_expired')).toBe(false);
    });

    it('ensurePanoptoWebSessionAlive uses a while single-flight guard across queued callers', async () => {
      await setMoodleCredentials(null);

      let meChecks = 0;
      let releaseFirstCheck!: () => void;
      const firstGate = new Promise<void>((r) => {
        releaseFirstCheck = r;
      });

      globalThis.fetch = jest.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes('/Panopto/Api/v1/users/me')) {
          meChecks++;
          if (meChecks === 1) {
            await firstGate;
          }
          return makeResponse('Unauthorized', { status: 401, url });
        }
        return makeResponse('', { status: 404, url });
      }) as unknown as typeof fetch;

      const p1 = ensurePanoptoWebSessionAlive({ allowHiddenTab: false });
      const p2 = ensurePanoptoWebSessionAlive({ allowHiddenTab: false });
      releaseFirstCheck();

      const [r1, r2] = await Promise.all([p1, p2]);
      expect(r1.alive).toBe(false);
      expect(r2.alive).toBe(false);
      expect(meChecks).toBe(1);
    });

    it('ensureMoodleWebSessionAlive checks archive Moodle domain cookies instead of primary moodle.tau.ac.il', async () => {
      await setMoodleCredentials(null);
      seedMockCookies([
        { name: 'MoodleSession', value: 'primary_sess', domain: 'moodle.tau.ac.il', path: '/' },
      ]);
      // Mark archive host as recently verified in memory via an initial alive probe
      let archiveCalls = 0;
      globalThis.fetch = jest.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes('archive.moodle.tau.ac.il')) {
          archiveCalls++;
          return makeResponse('<html><a href="/login/logout.php?sesskey=sk">Log out</a></html>', { url });
        }
        return makeResponse('', { status: 404, url });
      }) as unknown as typeof fetch;

      await ensureMoodleWebSessionAlive({ baseUrl: 'https://archive.moodle.tau.ac.il' });
      expect(archiveCalls).toBe(1);

      // Second call within TTL must NOT fast-path using primary moodle.tau.ac.il cookie
      await ensureMoodleWebSessionAlive({ baseUrl: 'https://archive.moodle.tau.ac.il' });
      expect(archiveCalls).toBe(2);
    });
  });
});
