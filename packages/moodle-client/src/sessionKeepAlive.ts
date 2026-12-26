import type { SsoLoginErrorCategory } from './uiHelpers.js';
import { fetchWithTimeout } from './runtimeEnv.js';

export type AuthTargetKind = 'moodle' | 'panopto' | 'other';

const DEFAULT_MOODLE_BASE_URL = 'https://moodle.tau.ac.il';

/**
 * Classifies a URL by which TAU/Noodle authentication cookie jar it requires.
 */
export function classifyAuthTarget(rawUrl: string): AuthTargetKind {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) return 'other';
  try {
    const parsed = new URL(trimmed);
    const proto = parsed.protocol.toLowerCase();
    if (proto !== 'https:' && proto !== 'http:') {
      return 'other';
    }
    const host = parsed.hostname.toLowerCase();
    if (host === 'moodle.tau.ac.il' || host.endsWith('.moodle.tau.ac.il')) {
      return 'moodle';
    }
    if (
      host === 'panopto.eu' ||
      host.endsWith('.panopto.eu') ||
      host === 'panopto.tau.ac.il' ||
      host.endsWith('.panopto.tau.ac.il')
    ) {
      return 'panopto';
    }
    return 'other';
  } catch {
    return 'other';
  }
}

/**
 * Extracts the Moodle instance base URL (preserving multi-year archive paths such as
 * `https://moodle.tau.ac.il/2025` or `https://moodle.tau.ac.il/2024`).
 */
export function extractMoodleInstanceBaseUrl(
  rawUrl: string,
  fallback: string = DEFAULT_MOODLE_BASE_URL
): string {
  const cleanFallback = (fallback || DEFAULT_MOODLE_BASE_URL).replace(/\/+$/, '');
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) return cleanFallback;
  try {
    const parsed = new URL(trimmed);
    const host = parsed.hostname.toLowerCase();
    if (host !== 'moodle.tau.ac.il' && !host.endsWith('.moodle.tau.ac.il')) {
      return cleanFallback;
    }
    const yearMatch = parsed.pathname.match(/^\/(20\d{2})(?:\/|$)/);
    if (yearMatch && yearMatch[1]) {
      return `${parsed.origin}/${yearMatch[1]}`;
    }
    return parsed.origin;
  } catch {
    return cleanFallback;
  }
}

function decodeBase64Pure(input: string): string {
  let normalized = input.replace(/-/g, '+').replace(/_/g, '/').replace(/\s+/g, '');
  const rem = normalized.length % 4;
  if (rem === 2) normalized += '==';
  else if (rem === 3) normalized += '=';

  if (typeof atob === 'function') {
    return atob(normalized);
  }

  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  const clean = normalized.replace(/=+$/, '');
  let output = '';
  let buffer = 0;
  let bits = 0;
  for (let i = 0; i < clean.length; i++) {
    const val = chars.indexOf(clean[i]);
    if (val < 0) {
      throw new Error('Invalid base64 character');
    }
    buffer = (buffer << 6) | val;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      output += String.fromCharCode((buffer >> bits) & 0xff);
    }
  }
  return output;
}

export interface ParsedMoodleMobileToken {
  siteSignature?: string;
  token: string;
  privateToken?: string;
}

/**
 * Parses `moodlemobile://token=...` or `moodleapp://token=...` callback URLs,
 * extracting both `wstoken` (32+ chars, non-`web_session_`) and optional `privatetoken`.
 */
