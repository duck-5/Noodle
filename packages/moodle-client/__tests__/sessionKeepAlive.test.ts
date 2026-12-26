import { describe, expect, it, jest } from '@jest/globals';
import {
  canAttemptAutoReauth,
  classifyAuthTarget,
  clearSessionCircuitBreaker,
  createDefaultSessionKeepAliveState,
  ensureMoodleWebSessionWithCreds,
  extractMoodleInstanceBaseUrl,
  isSessionRecentlyVerified,
  MoodleClient,
  normalizeSessionKeepAliveState,
  parseMoodleMobileTokenUrl,
  recordAutoReauthFailure,
  recordAutoReauthSuccess,
  touchMoodleWebSession,
} from '../src/index.js';
import { CookieJar } from '../src/zoomScraper.js';

function btoaPure(str: string): string {
  return Buffer.from(str, 'utf8').toString('base64');
}

describe('sessionKeepAlive shared helpers & autologin/SSO hardening', () => {
  describe('classifyAuthTarget & extractMoodleInstanceBaseUrl', () => {
    it('classifies Moodle, Panopto, Zoom, mailto, and external URLs accurately', () => {
      expect(classifyAuthTarget('https://moodle.tau.ac.il/mod/assign/view.php?id=10')).toBe('moodle');
      expect(classifyAuthTarget('https://moodle.tau.ac.il/2025/course/view.php?id=20')).toBe('moodle');
      expect(classifyAuthTarget('https://tau.cloud.panopto.eu/Panopto/Pages/Viewer.aspx?id=abc')).toBe('panopto');
      expect(classifyAuthTarget('https://demo.panopto.tau.ac.il/Panopto/Pages/Sessions/List.aspx')).toBe('panopto');
      expect(classifyAuthTarget('https://tau-ac-il.zoom.us/j/123456')).toBe('other');
      expect(classifyAuthTarget('zoomus://zoom.us/join?confno=123')).toBe('other');
      expect(classifyAuthTarget('mailto:noodle.d3v@gmail.com')).toBe('other');
      expect(classifyAuthTarget('https://github.com/duck-5/Noodle')).toBe('other');
      expect(classifyAuthTarget('not a url')).toBe('other');
    });

    it('preserves multi-year archive paths on TAU Moodle', () => {
      expect(extractMoodleInstanceBaseUrl('https://moodle.tau.ac.il/course/view.php?id=1')).toBe(
        'https://moodle.tau.ac.il'
      );
      expect(extractMoodleInstanceBaseUrl('https://moodle.tau.ac.il/2024/course/view.php?id=1')).toBe(
        'https://moodle.tau.ac.il/2024'
      );
      expect(extractMoodleInstanceBaseUrl('https://moodle.tau.ac.il/2025/my/')).toBe(
        'https://moodle.tau.ac.il/2025'
      );
      expect(extractMoodleInstanceBaseUrl('https://tau.cloud.panopto.eu/Panopto/Pages/Home.aspx')).toBe(
        'https://moodle.tau.ac.il'
      );
    });
  });

  describe('parseMoodleMobileTokenUrl', () => {
    it('extracts both wstoken and optional privatetoken cleanly', () => {
      const wstoken = 'a'.repeat(32);
      const priv = 'p'.repeat(32);
      const payload = btoaPure(`sitesig:::${wstoken}:::${priv}`);
      const parsed = parseMoodleMobileTokenUrl(`moodlemobile://token=${encodeURIComponent(payload)}`);
      expect(parsed).toEqual({
        siteSignature: 'sitesig',
        token: wstoken,
        privateToken: priv,
      });

      const payloadNoPriv = btoaPure(`sitesig:::${wstoken}`);
      expect(parseMoodleMobileTokenUrl(`moodleapp://token=${payloadNoPriv}`)).toEqual({
        siteSignature: 'sitesig',
        token: wstoken,
      });

      const fakeWebSession = btoaPure(`sig:::web_session_${'1'.repeat(32)}:::priv`);
      expect(parseMoodleMobileTokenUrl(`moodlemobile://token=${fakeWebSession}`)).toBeNull();
      expect(parseMoodleMobileTokenUrl('https://moodle.tau.ac.il/')).toBeNull();
    });
  });

  describe('touchMoodleWebSession', () => {
    it('touches session via core_session_touch when alive', async () => {
      const fetchMock = jest.fn<typeof fetch>(async () => ({
        ok: true,
        status: 200,
        url: 'https://moodle.tau.ac.il/lib/ajax/service.php',
        text: async () => JSON.stringify([{ error: false, data: true }]),
      } as unknown as Response));

      const res = await touchMoodleWebSession({
        baseUrl: 'https://moodle.tau.ac.il',
        sesskey: 'abc123',
        fetchFn: fetchMock,
      });
      expect(res).toEqual({ alive: true, sesskey: 'abc123', reason: 'touched' });
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it('falls back to /my/ when sesskey is missing and extracts fresh sesskey', async () => {
      const fetchMock = jest.fn<typeof fetch>(async () => ({
        ok: true,
        status: 200,
        url: 'https://moodle.tau.ac.il/my/',
        text: async () => '<html><script>M.cfg={"sesskey":"freshKey99"}</script></html>',
      } as unknown as Response));

      const res = await touchMoodleWebSession({
        sesskey: null,
        fetchFn: fetchMock,
      });
      expect(res).toEqual({ alive: true, sesskey: 'freshKey99', reason: 'dashboard_alive' });
    });

    it('detects expired session when /my/ redirects to nidp or /login/', async () => {
      const fetchMock = jest.fn<typeof fetch>(async () => ({
        ok: true,
        status: 200,
        url: 'https://nidp.tau.ac.il/nidp/saml2/sso?id=123',
        text: async () => '<form id="login"></form>',
      } as unknown as Response));

      const res = await touchMoodleWebSession({
        sesskey: 'stale',
        fetchFn: fetchMock,
      });
      // Notice: first call is service.php returning non-JSON HTML, second call is /my/ redirecting to nidp
      expect(res).toEqual({ alive: false, reason: 'expired' });
    });

    it('reports network_error on 5xx or rejected fetch without treating as expired', async () => {
      const fetchMock = jest.fn<typeof fetch>(async () => {
        throw new Error('ECONNRESET');
      });
      const res = await touchMoodleWebSession({ sesskey: 'k', fetchFn: fetchMock });
      expect(res).toEqual({ alive: false, reason: 'network_error' });
    });

    it('times out stalled requests via AbortController and respects caller AbortSignal', async () => {
      const stallingFetch = jest.fn<typeof fetch>((_url, init) => {
        if (init?.signal?.aborted) {
          return Promise.reject(new Error('Aborted'));
        }
        return new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            reject(new Error('Aborted'));
          });
        });
      });

      const timedOut = await touchMoodleWebSession({
        sesskey: 'k',
        fetchFn: stallingFetch,
        timeoutMs: 25,
      });
      expect(timedOut).toEqual({ alive: false, reason: 'network_error' });

      const callerController = new AbortController();
      callerController.abort();
      const aborted = await touchMoodleWebSession({
        sesskey: 'k',
        fetchFn: stallingFetch,
        timeoutMs: 10_000,
        signal: callerController.signal,
      });
      expect(aborted).toEqual({ alive: false, reason: 'network_error' });
    });
  });

  describe('Circuit breaker & backoff state', () => {
    it('locks out immediately on invalid_credentials and clears only on reset', () => {
      const base = createDefaultSessionKeepAliveState();
      expect(canAttemptAutoReauth(base, 1000)).toEqual({ allowed: true });

      const locked = recordAutoReauthFailure(base, 'invalid_credentials', 5000);
      expect(locked.credentialsInvalidatedAt).toBe(5000);
      expect(canAttemptAutoReauth(locked, 999_999_999)).toEqual({
        allowed: false,
        reason: 'credentials_invalidated',
      });

      const cleared = clearSessionCircuitBreaker(locked);
      expect(canAttemptAutoReauth(cleared, 999_999_999)).toEqual({ allowed: true });
    });

    it('applies bounded exponential backoff on transient failures and resets on success', () => {
      let state = createDefaultSessionKeepAliveState();
      state = recordAutoReauthFailure(state, 'network_timeout', 10_000);
      expect(state.consecutiveTransientFailures).toBe(1);
      expect(state.nextRetryAt).toBe(10_000 + 2 * 60 * 1000);
      expect(canAttemptAutoReauth(state, 10_000 + 60_000)).toEqual({
        allowed: false,
        reason: 'backoff_active',
      });

      const ok = recordAutoReauthSuccess(state, 'panopto', 10_000 + 3 * 60 * 1000);
      expect(ok.consecutiveTransientFailures).toBe(0);
      expect(ok.nextRetryAt).toBeNull();
      expect(ok.panoptoLastVerifiedAt).toBe(10_000 + 3 * 60 * 1000);
      expect(isSessionRecentlyVerified(ok.panoptoLastVerifiedAt, 5 * 60 * 1000, 10_000 + 4 * 60 * 1000)).toBe(
        true
      );
    });

    it('normalizes malformed persisted state safely', () => {
      expect(normalizeSessionKeepAliveState(null)).toEqual(createDefaultSessionKeepAliveState());
      const norm = normalizeSessionKeepAliveState({
        moodleLastVerifiedAt: 1234,
        panoptoLastVerifiedAt: 'bad',
        credentialsInvalidatedAt: -5,
        consecutiveTransientFailures: 2,
        lastErrorCategory: 'invalid_credentials',
      });
      expect(norm.moodleLastVerifiedAt).toBe(1234);
      expect(norm.panoptoLastVerifiedAt).toBeNull();
      expect(norm.credentialsInvalidatedAt).toBeNull();
      expect(norm.consecutiveTransientFailures).toBe(2);
      expect(norm.lastErrorCategory).toBe('invalid_credentials');
    });
  });

  describe('getAutoLoginKey(privateToken) & ensureMoodleWebSessionWithCreds callbacks', () => {
    it('forwards privatetoken when calling tool_mobile_get_autologin_key', async () => {
      const fetchMock = jest.fn<typeof fetch>(async (url, init) => {
        const target = `${String(url)} ${String(init?.body || '')}`;
        expect(target).toContain('wsfunction=tool_mobile_get_autologin_key');
        expect(target).toContain('privatetoken=secretPriv123');
        return {
          ok: true,
          status: 200,
          headers: new Headers(),
          json: async () => ({
            key: 'singleUseKey',
            autologinurl: 'https://moodle.tau.ac.il/admin/tool/mobile/autologin.php',
          }),
        } as unknown as Response;
      });

      const client = new MoodleClient('a'.repeat(32), undefined, {
        devMode: false,
        fetch: fetchMock,
        enableScraping: false,
      });
      const res = await client.getAutoLoginKey('secretPriv123');
      expect(res.key).toBe('singleUseKey');
    });

    it('invokes onInvalidCredentials in ensureMoodleWebSessionWithCreds when NIDP rejects credentials', async () => {
      const onInvalidCredentials = jest.fn();
      const jar = new CookieJar();
      let step = 0;
      const mockFetch = jest.fn<typeof fetch>(async (url) => {
        const u = String(url);
        step += 1;
        if (step === 1) {
          return {
            ok: true,
            status: 200,
            url: 'https://nidp.tau.ac.il/nidp/saml2/sso?sid=0',
            headers: new Headers(),
            text: async () => '<form action="https://nidp.tau.ac.il/nidp/saml2/sso?sid=1"><input name="x" value="1"></form>',
          } as unknown as Response;
        }
        if (u.includes('sid=1') && step <= 3) {
          return {
            ok: true,
            status: 200,
            url: u,
            headers: new Headers(),
            text: async () => '{}',
          } as unknown as Response;
        }
        return {
          ok: true,
          status: 200,
          url: u,
          headers: new Headers(),
          text: async () => JSON.stringify({ isError: true, errorCode: 'WRONG_USERNAME_OR_PASSWORD' }),
        } as unknown as Response;
      });

      const ok = await ensureMoodleWebSessionWithCreds(
        'https://moodle.tau.ac.il',
        { username: 'user', idNumber: '123456789', password: 'wrong' },
        jar,
        { fetch: mockFetch, onInvalidCredentials }
      );
      expect(ok).toBe(false);
      expect(onInvalidCredentials).toHaveBeenCalledTimes(1);
    });
  });
});
