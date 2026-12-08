import { Linking, Platform } from 'react-native';
import { getPreference, removePreference, setPreference } from './database';

export const GITHUB_LATEST_RELEASE_API =
  'https://api.github.com/repos/duck-5/Noodle/releases/latest';
export const GITHUB_RELEASES_PAGE_URL =
  'https://github.com/duck-5/Noodle/releases/latest';

export const VERSION_CHECK_CACHE_TTL_MS = 6 * 60 * 60 * 1000; // 6 hours
export const VERSION_CHECK_TIMEOUT_MS = 7000;

const UPDATE_CHECK_CACHE_PREF = 'mobile_update_check_cache_v1';
const DISMISSED_UPDATE_PREF = 'dismissed_update_version';
const FALLBACK_APP_VERSION = '4.2.2';

export type FetchLike = (
  input: string,
  init?: RequestInit
) => Promise<{
  ok: boolean;
  status: number;
  json: () => Promise<unknown>;
}>;

export interface ParsedGitHubRelease {
  latestVersion: string;
  apkDownloadUrl: string | null;
  releasePageUrl: string;
  hasApkAsset: boolean;
}

export interface MobileUpdateCheckResult {
  currentVersion: string;
  latestVersion: string | null;
  updateAvailable: boolean;
  hasApkAsset: boolean;
  downloadUrl: string;
  releasePageUrl: string;
  checkedAt: number;
  checkedForVersion: string;
}

const isJestEnv =
  typeof process !== 'undefined' && Boolean(process.env?.JEST_WORKER_ID);

export function shouldAutoCheckForApkUpdates(): boolean {
  return Platform.OS === 'android' && !isJestEnv;
}

/**
 * Extracts a normalized dotted numeric version string (e.g. "4.1.0") from inputs like "v4.1.0".
 */
export function normalizeVersion(raw: string | null | undefined): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim().replace(/^v/i, '');
  const match = trimmed.match(/^(\d+(?:\.\d+)*)$/);
  return match ? match[1] : null;
}

/**
 * Compares two dotted numeric version strings segment by segment.
 * Returns > 0 when a > b, < 0 when a < b, and 0 when numerically equal.
 */
export function compareVersions(a: string, b: string): number {
  const normA = normalizeVersion(a);
  const normB = normalizeVersion(b);
  if (!normA && !normB) return 0;
  if (!normA) return -1;
  if (!normB) return 1;

  const partsA = normA.split('.').map((n) => parseInt(n, 10));
  const partsB = normB.split('.').map((n) => parseInt(n, 10));
  const len = Math.max(partsA.length, partsB.length);

  for (let i = 0; i < len; i++) {
    const numA = partsA[i] ?? 0;
    const numB = partsB[i] ?? 0;
    if (numA > numB) return 1;
    if (numA < numB) return -1;
  }
  return 0;
}

export function getInstalledAppVersion(): string {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const ConstantsMod = require('expo-constants');
    const Constants = ConstantsMod?.default || ConstantsMod;
    const fromExpoConfig = normalizeVersion(Constants?.expoConfig?.version);
    if (fromExpoConfig) return fromExpoConfig;
    const fromManifest2 = normalizeVersion(
      Constants?.manifest2?.extra?.expoClient?.version
    );
    if (fromManifest2) return fromManifest2;
  } catch {
    // Fall back to app.json
  }

  try {
    const appJson = require('../../app.json');
    const fromAppJson = normalizeVersion(appJson?.expo?.version);
    if (fromAppJson) return fromAppJson;
  } catch {
    // Fall back to constant
  }

  return FALLBACK_APP_VERSION;
}

function isAllowedGitHubUrl(rawUrl: unknown): rawUrl is string {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) return false;
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    if (host === 'github.com') {
      return parsed.pathname.toLowerCase().startsWith('/duck-5/noodle/');
    }
    return host === 'objects.githubusercontent.com';
  } catch {
    return false;
  }
}

