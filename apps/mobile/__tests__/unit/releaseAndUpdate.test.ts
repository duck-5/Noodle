import { Linking } from 'react-native';
import {
  clearUserTablesOnLogout,
  removePreference,
} from '@/services/database';
import {
  checkMobileAppUpdate,
  clearDismissedUpdateVersion,
  compareVersions,
  dismissUpdateVersion,
  getDismissedUpdateVersion,
  getInstalledAppVersion,
  GITHUB_RELEASES_PAGE_URL,
  normalizeVersion,
  openUpdateDownloadUrl,
  parseGitHubReleasePayload,
  shouldAutoCheckForApkUpdates,
} from '@/services/updateChecker';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const fs = require('fs');
// eslint-disable-next-line @typescript-eslint/no-require-imports
const path = require('path');
// eslint-disable-next-line @typescript-eslint/no-require-imports
const withNoodleNative = require('../../plugins/withNoodleNative');

describe('D6 (#62): Android Release Signing Plugin, Native Bridge Contract & APK Update Checker', () => {
  afterEach(() => {
    jest.restoreAllMocks();
    clearUserTablesOnLogout();
    removePreference('mobile_update_check_cache_v1');
    clearDismissedUpdateVersion();
  });

  describe('withNoodleNative Expo config plugin helpers', () => {
    it('computes strictly monotonic Android versionCode from semver, prerelease, and 4-segment tags', () => {
      const { computeAndroidVersionCode } = withNoodleNative;
      expect(computeAndroidVersionCode('1.0.0')).toBe(10000090);
      expect(computeAndroidVersionCode('4.1.0')).toBe(40100090);
      expect(computeAndroidVersionCode('v4.1.0')).toBe(40100090);
      expect(computeAndroidVersionCode('4.1.1')).toBe(40101090);
      expect(computeAndroidVersionCode('4.2.0')).toBe(40200090);
      expect(computeAndroidVersionCode('4.10.3')).toBe(41003090);
      expect(computeAndroidVersionCode('5.0.0')).toBe(50000090);
      expect(computeAndroidVersionCode('4.3.1')).toBe(40301090);
      expect(computeAndroidVersionCode('4.3.1.1')).toBe(40301190);
      expect(computeAndroidVersionCode('4.3.1-alpha')).toBe(40301001);
      expect(computeAndroidVersionCode('4.3.1-alpha.0')).toBe(40301002);
      expect(computeAndroidVersionCode('4.3.1-alpha.1')).toBe(40301003);
      expect(computeAndroidVersionCode('4.3.1-beta')).toBe(40301030);
      expect(computeAndroidVersionCode('4.3.1-beta.0')).toBe(40301031);
      expect(computeAndroidVersionCode('4.3.1-beta.1')).toBe(40301032);
      expect(computeAndroidVersionCode('4.3.1-rc')).toBe(40301070);
      expect(computeAndroidVersionCode('4.3.1-rc.0')).toBe(40301071);
      expect(computeAndroidVersionCode('4.3.1-rc.1')).toBe(40301072);
      expect(computeAndroidVersionCode('4.3.1.1-beta.1')).toBe(40301132);
      expect(computeAndroidVersionCode('4.3.2-alpha')).toBe(40302001);

      const sequence = [
        '1.0.0',
        '4.0.0',
        '4.0.2',
        '4.1.0',
        '4.1.1',
        '4.2.0',
        '4.3.1-alpha',
        '4.3.1-alpha.0',
        '4.3.1-alpha.1',
        '4.3.1-alpha.2',
        '4.3.1-beta',
        '4.3.1-beta.0',
        '4.3.1-beta.1',
        '4.3.1-beta.2',
        '4.3.1-rc',
        '4.3.1-rc.0',
        '4.3.1-rc.1',
        '4.3.1',
        '4.3.1.1-beta.1',
        '4.3.1.1',
        '4.3.2-alpha',
        '4.3.2-alpha.1',
        '5.0.0',
      ];
      for (let i = 1; i < sequence.length; i++) {
        expect(computeAndroidVersionCode(sequence[i])).toBeGreaterThan(
          computeAndroidVersionCode(sequence[i - 1])
        );
      }
    });

    it('patches MainApplication.kt and app/build.gradle idempotently with release signing & OkHttp', () => {
      const sampleMainApp = `package com.noodle.tau
class MainApplication : Application(), ReactApplication {
  override val reactHost: ReactHost by lazy {
    ExpoReactHostFactory.getDefaultReactHost(
      context = applicationContext,
      packageList =
        PackageList(this).packages.apply {
          // Custom packages
        }
    )
  }
}`;
      const patchedMainOnce = withNoodleNative.patchMainApplicationSource(sampleMainApp);
      expect(patchedMainOnce).toContain('add(NoodleNativePackage())');
      const patchedMainTwice = withNoodleNative.patchMainApplicationSource(patchedMainOnce);
      expect(patchedMainTwice).toBe(patchedMainOnce);

      const sampleBuildGradle = `android {
    defaultConfig {
        applicationId 'com.noodle.tau'
        versionCode 1
        versionName "1.0.0"
    }
    signingConfigs {
        debug {
            storeFile file('debug.keystore')
        }
    }
    buildTypes {
        release {
            signingConfig signingConfigs.debug
        }
    }
}
dependencies {
    implementation("com.facebook.react:react-android")
}`;
      const patchedGradleOnce = withNoodleNative.patchAppBuildGradleSource(
        sampleBuildGradle,
        '4.2.1',
        40201
      );
      expect(patchedGradleOnce).toContain('versionCode 40201');
      expect(patchedGradleOnce).toContain('versionName "4.2.1"');
      expect(patchedGradleOnce).toContain('NOODLE_UPLOAD_STORE_FILE');
      expect(patchedGradleOnce).toContain('ANDROID_KEYSTORE_PASSWORD');
      expect(patchedGradleOnce).toContain('ANDROID_KEY_ALIAS');
      expect(patchedGradleOnce).toContain('ANDROID_KEY_PASSWORD');
      expect(patchedGradleOnce).toContain('NOODLE_REQUIRE_RELEASE_SIGNING');
      expect(patchedGradleOnce).toContain('enableV1Signing true');
      expect(patchedGradleOnce).toContain('enableV2Signing true');
      expect(patchedGradleOnce).toContain('enableV3Signing true');
      expect(patchedGradleOnce).toContain('com.squareup.okhttp3:okhttp');

      const patchedGradleTwice = withNoodleNative.patchAppBuildGradleSource(
        patchedGradleOnce,
        '4.2.1',
        40201
      );
      expect(patchedGradleTwice).toBe(patchedGradleOnce);
    });

    it('tracks NoodleNativeModule.kt & NoodleNativePackage.kt with all 7 nativeBridge @ReactMethod contracts', () => {
      const mobileRoot = path.resolve(
        (globalThis as any).process?.cwd?.() || '.'
      );
      const moduleKtPath = path.join(
        mobileRoot,
        'native',
        'android',
        'com',
        'noodle',
        'tau',
        'NoodleNativeModule.kt'
      );
      const packageKtPath = path.join(
        mobileRoot,
        'native',
        'android',
        'com',
        'noodle',
        'tau',
        'NoodleNativePackage.kt'
      );

      expect(fs.existsSync(moduleKtPath)).toBe(true);
      expect(fs.existsSync(packageKtPath)).toBe(true);

      const moduleKt = fs.readFileSync(moduleKtPath, 'utf8');
      const packageKt = fs.readFileSync(packageKtPath, 'utf8');

      expect(moduleKt).toContain('const val NAME = "NoodleNative"');
      const expectedMethods = [
        'fun openContentUri(',
        'fun saveToMediaStoreDownloads(',
        'fun saveFileWithSystemExplorer(',
        'fun flushCookies(',
        'fun clearAllCookies(',
        'fun hasPanoptoAuthCookie(',
        'fun ensurePanoptoSso(',
        'fun fetchMoodleMobileTokenViaLaunch(',
      ];
      for (const sig of expectedMethods) {
        expect(moduleKt).toContain(sig);
      }

      // Verify JS error code contracts & security guards
      expect(moduleKt).toContain('"NO_ACTIVITY"');
      expect(moduleKt).toContain('"API_BELOW_Q"');
      expect(moduleKt).toContain('"ACTIVITY_NOT_FOUND"');
      expect(moduleKt).toContain('"INVALID_CREDENTIALS"');
      expect(moduleKt).toContain('"PANOPTO_SSO_FAILED"');
      expect(moduleKt).toContain('"TOKEN_LAUNCH_FAILED"');
      expect(moduleKt).toContain('nidp.tau.ac.il');
      expect(moduleKt).toContain('@TargetApi(Build.VERSION_CODES.Q)');
      expect(moduleKt).toContain('val nextReq: Request = client.newCall(currentReq).execute().use');
      expect(moduleKt).toContain('synchronized(ssoAuthLock)');
      expect(moduleKt).toContain('cookieClearEpoch');
      expect(moduleKt).toContain('mergedByName.putIfAbsent(cName, built)');
      expect(moduleKt).toContain('if (err.code == "INVALID_CREDENTIALS")');
      expect(packageKt).toContain('class NoodleNativePackage : BaseReactPackage()');
    });

    it('ensures every .png asset in apps/mobile/assets has a genuine PNG header for Android AAPT2 compilation', () => {
      const mobileRoot = path.resolve(
        (globalThis as any).process?.cwd?.() || '.'
      );
      const assetsDir = path.join(mobileRoot, 'assets');
      const pngMagic = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

      const collectPngs = (dir: string): string[] => {
        const out: string[] = [];
        for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
          const full = path.join(dir, entry.name);
          if (entry.isDirectory()) {
            out.push(...collectPngs(full));
          } else if (entry.name.toLowerCase().endsWith('.png')) {
            out.push(full);
          }
        }
        return out;
      };

      const pngFiles = collectPngs(assetsDir);
      expect(pngFiles.length).toBeGreaterThan(0);
      for (const pngPath of pngFiles) {
        const header = fs.readFileSync(pngPath).subarray(0, 8);
        expect(Array.from(header)).toEqual(pngMagic);
      }
    });
  });

  describe('updateChecker.ts GitHub Releases APK update check', () => {
    it('disables automatic startup APK update checks while Google Play is primary', () => {
      expect(shouldAutoCheckForApkUpdates()).toBe(false);
    });

    it('normalizes and compares semver strings accurately', () => {
      expect(normalizeVersion('v4.1.0')).toBe('4.1.0');
      expect(normalizeVersion('4.2.1')).toBe('4.2.1');
      expect(normalizeVersion('v4.1.0-beta.1')).toBeNull();
      expect(compareVersions('4.2.0', '4.1.9')).toBe(1);
      expect(compareVersions('v4.1.0', '4.1.0')).toBe(0);
      expect(compareVersions('4.1.0', '4.1.1')).toBe(-1);
      expect(getInstalledAppVersion()).toMatch(/^\d+\.\d+\.\d+/);
    });

    it('parses GitHub Releases JSON, prefers noodle-v*-android.apk, and rejects drafts/prereleases/untrusted URLs', () => {
      expect(
        parseGitHubReleasePayload({
          tag_name: 'v4.2.0',
          draft: true,
          assets: [],
        })
      ).toBeNull();

      expect(
        parseGitHubReleasePayload({
          tag_name: 'v4.2.0',
          prerelease: true,
          assets: [],
        })
      ).toBeNull();

      const validRelease = parseGitHubReleasePayload({
        tag_name: 'v4.2.0',
        draft: false,
        prerelease: false,
        html_url: 'https://github.com/duck-5/Noodle/releases/tag/v4.2.0',
        assets: [
          {
            name: 'noodle-v4.2.0-chrome.zip',
            browser_download_url:
              'https://github.com/duck-5/Noodle/releases/download/v4.2.0/noodle-v4.2.0-chrome.zip',
          },
          {
            name: 'evil.apk',
            browser_download_url: 'https://evil.example.com/evil.apk',
          },
          {
            name: 'noodle-v4.2.0-android.apk',
            browser_download_url:
              'https://github.com/duck-5/Noodle/releases/download/v4.2.0/noodle-v4.2.0-android.apk',
          },
        ],
      });

      expect(validRelease).toEqual({
        latestVersion: '4.2.0',
        apkDownloadUrl:
          'https://github.com/duck-5/Noodle/releases/download/v4.2.0/noodle-v4.2.0-android.apk',
        releasePageUrl: 'https://github.com/duck-5/Noodle/releases/tag/v4.2.0',
        hasApkAsset: true,
      });
    });

    it('caches update check for 6h, requires APK asset by default, and enforces GitHub URL safety on open', async () => {
      const apkUrl =
        'https://github.com/duck-5/Noodle/releases/download/v4.2.0/noodle-v4.2.0-android.apk';
      const mockFetch = jest.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({
          tag_name: 'v4.2.0',
          html_url: 'https://github.com/duck-5/Noodle/releases/tag/v4.2.0',
          assets: [{ name: 'noodle-v4.2.0-android.apk', browser_download_url: apkUrl }],
        }),
      });

      const first = await checkMobileAppUpdate({
        currentVersion: '4.1.0',
        now: 1_000_000,
        fetchFn: mockFetch,
      });
      expect(first.updateAvailable).toBe(true);
      expect(first.latestVersion).toBe('4.2.0');
      expect(first.downloadUrl).toBe(apkUrl);
      expect(mockFetch).toHaveBeenCalledTimes(1);

      // Within 6h TTL -> served from SQLite cache without network call
      const cached = await checkMobileAppUpdate({
        currentVersion: '4.1.0',
        now: 1_000_000 + 60_000,
        fetchFn: mockFetch,
      });
      expect(cached.updateAvailable).toBe(true);
      expect(mockFetch).toHaveBeenCalledTimes(1);

      // Extension-only release without an .apk asset does not prompt Android auto-update
      const extOnlyFetch = jest.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({
          tag_name: 'v4.3.0',
          html_url: 'https://github.com/duck-5/Noodle/releases/tag/v4.3.0',
          assets: [
            {
              name: 'noodle-v4.3.0-chrome.zip',
              browser_download_url:
                'https://github.com/duck-5/Noodle/releases/download/v4.3.0/noodle-v4.3.0-chrome.zip',
            },
          ],
        }),
      });
      const extOnly = await checkMobileAppUpdate({
        currentVersion: '4.1.0',
        force: true,
        fetchFn: extOnlyFetch,
      });
      expect(extOnly.hasApkAsset).toBe(false);
      expect(extOnly.updateAvailable).toBe(false);

      // Dismissal persistence
      expect(getDismissedUpdateVersion()).toBeNull();
      dismissUpdateVersion('v4.2.0');
      expect(getDismissedUpdateVersion()).toBe('4.2.0');
      clearDismissedUpdateVersion();
      expect(getDismissedUpdateVersion()).toBeNull();

      // Safe URL opening
      const openSpy = jest.spyOn(Linking, 'openURL').mockResolvedValue(true as any);
      await openUpdateDownloadUrl(apkUrl);
      expect(openSpy).toHaveBeenLastCalledWith(apkUrl);

      await openUpdateDownloadUrl('https://malicious.example.com/fake.apk');
      expect(openSpy).toHaveBeenLastCalledWith(GITHUB_RELEASES_PAGE_URL);
    });
  });
});
