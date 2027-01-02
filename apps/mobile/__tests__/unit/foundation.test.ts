import React from 'react';
import { Linking, Platform } from 'react-native';
import { render } from '@testing-library/react-native';

import {
  Colors,
  COURSE_COLOR_PALETTE,
  getEffectiveThemeName,
  getReadableTextColor,
  getThemeColors,
} from '@/constants/theme';
import { getLanguage, t, translate, translations } from '@/services/i18n';
import {
  AssignmentsIcon,
  CoffeeIcon,
  DashboardIcon,
  FlaskIcon,
  GradesIcon,
  RecordingsIcon,
  SettingsIcon,
  StarIcon,
  TourIcon,
} from '@/components/icons/NoodleIcons';
import {
  formatGracePeriodText,
  formatShortDate,
  formatTimeHM,
  getDueTextAndClass,
  getZoomLiveStatus,
} from '@/services/dateUtils';
import { normalizeMoodleUrl, openMoodleUrl } from '@/services/moodleLink';
import { generateMockCourseSyncData, MOCK_COURSE_ID } from '@/services/mockCourse';
import {
  clearUserTablesOnLogout,
  getAssignments,
  getCourseAnnouncements,
  getCourseFolders,
  getCourseLinks,
  getCourseSections,
  getCourseStaffMap,
  getFiles,
  getGradeSummaries,
  getMeetings,
  getPreference,
  getRecordings,
  getTrackedCourses,
  loadSyncResultFromDatabase,
  removePreference,
  saveSyncResultToDatabase,
  saveTrackedCourses,
  setPreference,
} from '@/services/database';
import {
  clearCredentials,
  getStoredCredentials,
  getStoredSesskey,
  getStoredToken,
  isValidIsraeliId,
  loginTauSso,
  logoutAndTeardownSession,
  renewTokenSilently,
  saveCredentials,
  saveSesskey,
  saveToken,
  tryExtractTokenFromUrl,
} from '@/services/auth';

const EMOJI_OR_SYMBOL_REGEX =
  /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2190}-\u{21FF}\uFE0F\u200D🎉📥↗🌐⭐🧪⏰📄📁]/u;

const originalFetch = globalThis.fetch;