export function parseGitHubReleasePayload(payload: unknown): ParsedGitHubRelease | null {
  if (!payload || typeof payload !== 'object') return null;
  const record = payload as {
    tag_name?: unknown;
    name?: unknown;
    draft?: unknown;
    prerelease?: unknown;
    html_url?: unknown;
    assets?: unknown;
  };

  if (record.draft === true || record.prerelease === true) {
    return null;
  }

  const latestVersion =
    normalizeVersion(typeof record.tag_name === 'string' ? record.tag_name : null) ||
    normalizeVersion(typeof record.name === 'string' ? record.name : null);
  if (!latestVersion) {
    return null;
  }

  const releasePageUrl = isAllowedGitHubUrl(record.html_url)
    ? record.html_url.trim()
    : GITHUB_RELEASES_PAGE_URL;

  let preferredApkUrl: string | null = null;
  let fallbackApkUrl: string | null = null;

  if (Array.isArray(record.assets)) {
    for (const item of record.assets) {
      if (!item || typeof item !== 'object') continue;
      const asset = item as { name?: unknown; browser_download_url?: unknown };
      const assetName = typeof asset.name === 'string' ? asset.name.trim() : '';
      const assetUrl = asset.browser_download_url;
      if (!assetName.toLowerCase().endsWith('.apk') || !isAllowedGitHubUrl(assetUrl)) {
        continue;
      }
      if (/^noodle-v.*-android\.apk$/i.test(assetName)) {
        preferredApkUrl = assetUrl.trim();
        break;
      }
      if (!fallbackApkUrl) {
        fallbackApkUrl = assetUrl.trim();
      }
    }
  }

  const apkDownloadUrl = preferredApkUrl || fallbackApkUrl;
  return {
    latestVersion,
    apkDownloadUrl,
    releasePageUrl,
    hasApkAsset: Boolean(apkDownloadUrl),
  };
}

function readCachedUpdateCheck(): MobileUpdateCheckResult | null {
  try {
    const raw = getPreference(UPDATE_CHECK_CACHE_PREF);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<MobileUpdateCheckResult>;
    if (
      !parsed ||
      typeof parsed.checkedAt !== 'number' ||
      typeof parsed.checkedForVersion !== 'string'
    ) {
      return null;
    }
    return {
      currentVersion: parsed.currentVersion || FALLBACK_APP_VERSION,
      latestVersion: typeof parsed.latestVersion === 'string' ? parsed.latestVersion : null,
      updateAvailable: Boolean(parsed.updateAvailable),
      hasApkAsset: Boolean(parsed.hasApkAsset),
      downloadUrl:
        isAllowedGitHubUrl(parsed.downloadUrl) ? parsed.downloadUrl : GITHUB_RELEASES_PAGE_URL,
      releasePageUrl:
        isAllowedGitHubUrl(parsed.releasePageUrl)
          ? parsed.releasePageUrl
          : GITHUB_RELEASES_PAGE_URL,
      checkedAt: parsed.checkedAt,
      checkedForVersion: parsed.checkedForVersion,
    };
  } catch {
    return null;
  }
}

function writeCachedUpdateCheck(result: MobileUpdateCheckResult): void {
  try {
    setPreference(UPDATE_CHECK_CACHE_PREF, JSON.stringify(result));
  } catch {
    // Ignore SQLite preference write errors
  }
}

export function getDismissedUpdateVersion(): string | null {
  try {
    return normalizeVersion(getPreference(DISMISSED_UPDATE_PREF));
  } catch {
    return null;
  }
}

export function dismissUpdateVersion(version: string): void {
  const normalized = normalizeVersion(version);
  if (!normalized) return;
  try {
    setPreference(DISMISSED_UPDATE_PREF, normalized);
  } catch {
    // Ignore preference write errors
  }
}

