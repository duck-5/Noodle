import { Linking, Platform } from 'react-native';
import { MoodleClient, classifyAuthTarget } from '@tautracker/moodle-client';
import { getStoredPrivateToken, getStoredSesskey, getStoredToken } from './auth';
import { getPreference } from './database';

const DEFAULT_MOODLE_BASE_URL = 'https://moodle.tau.ac.il';
const ALLOWED_SCHEMES = new Set(['https:', 'http:', 'zoomus:', 'mailto:', 'tel:']);
const AUTOLOGIN_TIMEOUT_MS = 2500;

export interface InAppBrowserRequest {
  url: string;
  title?: string;
  targetKind: 'moodle' | 'panopto';
  courseId?: number;
}

export type InAppBrowserHandler = (request: InAppBrowserRequest) => void | Promise<void>;

export interface OpenMoodleUrlOptions {
  forceExternal?: boolean;
  title?: string;
  courseId?: number;
}

let registeredHandler: InAppBrowserHandler | null = null;
let registeredEnabledCheck: (() => boolean) | null = null;

export function registerInAppBrowserHandler(
  handler: InAppBrowserHandler,
  isEnabled?: () => boolean
): void {
  registeredHandler = handler;
  registeredEnabledCheck = isEnabled ?? null;
}

export function unregisterInAppBrowserHandler(handler?: InAppBrowserHandler): void {
  if (!handler || registeredHandler === handler) {
    registeredHandler = null;
    registeredEnabledCheck = null;
  }
}

function isInAppKeepAliveEnabled(): boolean {
  try {
    if (registeredEnabledCheck && !registeredEnabledCheck()) {
      return false;
    }
  } catch {
    // Ignore check error and fall back to preference read
  }
  try {
    return getPreference('keep_sessions_alive') !== 'false';
  } catch {
    return true;
  }
}

export function normalizeMoodleUrl(url: string, baseUrl: string = DEFAULT_MOODLE_BASE_URL): string {
  const trimmed = (url || '').trim();
  if (!trimmed) return '';

  if (/^https?:\/\//i.test(trimmed) || /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed)) {
    return trimmed;
  }

  if (trimmed.startsWith('//')) {
    return `https:${trimmed}`;
  }

  const cleanBase = (baseUrl || DEFAULT_MOODLE_BASE_URL).trim().replace(/\/+$/, '');
  if (trimmed.startsWith('/')) {
    return `${cleanBase}${trimmed}`;
  }

  return `${cleanBase}/${trimmed}`;
}

function parseAllowedScheme(url: string): URL | null {
  try {
    const parsed = new URL(url);
    if (!ALLOWED_SCHEMES.has(parsed.protocol.toLowerCase())) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function isDirectZoomUrl(parsed: URL): boolean {
  const host = parsed.hostname.toLowerCase();
  return parsed.protocol.toLowerCase() === 'zoomus:' || host === 'zoom.us' || host.endsWith('.zoom.us');
}

/**
 * Generates a fresh single-use Moodle `autologin.php` URL using `wstoken` + `privatetoken`.
 * Never caches the returned key because Moodle invalidates each key after 1 use.
 */
export async function resolveAutoLoginUrl(targetUrl: string): Promise<string> {
  if (Platform.OS === 'web') {
    return targetUrl;
  }

  const token = typeof getStoredToken === 'function' ? await getStoredToken().catch(() => null) : null;
  if (!token) return targetUrl;

  const fetchAutoLogin = async (): Promise<string> => {
    const [sesskey, privateToken] = await Promise.all([
      typeof getStoredSesskey === 'function' ? getStoredSesskey().catch(() => null) : Promise.resolve(null),
      typeof getStoredPrivateToken === 'function'
        ? getStoredPrivateToken().catch(() => null)
        : Promise.resolve(null),
    ]);
    const client = new MoodleClient(token, undefined, {
      sesskey: sesskey || undefined,
      devMode: false,
      enableScraping: false,
    });
    const [siteInfo, autoLogin] = await Promise.all([
      client.getSiteInfo(),
      client.getAutoLoginKey(privateToken || undefined),
    ]);
    if (siteInfo?.userid && autoLogin?.key && autoLogin?.autologinurl) {
      return `${autoLogin.autologinurl}?userid=${siteInfo.userid}&key=${encodeURIComponent(
        autoLogin.key
      )}&urltogo=${encodeURIComponent(targetUrl)}`;
    }
    return targetUrl;
  };

  let timeoutHandle: ReturnType<typeof setTimeout> | null = null;
  try {
    const timeoutPromise = new Promise<string>((resolve) => {
      timeoutHandle = setTimeout(() => resolve(targetUrl), AUTOLOGIN_TIMEOUT_MS);
    });
    return await Promise.race([fetchAutoLogin(), timeoutPromise]);
  } catch {
    return targetUrl;
  } finally {
    if (timeoutHandle !== null) {
      clearTimeout(timeoutHandle);
    }
  }
}

export async function openUrlExternallyWithAuth(
  url: string,
  baseUrl?: string
): Promise<boolean> {
  const targetUrl = normalizeMoodleUrl(url, baseUrl);
  if (!targetUrl) return false;

  const parsed = parseAllowedScheme(targetUrl);
  if (!parsed) {
    console.warn('[moodleLink] Blocked URL with disallowed scheme:', targetUrl);
    return false;
  }

  const kind = classifyAuthTarget(targetUrl);
  let urlToOpen = targetUrl;
  if (kind === 'moodle' && !isDirectZoomUrl(parsed)) {
    try {
      urlToOpen = await resolveAutoLoginUrl(targetUrl);
    } catch {
      urlToOpen = targetUrl;
    }
  }

  try {
    await Linking.openURL(urlToOpen);
    return true;
  } catch (err) {
    if (urlToOpen !== targetUrl) {
      try {
        await Linking.openURL(targetUrl);
        return true;
      } catch (fallbackErr) {
        console.error('Failed to open URL', fallbackErr);
        return false;
      }
    }
    console.error('Failed to open URL', err);
    return false;
  }
}

export async function openMoodleUrl(
  url: string,
  baseUrl?: string,
  options?: OpenMoodleUrlOptions
): Promise<boolean> {
  const targetUrl = normalizeMoodleUrl(url, baseUrl);
  if (!targetUrl) return false;

  const parsed = parseAllowedScheme(targetUrl);
  if (!parsed) {
    console.warn('[moodleLink] Blocked URL with disallowed scheme:', targetUrl);
    return false;
  }

  const kind = classifyAuthTarget(targetUrl);
  const canRouteInApp =
    (kind === 'moodle' || kind === 'panopto') &&
    !isDirectZoomUrl(parsed) &&
    Platform.OS !== 'web' &&
    options?.forceExternal !== true &&
    registeredHandler !== null &&
    isInAppKeepAliveEnabled();

  if (canRouteInApp && registeredHandler) {
    try {
      await registeredHandler({
        url: targetUrl,
        title: options?.title,
        targetKind: kind,
        courseId: options?.courseId,
      });
      return true;
    } catch (err) {
      console.warn('[moodleLink] In-app WebView handler failed, falling back externally:', err);
    }
  }

  return await openUrlExternallyWithAuth(targetUrl, baseUrl);
}

export const openMoodleLink = openMoodleUrl;