describe('Mobile Foundation Slice (F1)', () => {
  afterEach(() => {
    globalThis.fetch = originalFetch;
    jest.useRealTimers();
    jest.restoreAllMocks();
    clearUserTablesOnLogout();
    removePreference('theme');
    removePreference('language');
    removePreference('theme_time_day_start');
    removePreference('theme_time_day_end');
  });

  describe('theme.ts', () => {
    it('defines Colors.coffee and preserves Colors.noodle / Colors.dark', () => {
      expect(Colors.noodle.background).toBe('#faf5eb');
      expect(Colors.dark.text).toBe('#f8fafc');
      expect(Colors.coffee).toEqual({
        text: '#fdf8f3',
        background: '#15100c',
        backgroundElement: '#221914',
        backgroundSelected: '#2e231c',
        textSecondary: '#d7c5b4',
        primary: '#e09f5a',
        onPrimary: '#1a120c',
        secondary: '#22c55e',
        onSecondary: '#0b2615',
        warning: '#fbbf24',
        onWarning: '#1a120c',
        danger: '#f87171',
        onDanger: '#1f0b0b',
        border: 'rgba(224, 159, 90, 0.24)',
        placeholder: '#9e8a78',
      });
      expect(COURSE_COLOR_PALETTE).toHaveLength(14);
      COURSE_COLOR_PALETTE.forEach((hex) => {
        expect(hex).toMatch(/^#[0-9a-f]{6}$/i);
      });
      expect(getReadableTextColor('#E2B86B')).toBe('#14100d');
      expect(getReadableTextColor('#14100d')).toBe('#ffffff');
    });

    it('switches time-based theme between noodle (day) and coffee (night)', () => {
      jest.useFakeTimers();

      // Noon -> day -> noodle
      jest.setSystemTime(new Date(2026, 10, 18, 12, 0, 0));
      expect(getEffectiveThemeName('time', 7, 17)).toBe('noodle');
      expect(getThemeColors('time', 7, 17)).toEqual(Colors.noodle);

      // 21:00 -> night -> coffee
      jest.setSystemTime(new Date(2026, 10, 18, 21, 0, 0));
      expect(getEffectiveThemeName('time', 7, 17)).toBe('coffee');
      expect(getThemeColors('time', 7, 17)).toEqual(Colors.coffee);

      // 05:00 -> night -> coffee
      jest.setSystemTime(new Date(2026, 10, 18, 5, 0, 0));
      expect(getEffectiveThemeName('time', 7, 17)).toBe('coffee');

      // System mode respects scheme
      expect(getEffectiveThemeName('system', 7, 17, 'dark')).toBe('dark');
      expect(getEffectiveThemeName('system', 7, 17, 'light')).toBe('light');
    });
  });

  describe('i18n.ts', () => {
    it('contains zero unicode emojis or arrow symbols across all he & en keys', () => {
      const heKeys = Object.keys(translations.he).sort();
      const enKeys = Object.keys(translations.en).sort();
      expect(heKeys).toEqual(enKeys);

      for (const key of enKeys) {
        const enVal = (translations.en as Record<string, string>)[key];
        const heVal = (translations.he as Record<string, string>)[key];
        expect(EMOJI_OR_SYMBOL_REGEX.test(enVal)).toBe(false);
        expect(EMOJI_OR_SYMBOL_REGEX.test(heVal)).toBe(false);
      }
    });

    it('interpolates parameters and resolves active language preference', () => {
      setPreference('language', 'en');
      expect(getLanguage()).toBe('en');
      expect(t('grace_period_tooltip', { date: '20/11/2026' })).toBe(
        'Late submission accepted until 20/11/2026'
      );
      expect(translate('grace_period_tooltip', { date: '20/11/2026' }, 'he')).toBe(
        'מטלות באיחור יתקבלו עד 20/11/2026'
      );
    });
  });

  describe('NoodleIcons.tsx', () => {
    it('renders monochrome SVG icons cleanly', () => {
      const { toJSON } = render(
        React.createElement(
          React.Fragment,
          null,
          React.createElement(DashboardIcon),
          React.createElement(AssignmentsIcon, { size: 18, color: '#c27044' }),
          React.createElement(RecordingsIcon),
          React.createElement(GradesIcon),
          React.createElement(SettingsIcon),
          React.createElement(CoffeeIcon),
          React.createElement(StarIcon),
          React.createElement(FlaskIcon),
          React.createElement(TourIcon)
        )
      );
      expect(toJSON()).toBeTruthy();
    });
  });

  describe('dateUtils.ts', () => {
    it('computes due text, classes, grace period, short date/time, and Zoom live status', () => {
      jest.useFakeTimers();
      const now = new Date('2026-11-18T12:00:00.000Z');
      jest.setSystemTime(now);

      const submitted = getDueTextAndClass(
        new Date(now.getTime() + 86400000).toISOString(),
        'en',
        7,
        3,
        false,
        'Submitted'
      );
      expect(submitted.badgeClass).toBe('badge-success');
      expect(submitted.deadlineText).toBe('Submitted');

      const urgent = getDueTextAndClass(
        new Date(now.getTime() + 2 * 86400000).toISOString(),
        'en',
        7,
        3
      );
      expect(urgent.badgeClass).toBe('badge-danger');
      expect(urgent.deadlineText).toBe('2 days');

      const overdue = getDueTextAndClass(
        new Date(now.getTime() - 3600000).toISOString(),
        'he'
      );
      expect(overdue.badgeClass).toBe('badge-danger');
      expect(overdue.deadlineText).toBe('עבר המועד!');

      // Zoom live status windows (-15m to +120m -> active)
      expect(getZoomLiveStatus(undefined)).toBe('permanent');
      expect(getZoomLiveStatus('')).toBe('permanent');
      expect(getZoomLiveStatus('invalid-date')).toBe('permanent');
      expect(getZoomLiveStatus(new Date(now.getTime() + 10 * 60000).toISOString())).toBe('active');
      expect(getZoomLiveStatus(new Date(now.getTime() - 60 * 60000).toISOString())).toBe('active');
      expect(getZoomLiveStatus(new Date(now.getTime() + 45 * 60000).toISOString())).toBe('upcoming');
      expect(getZoomLiveStatus(new Date(now.getTime() - 150 * 60000).toISOString())).toBe('past');

      // Grace period & date/time formatters
      const gpEn = formatGracePeriodText('2026-11-22T23:55:00.000Z', 'en');
      expect(gpEn).toContain('Late submission accepted until');
      const gpHe = formatGracePeriodText('2026-11-22T23:55:00.000Z', 'he');
      expect(gpHe).toContain('מטלות באיחור יתקבלו עד');

      expect(formatShortDate('2026-11-18T12:00:00.000Z', 'en')).not.toBe('');
      expect(formatTimeHM('2026-11-18T12:05:00.000Z', 'en')).toMatch(/^\d{2}:\d{2}$/);
      expect(formatShortDate(null, 'en')).toBe('');
    });
  });

  describe('moodleLink.ts', () => {
    it('normalizes relative Moodle paths and opens via Linking.openURL', async () => {
      const openSpy = jest.spyOn(Linking, 'openURL').mockResolvedValueOnce(true as any);
      expect(normalizeMoodleUrl('/mod/assign/view.php?id=42')).toBe(
        'https://moodle.tau.ac.il/mod/assign/view.php?id=42'
      );
      expect(normalizeMoodleUrl('mod/quiz/view.php?id=9', 'https://moodle.tau.ac.il/2025/')).toBe(
        'https://moodle.tau.ac.il/2025/mod/quiz/view.php?id=9'
      );
      await openMoodleUrl('/mod/assign/view.php?id=42');
      expect(openSpy).toHaveBeenCalledWith('https://moodle.tau.ac.il/mod/assign/view.php?id=42');
    });
  });

  describe('mockCourse.ts', () => {
    it('generates complete mock course sync data with zero emojis', () => {
      expect(MOCK_COURSE_ID).toBe(9999);

      for (const lang of ['he', 'en'] as const) {
        const data = generateMockCourseSyncData(lang);
        expect(data.courses?.[0]?.id).toBe(9999);
        expect(data.sections?.some((s) => s.level === 1 && s.isSubsectionModule)).toBe(true);
        expect((data.folders || []).length).toBeGreaterThanOrEqual(1);
        expect(data.assignments.some((a) => a.activityType === 'quiz' && Boolean(a.timeLimitSeconds))).toBe(true);
        expect(data.assignments.some((a) => a.isBonus)).toBe(true);
        expect(data.assignments.some((a) => a.isLateSubmissionBox)).toBe(true);
        expect(data.assignments.some((a) => Boolean(a.cutoffDate))).toBe(true);
        expect((data.recordings || []).length).toBeGreaterThanOrEqual(2);
        expect(data.gradeSummaries?.[MOCK_COURSE_ID]?.hasCourseTotal).toBe(true);
        expect(data.courseStaff?.[MOCK_COURSE_ID]?.length).toBeGreaterThanOrEqual(2);

        const serialized = JSON.stringify(data);
        expect(EMOJI_OR_SYMBOL_REGEX.test(serialized)).toBe(false);
      }
    });
  });

  describe('database.ts', () => {
    it('persists and loads full SyncResult roundtrip and preserves UI prefs on logout', () => {
      setPreference('theme', 'coffee');
      setPreference('language', 'en');
      setPreference('theme_time_day_start', '8');
      setPreference('theme_time_day_end', '19');
      setPreference('user_fullname', 'Test Student');

      const mockData = generateMockCourseSyncData('en');
      saveTrackedCourses([
        {
          moodle_id: MOCK_COURSE_ID,
          course_id: '0368216101',
          name: 'Data Structures',
          semester: 'SemesterB',
          year: '2026',
          color: '#8b5cf6',
          is_active: 1,
        },
      ]);
      saveSyncResultToDatabase(mockData);

      expect(getTrackedCourses()).toHaveLength(1);
      expect(getAssignments(MOCK_COURSE_ID)).toHaveLength(mockData.assignments.length);
      expect(getFiles(MOCK_COURSE_ID)).toHaveLength(mockData.files.length);
      expect(getMeetings(MOCK_COURSE_ID)).toHaveLength(mockData.meetings.length);
      expect(getCourseSections(MOCK_COURSE_ID)).toHaveLength(mockData.sections!.length);
      expect(getCourseFolders(MOCK_COURSE_ID)).toHaveLength(mockData.folders!.length);
      expect(getCourseLinks(MOCK_COURSE_ID)).toHaveLength(mockData.links!.length);
      expect(getCourseAnnouncements(MOCK_COURSE_ID)).toHaveLength(mockData.announcements!.length);
      expect(getRecordings(MOCK_COURSE_ID)).toHaveLength(mockData.recordings!.length);
      expect(getCourseStaffMap()[MOCK_COURSE_ID]).toHaveLength(2);
      expect(getGradeSummaries()[MOCK_COURSE_ID]?.courseTotalRaw).toBe(96);

      const loaded = loadSyncResultFromDatabase();
      expect(loaded.courses).toHaveLength(1);
      expect(loaded.assignments).toHaveLength(mockData.assignments.length);
      expect(loaded.recordings).toHaveLength(mockData.recordings!.length);
      expect(loaded.syncedAt).toBe(mockData.syncedAt);

      // Logout clears user tables & user prefs but keeps UI prefs
      clearUserTablesOnLogout();
      expect(getTrackedCourses(false)).toHaveLength(0);
      expect(getAssignments()).toHaveLength(0);
      expect(getRecordings()).toHaveLength(0);
      expect(getCourseStaffMap()).toEqual({});
      expect(getGradeSummaries()).toEqual({});
      expect(getPreference('user_fullname')).toBeNull();
      expect(getPreference('last_synced_at')).toBeNull();
      expect(getPreference('theme')).toBe('coffee');
      expect(getPreference('language')).toBe('en');
      expect(getPreference('theme_time_day_start')).toBe('8');
      expect(getPreference('theme_time_day_end')).toBe('19');
    });

    it('preserves migration flags on logout and does not duplicate Zoom meetings across partial/content-failed saves', () => {
      setPreference('migrated_zoom_unique_v2', '1');
      setPreference('migrated_assignments_v2', '1');

      saveTrackedCourses([{ moodle_id: 101, name: 'Algorithms', is_active: 1 }]);
      const baseMeeting = {
        courseId: 101,
        courseName: 'Algorithms',
        title: 'Lecture Zoom',
        meetingUrl: 'https://tau-ac-il.zoom.us/j/12345',
        sectionId: 1,
        sectionName: 'General',
      };

      // Partial save + repeated final save with a content error on the same course must not duplicate meetings
      saveSyncResultToDatabase({ meetings: [baseMeeting] }, { scope: 'all', activeCourseIds: [101] });
      saveSyncResultToDatabase(
        {
          meetings: [baseMeeting],
          errors: [{ context: 'Course 101 content', message: 'failed course 101' }],
          syncedAt: '2026-12-26T00:00:00.000Z',
        },
        { scope: 'all', activeCourseIds: [101], syncedCourseIds: [101] }
      );
      expect(getMeetings(101)).toHaveLength(1);

      clearUserTablesOnLogout();
      expect(getPreference('migrated_zoom_unique_v2')).toBe('1');
      expect(getPreference('migrated_assignments_v2')).toBe('1');
    });

    it('works safely when Platform.OS === "web"', () => {
      const originalOs = Platform.OS;
      Object.defineProperty(Platform, 'OS', { value: 'web', configurable: true });
      try {
        setPreference('theme', 'noodle');
        expect(getPreference('theme')).toBe('noodle');
      } finally {
        Object.defineProperty(Platform, 'OS', { value: originalOs, configurable: true });
      }
    });
  });

  describe('auth.ts', () => {
    it('validates Israeli ID numbers and extracts moodlemobile tokens', () => {
      expect(isValidIsraeliId('123456782')).toBe(true);
      expect(isValidIsraeliId('123456789')).toBe(false);

      const payload = btoa('sig:::abcdef0123456789abcdef0123456789');
      expect(tryExtractTokenFromUrl(`moodlemobile://token=${payload}`)).toBe(
        'abcdef0123456789abcdef0123456789'
      );
      expect(tryExtractTokenFromUrl('https://moodle.tau.ac.il/my/')).toBeNull();
    });

    it('stores credentials, tokens, and sesskeys cleanly in fallback mode', async () => {
      await saveCredentials('alice', '123456782', 'secret');
      await saveToken('abcdef0123456789abcdef0123456789');
      await saveSesskey('sess_xyz');

      expect(await getStoredCredentials()).toEqual({
        username: 'alice',
        idNumber: '123456782',
        password: 'secret',
      });
      expect(await getStoredToken()).toBe('abcdef0123456789abcdef0123456789');
      expect(await getStoredSesskey()).toBe('sess_xyz');

      await clearCredentials();
      expect(await getStoredCredentials()).toBeNull();
    });

    it('rejects with SSO_TOKEN_EXTRACTION_FAILED instead of returning web_session_*', async () => {
      (globalThis as any).fetch = jest.fn().mockResolvedValue({
        status: 200,
        ok: true,
        headers: new Headers(),
        text: async () => '<html><body>No SSO redirect</body></html>',
      });

      await expect(loginTauSso('alice', '123456782', 'secret')).rejects.toThrow(
        'SSO_TOKEN_EXTRACTION_FAILED'
      );
    });

    it('falls back to SAML + managetoken.php reset and rejects if no real 32+ char token exists', async () => {
      const realToken = 'fedcba9876543210fedcba9876543210';
      const createMockFetch = (withToken: boolean) => {
        let authed = false;
        return jest.fn().mockImplementation(async (url: string, init?: RequestInit) => {
          const u = String(url);
          const bodyStr = String(init?.body || '');
          if (u.includes('launch.php')) {
            return {
              status: 200,
              ok: true,
              headers: new Headers(),
              text: async () => '<html>No mobile scheme</html>',
            };
          }
          if (u.includes('login/index.php')) {
            return {
              status: 302,
              ok: false,
              headers: new Headers({ location: 'https://nidp.tau.ac.il/nidp/saml2/sso' }),
              text: async () => '',
            };
          }
          if (u.includes('nidp.tau.ac.il')) {
            if (bodyStr.includes('Ecom_User_ID')) {
              authed = true;
              return { status: 200, ok: true, headers: new Headers(), text: async () => '{"isError":false}' };
            }
            if (authed) {
              return {
                status: 200,
                ok: true,
                headers: new Headers(),
                text: async () =>
                  '<form action="https://moodle.tau.ac.il/auth/saml2/sp/saml2-acs.php">' +
                  '<input type="hidden" name="SAMLResponse" value="c2FtbA==" />' +
                  '<input type="hidden" name="RelayState" value="cmVsYXk=" />' +
                  '</form>',
              };
            }
            return {
              status: 200,
              ok: true,
              headers: new Headers(),
              text: async () =>
                '<form action="/nidp/saml2/sso?sid=0"><input type="hidden" name="option" value="credential" /></form>',
            };
          }
          if (u.includes('saml2-acs.php')) {
            return {
              status: 200,
              ok: true,
              headers: new Headers(),
              text: async () => '{"sesskey":"sess_abc123"}',
            };
          }
          if (u.includes('managetoken.php')) {
            if (init?.method === 'POST' && withToken) {
              return {
                status: 200,
                ok: true,
                headers: new Headers(),
                text: async () => `<div id="copytoclipboardtoken">${realToken}</div>`,
              };
            }
            if (init?.method === 'POST' && !withToken) {
              return {
                status: 200,
                ok: true,
                headers: new Headers(),
                text: async () => `<div id="copytoclipboardtoken">short</div>`,
              };
            }
            return {
              status: 200,
              ok: true,
              headers: new Headers(),
              text: async () =>
                '<table><tr><td>Moodle mobile web service</td><td><a href="?action=resetwstoken&amp;tokenid=77">Reset</a></td></tr></table>',
            };
          }
          return { status: 200, ok: true, headers: new Headers(), text: async () => '' };
        });
      };

      (globalThis as any).fetch = createMockFetch(false);
      await expect(loginTauSso('alice', '123456782', 'secret')).rejects.toThrow(
        'SSO_TOKEN_EXTRACTION_FAILED'
      );

      (globalThis as any).fetch = createMockFetch(true);
      const token = await loginTauSso('alice', '123456782', 'secret');
      expect(token).toBe(realToken);
      expect(await getStoredSesskey()).toBe('sess_abc123');
    });

    it('returns real 32+ char token when launch redirect succeeds and supports silent renewal', async () => {
      const realToken = '0123456789abcdef0123456789abcdef';
      const encoded = btoa(`sig:::${realToken}`);
      (globalThis as any).fetch = jest.fn().mockResolvedValue({
        status: 302,
        ok: false,
        headers: new Headers({ location: `moodlemobile://token=${encoded}` }),
        text: async () => '',
      });

      expect(await renewTokenSilently()).toBeNull();

      await saveCredentials('alice', '123456782', 'secret');
      const renewed = await renewTokenSilently();
      expect(renewed).toBe(realToken);
      expect(await getStoredToken()).toBe(realToken);
    });

    it('invalidates server sessions with cache-busting and clears local user state on logout', async () => {
      const fetchMock = jest.fn().mockResolvedValue(new Response('', { status: 200 }));
      (globalThis as any).fetch = fetchMock;

      setPreference('theme', 'coffee');
      setPreference('language', 'en');
      setPreference('user_fullname', 'Alice');
      await saveCredentials('alice', '123456782', 'secret');
      await saveToken('0123456789abcdef0123456789abcdef');
      await saveSesskey('sess_123');
      saveSyncResultToDatabase(generateMockCourseSyncData('en'));

      await logoutAndTeardownSession();

      expect(fetchMock).toHaveBeenCalledTimes(3);
      const calledUrls = fetchMock.mock.calls.map((c: any[]) => String(c[0]));
      expect(calledUrls.some((u) => u.startsWith('https://moodle.tau.ac.il/login/logout.php?sesskey=sess_123&_t='))).toBe(true);
      expect(calledUrls.some((u) => u.startsWith('https://nidp.tau.ac.il/nidp/app/logout?_t='))).toBe(true);
      expect(calledUrls.some((u) => u.startsWith('https://tau.cloud.panopto.eu/Panopto/Pages/Auth/Logout.aspx?_t='))).toBe(true);
      fetchMock.mock.calls.forEach((c: any[]) => {
        expect(c[1]).toMatchObject({ cache: 'no-store' });
      });

      expect(await getStoredToken()).toBeNull();
      expect(await getStoredCredentials()).toBeNull();
      expect(await getStoredSesskey()).toBeNull();
      expect(getAssignments()).toHaveLength(0);
      expect(getPreference('user_fullname')).toBeNull();
      expect(getPreference('theme')).toBe('coffee');
      expect(getPreference('language')).toBe('en');
    });

    it('rejects untrusted SAML init form action hosts and trips credential breaker on ACCOUNT_LOCKED / PASSWORD_EXPIRED', async () => {
      await saveCredentials('alice', '123456782', 'secret');
      (globalThis as any).fetch = jest.fn().mockImplementation(async (url: string) => {
        const u = String(url);
        if (u.includes('launch.php')) {
          return { status: 200, ok: true, headers: new Headers(), text: async () => '<html>No scheme</html>' };
        }
        if (u.includes('login/index.php')) {
          return {
            status: 302,
            ok: false,
            headers: new Headers({ location: 'https://nidp.tau.ac.il/nidp/saml2/sso' }),
            text: async () => '',
          };
        }
        if (u.includes('nidp.tau.ac.il')) {
          return {
            status: 200,
            ok: true,
            headers: new Headers(),
            text: async () =>
              '<form action="https://evil.example.com/steal?a=1&amp;b=2"><input type="hidden" name="option" value="credential" /></form>',
          };
        }
        return { status: 200, ok: true, headers: new Headers(), text: async () => '' };
      });

      await expect(loginTauSso('alice', '123456782', 'secret')).rejects.toThrow(
        'SSO_TOKEN_EXTRACTION_FAILED'
      );

      // Verify ACCOUNT_LOCKED trips credential breaker via SAML login
      (globalThis as any).fetch = jest.fn().mockImplementation(async (url: string, init?: RequestInit) => {
        const u = String(url);
        const bodyStr = String(init?.body || '');
        if (u.includes('launch.php')) {
          return { status: 200, ok: true, headers: new Headers(), text: async () => '<html>No scheme</html>' };
        }
        if (u.includes('login/index.php')) {
          return {
            status: 302,
            ok: false,
            headers: new Headers({ location: 'https://nidp.tau.ac.il/nidp/saml2/sso' }),
            text: async () => '',
          };
        }
        if (u.includes('nidp.tau.ac.il')) {
          if (bodyStr.includes('Ecom_User_ID')) {
            return {
              status: 200,
              ok: true,
              headers: new Headers(),
              text: async () => '{"isError":true,"errorCode":"ACCOUNT_LOCKED"}',
            };
          }
          return {
            status: 200,
            ok: true,
            headers: new Headers(),
            text: async () =>
              '<form action="/nidp/saml2/sso?sid=0&amp;step=1"><input type="hidden" name="option" value="credential" /></form>',
          };
        }
        return { status: 200, ok: true, headers: new Headers(), text: async () => '' };
      });

      await expect(loginTauSso('alice', '123456782', 'secret')).rejects.toThrow('ACCOUNT_LOCKED');
    });
  });

  describe('fileDownloadService.ts & googleTasks.ts hardening', () => {
    it('serves locally cached files without calling getStoredToken and clears cache cleanly', async () => {
      await jest.isolateModulesAsync(async () => {
        const originalOs = Platform.OS;
        Object.defineProperty(Platform, 'OS', { value: 'ios', configurable: true });
        try {
          const getStoredTokenMock = jest.fn(async () => {
            throw new Error('Should not require token for cached file');
          });
          const shareAsyncMock = jest.fn(async () => {});
          const deleteDirMock = jest.fn();

          jest.doMock('@/services/auth', () => ({
            getStoredToken: getStoredTokenMock,
            renewTokenSilently: jest.fn(async () => null),
          }));
          jest.doMock('expo-sharing', () => ({
            isAvailableAsync: jest.fn(async () => true),
            shareAsync: shareAsyncMock,
          }));
          jest.doMock('expo-file-system', () => {
            class MockDirectory {
              exists = true;
              create() {}
              delete = deleteDirMock;
            }
            class MockFile {
              exists = true;
              size = 2048;
              uri = 'file:///cache/noodle-files/hash/lecture.pdf';
            }
            return {
              Paths: { cache: 'file:///cache', document: 'file:///doc' },
              Directory: MockDirectory,
              File: MockFile,
              FileMode: { ReadOnly: 0, WriteOnly: 1 },
            };
          });
          jest.doMock('expo-file-system/legacy', () => ({}));

          // eslint-disable-next-line @typescript-eslint/no-require-imports
          const fds = require('@/services/fileDownloadService');
          const res = await fds.openMoodleFile({
            file_name: 'lecture.pdf',
            file_url: 'https://moodle.tau.ac.il/pluginfile.php/123/mod_resource/content/1/lecture.pdf',
          });
          expect(res.success).toBe(true);
          expect(getStoredTokenMock).not.toHaveBeenCalled();
          expect(shareAsyncMock).toHaveBeenCalledTimes(1);
          expect(fds.isFileCachedLocally('lecture.pdf', 'https://moodle.tau.ac.il/pluginfile.php/123/mod_resource/content/1/lecture.pdf')).toBe(true);

          await fds.clearFileDownloadCache();
          expect(deleteDirMock).toHaveBeenCalledTimes(1);
        } finally {
          Object.defineProperty(Platform, 'OS', { value: originalOs, configurable: true });
        }
      });
    });

    it('migrates google_tasks_client_secret to secure store, clears tokens on invalid_grant, and clears syncErrors on 401 retry', async () => {
      await jest.isolateModulesAsync(async () => {
        const originalOs = Platform.OS;
        Object.defineProperty(Platform, 'OS', { value: 'android', configurable: true });
        try {
          const prefs = new Map<string, string>([
            ['google_tasks_enabled', 'true'],
            ['google_tasks_client_secret', 'legacy-secret-123'],
          ]);
          const secureMap = new Map<string, string>([
            ['google_access_token', 'expired-access-tok'],
            ['google_refresh_token', 'refresh-tok-1'],
          ]);

          jest.doMock('@/services/database', () => ({
            getPreference: jest.fn((k: string) => (prefs.has(k) ? prefs.get(k)! : null)),
            setPreference: jest.fn((k: string, v: string) => prefs.set(k, v)),
            removePreference: jest.fn((k: string) => prefs.delete(k)),
            getDb: jest.fn(() => ({ getAllSync: () => [] })),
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
          jest.doMock('expo-web-browser', () => ({ openAuthSessionAsync: jest.fn() }));
          jest.doMock('expo-linking', () => ({ createURL: jest.fn(() => 'noodle://oauth2redirect') }));

          const getOrCreateTaskListMock = jest
            .fn()
            .mockImplementationOnce(async (_tok: string, _name: string, onErr: (e: string) => void) => {
              onErr('401 Unauthorized');
              throw new Error('401 Unauthorized');
            })
            .mockImplementationOnce(async () => 'list-id-1');
          const syncAssignmentsMock = jest.fn(async () => ({ syncedCount: 2, errors: [] }));

          jest.doMock('@tautracker/moodle-client', () => {
            const actual = jest.requireActual('@tautracker/moodle-client');
            return {
              ...actual,
              getOrCreateTaskList: getOrCreateTaskListMock,
              syncAssignmentsToGoogleTasks: syncAssignmentsMock,
            };
          });

          (globalThis as any).fetch = jest
            .fn()
            .mockResolvedValueOnce({
              ok: true,
              json: async () => ({ access_token: 'fresh-access-tok' }),
            })
            .mockResolvedValueOnce({
              ok: false,
              json: async () => ({ error: 'invalid_grant' }),
            });

          // eslint-disable-next-line @typescript-eslint/no-require-imports
          const gt = require('@/services/googleTasks');
          const res = await gt.performGoogleTasksSync([]);
          expect(res).toEqual({ success: true, message: 'Synced 2 tasks successfully.' });
          // Migrated secret from SQLite pref to SecureStore
          expect(secureMap.get('google_tasks_client_secret')).toBe('legacy-secret-123');
          expect(prefs.has('google_tasks_client_secret')).toBe(false);

          // invalid_grant clears stored Google tokens
          const failedRefresh = await gt.refreshGoogleAccessToken();
          expect(failedRefresh).toBeNull();
          expect(secureMap.has('google_access_token')).toBe(false);
          expect(secureMap.has('google_refresh_token')).toBe(false);
        } finally {
          Object.defineProperty(Platform, 'OS', { value: originalOs, configurable: true });
        }
      });
    });
  });

  describe('settingsSyncService.ts & backgroundSync.ts epoch guards', () => {
    it('snapshots and clears pendingDebounceResolvers before awaiting forced sync', async () => {
      const origWorkerId = process.env.JEST_WORKER_ID;
      delete process.env.JEST_WORKER_ID;
      try {
        await jest.isolateModulesAsync(async () => {
          jest.useFakeTimers();
          let authEpoch = 0;
          let resolveSync: ((val: any) => void) | null = null;
          let syncCallCount = 0;

          jest.doMock('@/services/database', () => ({
            getPreference: jest.fn(() => null),
            setPreference: jest.fn(),
            removePreference: jest.fn(),
            getTrackedCourses: jest.fn(() => []),
            saveTrackedCourses: jest.fn(),
          }));
          jest.doMock('@/services/auth', () => ({
            getAuthSessionEpoch: jest.fn(() => authEpoch),
            getStoredToken: jest.fn(async () => '0123456789abcdef0123456789abcdef'),
            getStoredSesskey: jest.fn(async () => 'sess_1'),
          }));
          jest.doMock('@tautracker/moodle-client', () => {
            const actual = jest.requireActual('@tautracker/moodle-client');
            return {
              ...actual,
              MoodleClient: jest.fn().mockImplementation(() => ({})),
              SettingsSyncManager: jest.fn().mockImplementation(() => ({
                sync: jest.fn(() => {
                  syncCallCount += 1;
                  if (syncCallCount === 1) {
                    return new Promise((resolve) => {
                      resolveSync = resolve;
                    });
                  }
                  return Promise.resolve({
                    trackedCourseIds: { value: [101], updatedAt: Date.now() },
                  });
                }),
              })),
            };
          });

          // eslint-disable-next-line @typescript-eslint/no-require-imports
          const settingsSync = require('@/services/settingsSyncService');

          // 1. Start a debounced sync in epoch 0, then trigger a forced sync
          const debouncedZero = settingsSync.performSettingsSync('tok_a');
          const forcedZero = settingsSync.performSettingsSync('tok_a', { force: true });
          for (let i = 0; i < 6; i++) {
            await Promise.resolve();
          }
          expect(syncCallCount).toBe(1);

          // 2. While forcedZero is awaiting, advance authEpoch and queue a new debounced sync in epoch 1
          authEpoch = 1;
          let debouncedOneSettled = false;
          const debouncedOne = settingsSync.performSettingsSync('tok_b').then((v: boolean) => {
            debouncedOneSettled = true;
            return v;
          });

          // Resolve epoch 0's forced sync (returning no tracked courses)
          resolveSync!({});
          expect(await forcedZero).toBe(false);
          expect(await debouncedZero).toBe(false);
          // Epoch 1's debounced promise must NOT have been wiped or prematurely resolved!
          expect(debouncedOneSettled).toBe(false);

          jest.advanceTimersByTime(600);
          expect(await debouncedOne).toBe(true);
        });
      } finally {
        if (origWorkerId !== undefined) {
          process.env.JEST_WORKER_ID = origWorkerId;
        }
        jest.useRealTimers();
      }
    });

    it('guards post-sync side effects and BACKGROUND_SYNC_TASK catch on authSessionEpoch', async () => {
      await jest.isolateModulesAsync(async () => {
        const originalOs = Platform.OS;
        Object.defineProperty(Platform, 'OS', { value: 'android', configurable: true });
        try {
          let authEpoch = 0;
          const prefs = new Map<string, string>();
          const scheduleDeadlinesMock = jest.fn(async () => {
            // Simulate logout right after deadline notification scheduling
            authEpoch += 1;
          });
          const notifyNewAssignmentsMock = jest.fn(async () => 0);
          const googleTasksSyncMock = jest.fn(async () => ({ success: true, message: '' }));
          let definedTaskFn: (() => Promise<number>) | null = null;
          let bgTrackedCoursesThrow = false;

          jest.doMock('expo-task-manager', () => ({
            isTaskDefined: jest.fn(() => false),
            defineTask: jest.fn((_name: string, fn: () => Promise<number>) => {
              definedTaskFn = fn;
            }),
          }));
          jest.doMock('expo-background-task', () => ({
            BackgroundTaskResult: { Success: 1, Failed: 2 },
          }));
          jest.doMock('expo-background-fetch', () => ({
            BackgroundFetchResult: { NewData: 1, NoData: 2, Failed: 3 },
          }));
          jest.doMock('@/services/database', () => ({
            getPreference: jest.fn((k: string) => (prefs.has(k) ? prefs.get(k)! : null)),
            setPreference: jest.fn((k: string, v: string) => prefs.set(k, v)),
            removePreference: jest.fn((k: string) => prefs.delete(k)),
            getTrackedCourses: jest.fn(() => {
              if (bgTrackedCoursesThrow) {
                authEpoch += 1;
                throw new Error('Sync cancelled due to account logout.');
              }
              return [{ moodle_id: 101, is_active: 1 }];
            }),
            getCourseStaffMap: jest.fn(() => ({})),
            getAssignments: jest.fn(() => []),
            saveSyncResultToDatabase: jest.fn(),
          }));
          jest.doMock('@/services/auth', () => ({
            getAuthSessionEpoch: jest.fn(() => authEpoch),
            getStoredToken: jest.fn(async () => '0123456789abcdef0123456789abcdef'),
            getStoredSesskey: jest.fn(async () => 'sess_1'),
            getStoredCredentials: jest.fn(async () => null),
            clearCredentials: jest.fn(async () => {}),
            saveSesskey: jest.fn(async () => {}),
            saveToken: jest.fn(async () => {}),
            renewTokenSilently: jest.fn(async () => null),
          }));
          jest.doMock('@/services/notifications', () => ({
            scheduleDeadlineNotifications: scheduleDeadlinesMock,
            notifyNewAssignments: notifyNewAssignmentsMock,
          }));
          jest.doMock('@/services/googleTasks', () => ({
            performGoogleTasksSync: googleTasksSyncMock,
          }));
          jest.doMock('@/services/settingsSyncService', () => {
            const actual = jest.requireActual('@/services/settingsSyncService');
            return {
              ...actual,
              getLocalSettingsSnapshot: () => ({
                ...actual.DEFAULT_MOBILE_SETTINGS,
                panoptoEnabled: false,
                googleTasksEnabled: true,
                trackedCourseIds: [101],
              }),
              performSettingsSync: jest.fn(async () => true),
            };
          });
          jest.doMock('@tautracker/moodle-client', () => {
            const actual = jest.requireActual('@tautracker/moodle-client');
            return {
              ...actual,
              runSync: jest.fn(async () => ({
                courses: [],
                sections: [],
                folders: [],
                links: [],
                announcements: [],
                gradeSummaries: {},
                assignments: [],
                files: [],
                meetings: [],
                recordings: [],
                errors: [],
                syncedAt: new Date().toISOString(),
              })),
            };
          });

          // eslint-disable-next-line @typescript-eslint/no-require-imports
          jest.dontMock('@/services/backgroundSync');
          const bgSync = require('@/services/backgroundSync');
          await bgSync.triggerForegroundSync(undefined, undefined, 'all', {
            awaitPostSyncSideEffects: true,
          });

          expect(scheduleDeadlinesMock).toHaveBeenCalledTimes(1);
          // Session became stale during scheduleDeadlinesMock -> subsequent side effects skipped
          expect(notifyNewAssignmentsMock).not.toHaveBeenCalled();
          expect(googleTasksSyncMock).not.toHaveBeenCalled();

          // Verify BACKGROUND_SYNC_TASK catch skips writing LAST_BG_SYNC_STATUS_PREF when authEpoch changed
          expect(definedTaskFn).toBeTruthy();
          bgTrackedCoursesThrow = true;
          prefs.delete('last_background_sync_status');
          const taskRes = await definedTaskFn!();
          expect(taskRes).toBe(1);
          expect(prefs.has('last_background_sync_status')).toBe(false);
        } finally {
          Object.defineProperty(Platform, 'OS', { value: originalOs, configurable: true });
        }
      });
    });

    it('triggerForegroundSync does not coalesce onto a pre-logout promise after invalidateActiveSyncSession', async () => {
      await jest.isolateModulesAsync(async () => {
        const originalOs = Platform.OS;
        Object.defineProperty(Platform, 'OS', { value: 'web', configurable: true });
        try {
          let releaseFirstSync!: () => void;
          let markFirstSyncStarted!: () => void;
          const firstSyncStarted = new Promise<void>((r) => {
            markFirstSyncStarted = r;
          });
          let callCount = 0;

          jest.doMock('@/services/database', () => ({
            getAssignments: jest.fn(() => []),
            getCourseStaffMap: jest.fn(() => ({})),
            getPreference: jest.fn(() => null),
            getTrackedCourses: jest.fn(() => [101]),
            removePreference: jest.fn(),
            saveSyncResultToDatabase: jest.fn(),
            setPreference: jest.fn(),
          }));
          jest.doMock('@/services/auth', () => ({
            getAuthSessionEpoch: () => 1,
            getMoodleToken: jest.fn(async () => 'a'.repeat(32)),
            getStoredCredentials: jest.fn(async () => null),
            getStoredSesskey: jest.fn(async () => null),
            getStoredToken: jest.fn(async () => 'a'.repeat(32)),
            clearCredentials: jest.fn(async () => {}),
            saveSesskey: jest.fn(async () => {}),
            saveToken: jest.fn(async () => {}),
            renewTokenSilently: jest.fn(async () => null),
          }));
          jest.doMock('@/services/settingsSyncService', () => {
            const actual = jest.requireActual('@/services/settingsSyncService');
            return {
              ...actual,
              getLocalSettingsSnapshot: () => ({
                ...actual.DEFAULT_MOBILE_SETTINGS,
                panoptoEnabled: false,
                trackedCourseIds: [101],
              }),
              performSettingsSync: jest.fn(async () => true),
            };
          });
          jest.doMock('@tautracker/moodle-client', () => {
            const actual = jest.requireActual('@tautracker/moodle-client');
            return {
              ...actual,
              runSync: jest.fn(async () => {
                callCount += 1;
                if (callCount === 1) {
                  markFirstSyncStarted();
                  await new Promise<void>((r) => {
                    releaseFirstSync = r;
                  });
                }
                return {
                  courses: [],
                  sections: [],
                  folders: [],
                  links: [],
                  announcements: [],
                  gradeSummaries: {},
                  assignments: [],
                  files: [],
                  meetings: [],
                  recordings: [],
                  errors: [],
                  syncedAt: new Date().toISOString(),
                };
              }),
            };
          });

          // eslint-disable-next-line @typescript-eslint/no-require-imports
          jest.dontMock('@/services/backgroundSync');
          const bgSync = require('@/services/backgroundSync');
          const p1 = bgSync.triggerForegroundSync(undefined, undefined, 'all');
          await firstSyncStarted;
          bgSync.invalidateActiveSyncSession();

          const p2 = bgSync.triggerForegroundSync(undefined, undefined, 'all');
          releaseFirstSync!();
          await expect(p1).rejects.toThrow('Sync cancelled');
          await expect(p2).resolves.toMatchObject({ errors: [] });
          expect(callCount).toBe(2);
        } finally {
          Object.defineProperty(Platform, 'OS', { value: originalOs, configurable: true });
        }
      });
    });

    it('settingsSyncService preserves pendingFollowUpPush for a newer epoch when a stale epoch finishes', async () => {
      await jest.isolateModulesAsync(async () => {
        let authEpoch = 1;
        let syncCall = 0;
        let markSync1Started!: () => void;
        let markSync2Started!: () => void;
        let markSync3Started!: () => void;
        const sync1Started = new Promise<void>((r) => {
          markSync1Started = r;
        });
        const sync2Started = new Promise<void>((r) => {
          markSync2Started = r;
        });
        const sync3Started = new Promise<void>((r) => {
          markSync3Started = r;
        });
        let resolveSync1!: (v: Record<string, unknown>) => void;
        let resolveSync2!: (v: Record<string, unknown>) => void;

        jest.dontMock('@/services/settingsSyncService');

        jest.doMock('@/services/database', () => ({
          getAllPreferences: jest.fn(() => ({})),
          getPreference: jest.fn(() => null),
          runInTransaction: jest.fn((fn: () => void) => fn()),
          setPreference: jest.fn(),
          removePreference: jest.fn(),
          getTrackedCourses: jest.fn(() => []),
          saveTrackedCourses: jest.fn(),
          setTrackedCourses: jest.fn(),
          getCourseStaffMap: jest.fn(() => ({})),
          setCourseStaff: jest.fn(),
        }));
        jest.doMock('@/services/auth', () => ({
          getAuthSessionEpoch: () => authEpoch,
          getStoredToken: jest.fn(async () => 'a'.repeat(32)),
          getStoredSesskey: jest.fn(async () => 'sk'),
        }));
        jest.doMock('@tautracker/moodle-client', () => {
          const actual = jest.requireActual('@tautracker/moodle-client');
          return {
            ...actual,
            SettingsSyncManager: jest.fn().mockImplementation(() => ({
              sync: jest.fn(() => {
                syncCall += 1;
                if (syncCall === 1) {
                  markSync1Started();
                  return new Promise((r) => {
                    resolveSync1 = r;
                  });
                }
                if (syncCall === 2) {
                  markSync2Started();
                  return new Promise((r) => {
                    resolveSync2 = r;
                  });
                }
                markSync3Started();
                return Promise.resolve({});
              }),
            })),
          };
        });

        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const settingsSync = require('@/services/settingsSyncService');
        const p1 = settingsSync.performSettingsSync('a'.repeat(32), { force: true });
        await sync1Started;

        // Logout + new login while epoch 1 sync is still in flight
        authEpoch = 2;
        const p2 = settingsSync.performSettingsSync('a'.repeat(32), { force: true });
        await sync2Started;
        // Queue a follow-up push in epoch 2
        const p2FollowUp = settingsSync.performSettingsSync('a'.repeat(32), { pushLocal: true });

        // Stale epoch 1 finishes first: must NOT wipe epoch 2's pendingFollowUpPush
        resolveSync1({});
        await p1;

        // Epoch 2 finishes: must trigger the queued follow-up sync (syncCall === 3)
        resolveSync2({});
        await Promise.all([p2, p2FollowUp]);
        await sync3Started;
        expect(syncCall).toBe(3);
      });
    });
  });
});