export function clearDismissedUpdateVersion(): void {
  try {
    removePreference(DISMISSED_UPDATE_PREF);
  } catch {
    // Ignore
  }
}

async function fetchReleaseJsonWithTimeout(
  url: string,
  fetchFn: FetchLike,
  timeoutMs: number
): Promise<unknown> {
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
  try {
    const response = await fetchFn(url, {
      method: 'GET',
      headers: {
        Accept: 'application/vnd.github+json',
      },
      cache: 'no-store',
      signal: controller?.signal,
    });
    if (!response.ok) {
      return null;
    }
    return await response.json();
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export interface CheckMobileAppUpdateOptions {
  currentVersion?: string;
  force?: boolean;
  now?: number;
  fetchFn?: FetchLike;
  timeoutMs?: number;
  requireApkAsset?: boolean;
}

export async function checkMobileAppUpdate(
  options: CheckMobileAppUpdateOptions = {}
): Promise<MobileUpdateCheckResult> {
  const currentVersion =
    normalizeVersion(options.currentVersion) || getInstalledAppVersion();
  const now = options.now ?? Date.now();
  const requireApkAsset = options.requireApkAsset ?? true;

  if (!options.force) {
    const cached = readCachedUpdateCheck();
    if (
      cached &&
      cached.latestVersion &&
      cached.checkedForVersion === currentVersion &&
      now - cached.checkedAt < VERSION_CHECK_CACHE_TTL_MS
    ) {
      const newer = compareVersions(cached.latestVersion, currentVersion) > 0;
      return {
        ...cached,
        currentVersion,
        updateAvailable: newer && (!requireApkAsset || cached.hasApkAsset),
      };
    }
  }

  const fetchFn: FetchLike | undefined =
    options.fetchFn ?? (globalThis.fetch as unknown as FetchLike | undefined);
  if (typeof fetchFn !== 'function') {
    return {
      currentVersion,
      latestVersion: null,
      updateAvailable: false,
      hasApkAsset: false,
      downloadUrl: GITHUB_RELEASES_PAGE_URL,
      releasePageUrl: GITHUB_RELEASES_PAGE_URL,
      checkedAt: now,
      checkedForVersion: currentVersion,
    };
  }

  let parsed: ParsedGitHubRelease | null = null;
  try {
    const payload = await fetchReleaseJsonWithTimeout(
      GITHUB_LATEST_RELEASE_API,
      fetchFn,
      options.timeoutMs ?? VERSION_CHECK_TIMEOUT_MS
    );
    parsed = parseGitHubReleasePayload(payload);
  } catch {
    // Non-fatal network / rate-limit failure
  }

  if (!parsed) {
    return {
      currentVersion,
      latestVersion: null,
      updateAvailable: false,
      hasApkAsset: false,
      downloadUrl: GITHUB_RELEASES_PAGE_URL,
      releasePageUrl: GITHUB_RELEASES_PAGE_URL,
      checkedAt: now,
      checkedForVersion: currentVersion,
    };
  }

  const newer = compareVersions(parsed.latestVersion, currentVersion) > 0;
  const updateAvailable = newer && (!requireApkAsset || parsed.hasApkAsset);
  const result: MobileUpdateCheckResult = {
    currentVersion,
    latestVersion: parsed.latestVersion,
    updateAvailable,
    hasApkAsset: parsed.hasApkAsset,
    downloadUrl: parsed.apkDownloadUrl || parsed.releasePageUrl,
    releasePageUrl: parsed.releasePageUrl,
    checkedAt: now,
    checkedForVersion: currentVersion,
  };

  writeCachedUpdateCheck(result);
  return result;
}

export async function openUpdateDownloadUrl(url: string): Promise<boolean> {
  const safeUrl = isAllowedGitHubUrl(url) ? url : GITHUB_RELEASES_PAGE_URL;
  try {
    await Linking.openURL(safeUrl);
    return true;
  } catch {
    return false;
  }
}