export function parseMoodleMobileTokenUrl(rawUrl: string): ParsedMoodleMobileToken | null {
  if (!rawUrl) return null;
  const match = rawUrl.match(/(?:moodlemobile|moodleapp):\/\/token=([^&#\s]+)/i);
  if (!match || !match[1]) return null;
  try {
    let rawPayload = match[1];
    if (rawPayload.includes('%')) {
      try {
        rawPayload = decodeURIComponent(rawPayload);
      } catch {
        // Keep raw payload if percent decoding fails
      }
    }
    const decoded = decodeBase64Pure(rawPayload);
    const parts = decoded.split(':::');
    const siteSignature = parts.length > 1 ? parts[0]?.trim() || undefined : undefined;
    const token = (parts.length > 1 ? parts[1] : parts[0] || '').trim();
    if (!token || token.length < 32 || token.startsWith('web_session_')) {
      return null;
    }
    const privateToken = parts.length > 2 && parts[2]?.trim() ? parts[2].trim() : undefined;
    return {
      ...(siteSignature ? { siteSignature } : {}),
      token,
      ...(privateToken ? { privateToken } : {}),
    };
  } catch {
    return null;
  }
}

export interface MoodleWebSessionTouchResult {
  alive: boolean;
  sesskey?: string | null;
  reason: 'touched' | 'dashboard_alive' | 'expired' | 'network_error';
}

const DEFAULT_KEEPALIVE_TIMEOUT_MS = 15_000;

/**
 * Probes and refreshes a TAU Moodle PHP web session (`MoodleSession`) via lightweight AJAX
 * `core_session_touch` or `/my/` fallback without touching `managetoken.php` (`wstoken`).
 */
export async function touchMoodleWebSession(options: {
  baseUrl?: string;
  sesskey?: string | null;
  fetchFn?: typeof fetch;
  timeoutMs?: number;
  signal?: AbortSignal;
}): Promise<MoodleWebSessionTouchResult> {
  const cleanBase = (options.baseUrl || DEFAULT_MOODLE_BASE_URL).trim().replace(/\/+$/, '');
  const fetchImpl = options.fetchFn || globalThis.fetch;
  if (typeof fetchImpl !== 'function') {
    return { alive: false, reason: 'network_error' };
  }

  const timeoutMs = options.timeoutMs ?? DEFAULT_KEEPALIVE_TIMEOUT_MS;
  const sesskey = options.sesskey?.trim() || null;

  // 1. Lightweight AJAX touch (~200 bytes) when sesskey is known
  if (sesskey) {
    try {
      const touchUrl = `${cleanBase}/lib/ajax/service.php?sesskey=${encodeURIComponent(
        sesskey
      )}&info=core_session_touch`;
      const res = await fetchWithTimeout(
        fetchImpl,
        touchUrl,
        {
          method: 'POST',
          credentials: 'include',
          cache: 'no-store',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
          },
          body: JSON.stringify([{ index: 0, methodname: 'core_session_touch', args: {} }]),
          ...(options.signal ? { signal: options.signal } : {}),
        },
        timeoutMs
      );
      if (res.status >= 500) {
        return { alive: false, reason: 'network_error' };
      }
      if (res.ok) {
        const text = await res.text();
        try {
          const parsed = JSON.parse(text);
          if (Array.isArray(parsed) && parsed[0] && parsed[0].error === false && parsed[0].data === true) {
            return { alive: true, sesskey, reason: 'touched' };
          }
          // Continue to /my/ check if sesskey expired or service indicated stale sesskey
        } catch {
          // Non-JSON response likely HTML login redirect; fall through to /my/ verification
        }
      }
    } catch {
      return { alive: false, reason: 'network_error' };
    }
  }

  // 2. Dashboard check to verify live MoodleSession & extract a fresh sesskey
  try {
    const myUrl = `${cleanBase}/my/?_t=${Date.now()}`;
    const res = await fetchWithTimeout(
      fetchImpl,
      myUrl,
      {
        method: 'GET',
        credentials: 'include',
        cache: 'no-store',
        redirect: 'follow',
        ...(options.signal ? { signal: options.signal } : {}),
      },
      timeoutMs
    );
    if (res.status >= 500) {
      return { alive: false, reason: 'network_error' };
    }
    const finalUrl = (res.url || myUrl).toLowerCase();
    const html = await res.text();

    if (
      finalUrl.includes('/login/') ||
      finalUrl.includes('nidp.tau.ac.il') ||
      finalUrl.includes('/auth/saml2/') ||
      /id=["']login["']|name=["']logintoken["']/i.test(html)
    ) {
      return { alive: false, reason: 'expired' };
    }

    const sesskeyMatch = html.match(/"sesskey"\s*:\s*"([^"]+)"/);
    if (res.ok && finalUrl.includes('moodle.tau.ac.il') && sesskeyMatch?.[1]) {
      return {
        alive: true,
        sesskey: sesskeyMatch[1],
        reason: 'dashboard_alive',
      };
    }

    return { alive: false, reason: 'expired' };
  } catch {
    return { alive: false, reason: 'network_error' };
  }
}

export interface SessionKeepAliveState {
  moodleLastVerifiedAt: number | null;
  panoptoLastVerifiedAt: number | null;
  credentialsInvalidatedAt: number | null;
  consecutiveTransientFailures: number;
  nextRetryAt: number | null;
  lastErrorCategory?: SsoLoginErrorCategory | null;
}

const MAX_TRANSIENT_BACKOFF_MS = 30 * 60 * 1000;
const BASE_TRANSIENT_BACKOFF_MS = 2 * 60 * 1000;

export function createDefaultSessionKeepAliveState(): SessionKeepAliveState {
  return {
    moodleLastVerifiedAt: null,
    panoptoLastVerifiedAt: null,
    credentialsInvalidatedAt: null,
    consecutiveTransientFailures: 0,
    nextRetryAt: null,
    lastErrorCategory: null,
  };
}

export function normalizeSessionKeepAliveState(raw: unknown): SessionKeepAliveState {
  const base = createDefaultSessionKeepAliveState();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return base;
  }
  const obj = raw as Record<string, unknown>;
  const numOrNull = (val: unknown): number | null =>
    typeof val === 'number' && Number.isFinite(val) && val > 0 ? val : null;
  const failures =
    typeof obj.consecutiveTransientFailures === 'number' &&
    Number.isFinite(obj.consecutiveTransientFailures) &&
    obj.consecutiveTransientFailures >= 0
      ? Math.floor(obj.consecutiveTransientFailures)
      : 0;
  const errCat =
    obj.lastErrorCategory === 'network_timeout' ||
    obj.lastErrorCategory === 'invalid_credentials' ||
    obj.lastErrorCategory === 'generic'
      ? obj.lastErrorCategory
      : null;

  return {
    moodleLastVerifiedAt: numOrNull(obj.moodleLastVerifiedAt),
    panoptoLastVerifiedAt: numOrNull(obj.panoptoLastVerifiedAt),
    credentialsInvalidatedAt: numOrNull(obj.credentialsInvalidatedAt),
    consecutiveTransientFailures: failures,
    nextRetryAt: numOrNull(obj.nextRetryAt),
    lastErrorCategory: errCat,
  };
}

export function isSessionRecentlyVerified(
  lastVerifiedAt: number | null | undefined,
  ttlMs: number,
  nowMs: number = Date.now()
): boolean {
  if (typeof lastVerifiedAt !== 'number' || !Number.isFinite(lastVerifiedAt) || lastVerifiedAt <= 0) {
    return false;
  }
  if (ttlMs <= 0) return false;
  return nowMs - lastVerifiedAt >= 0 && nowMs - lastVerifiedAt < ttlMs;
}

export function canAttemptAutoReauth(
  state: SessionKeepAliveState,
  nowMs: number = Date.now()
): { allowed: boolean; reason?: 'credentials_invalidated' | 'backoff_active' } {
  if (state.credentialsInvalidatedAt !== null && state.credentialsInvalidatedAt > 0) {
    return { allowed: false, reason: 'credentials_invalidated' };
  }
  if (state.nextRetryAt !== null && state.nextRetryAt > nowMs) {
    return { allowed: false, reason: 'backoff_active' };
  }
  return { allowed: true };
}

export function recordAutoReauthSuccess(
  state: SessionKeepAliveState,
  target: 'moodle' | 'panopto',
  nowMs: number = Date.now()
): SessionKeepAliveState {
  return {
    ...state,
    ...(target === 'moodle'
      ? { moodleLastVerifiedAt: nowMs }
      : { panoptoLastVerifiedAt: nowMs }),
    consecutiveTransientFailures: 0,
    nextRetryAt: null,
    lastErrorCategory: null,
  };
}

export function recordAutoReauthFailure(
  state: SessionKeepAliveState,
  category: SsoLoginErrorCategory,
  nowMs: number = Date.now()
): SessionKeepAliveState {
  if (category === 'invalid_credentials') {
    return {
      ...state,
      credentialsInvalidatedAt: nowMs,
      lastErrorCategory: 'invalid_credentials',
    };
  }
  const failures = Math.max(0, state.consecutiveTransientFailures) + 1;
  const backoffMs = Math.min(
    MAX_TRANSIENT_BACKOFF_MS,
    BASE_TRANSIENT_BACKOFF_MS * Math.pow(2, failures - 1)
  );
  return {
    ...state,
    consecutiveTransientFailures: failures,
    nextRetryAt: nowMs + backoffMs,
    lastErrorCategory: category,
  };
}

export function clearSessionCircuitBreaker(
  state: SessionKeepAliveState
): SessionKeepAliveState {
  return {
    ...state,
    credentialsInvalidatedAt: null,
    consecutiveTransientFailures: 0,
    nextRetryAt: null,
    lastErrorCategory: null,
  };
}
