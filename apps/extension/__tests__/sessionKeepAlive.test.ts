import { jest, describe, it, expect, beforeEach, afterEach } from '@jest/globals';
import {
  classifyAuthTarget,
  extractMoodleInstanceBaseUrl,
  createDefaultSessionKeepAliveState,
  recordAutoReauthFailure,
} from '@tautracker/moodle-client';
import {
  getSettings,
  setSettings,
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
  promotePartitionedPanoptoCookieIfNeeded,
  setupSessionKeepAliveAlarm,
  clearUserSession,
  performSettingsSync,
  injectedPanoptoLoginStep,
} from '../src/background/serviceWorker.js';
import {
  resetAllExtensionMocks,
  getMockAlarms,
  getMockCookies,
  seedMockCookies,
  getMockNotifications,
  getMockSyncStorage,
  seedMockSyncStorage,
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

    it('touches archive Moodle base URL before opening tab and preserves active=false', async () => {
      await setStoredToken('c'.repeat(32));
      await setStoredSesskey('sk_old');
      await setMoodleCredentials({ username: 'u', idNumber: '123456782', password: 'p' });

      const calledUrls: string[] = [];
      globalThis.fetch = jest.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        calledUrls.push(url);
        if (url.includes('/2025/lib/ajax/service.php')) {
          return makeResponse(JSON.stringify([{ error: false, data: true }]), { url });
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
      expect(calledUrls.some((u) => u.startsWith('https://moodle.tau.ac.il/2025/lib/ajax/service.php'))).toBe(true);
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
});
