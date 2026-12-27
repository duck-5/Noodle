import { MoodleCredentials, ZoomMeeting } from './types.js';
import {
  CookieAdapter,
  DEFAULT_FETCH_TIMEOUT_MS,
  FetchFn,
  extractSetCookieHeader,
  fetchWithTimeout,
  isBrowserEnvironment,
  mergeCookieHeaders,
} from './runtimeEnv.js';

export interface LtiZoomMeeting {
  topic: string;
  meetingId: string;
  meetingNumber: string;
  startTime?: string;
  joinUrl: string;
  password?: string;
  isUpcoming: boolean;
}

export function decodeHTMLEntities(text: string): string {
  return text
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;|&#x27;/gi, "'")
    .replace(/&nbsp;/gi, ' ')
    .replace(/&#61;|&#x3d;/gi, '=')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

export function isZoomJoinUrl(url: string, meetingNumber?: string): boolean {
  if (!url) return false;
  if (!isZoomUrl(url)) return false;

  const rawClean = decodeHTMLEntities(url).trim();

  const cleanNum = meetingNumber ? String(meetingNumber).replace(/[\s-]/g, '') : '';
  if (cleanNum && (/^\d{5,16}$/.test(cleanNum) || /^[a-zA-Z0-9._-]{3,64}$/.test(cleanNum))) {
    try {
      const parsed = new URL(rawClean);
      const path = parsed.pathname.toLowerCase();
      if (/^\/(?:signin|signup|download|test|support|privacy|terms|resources|docs|api|lti)\b/i.test(path)) {
        return false;
      }
      return true;
    } catch {
      return true;
    }
  }

  try {
    const parsed = new URL(rawClean);
    const path = parsed.pathname.toLowerCase();

    if (/^\/(?:signin|signup|download|test|support|privacy|terms|resources|docs|api|lti)\b/i.test(path)) {
      return false;
    }

    if (/\/(?:j|w|s)\/\d+/i.test(path)) return true;
    if (/\/my\/[a-zA-Z0-9._-]+/i.test(path)) return true;

    const confno = parsed.searchParams.get('confno');
    if (confno && /^\d+$/.test(confno.replace(/[\s-]/g, ''))) return true;

    return false;
  } catch {
    return /https?:\/\/[a-zA-Z0-9.\-]*zoom\.(?:us|com|gov)\/(?:(?:j|w|s)\/\d+|my\/[a-zA-Z0-9._-]+)/i.test(rawClean);
  }
}

export function isZoomUrl(url: string): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.toLowerCase();
    return (
      host.endsWith('zoom.us') ||
      host.endsWith('zoom.com') ||
      host.endsWith('zoomgov.com') ||
      host.includes('.zoom.')
    );
  } catch {
    return /https?:\/\/[a-zA-Z0-9.\-]*zoom\.(?:us|com|gov)/i.test(url);
  }
}

export function isZoomOrMeetingName(name: string): boolean {
  if (!name) return false;
  const lower = name.toLowerCase();
  if (lower.includes('zoom')) return true;
  // English meeting keywords
  if (/\b(?:meeting|meetings|online\s+lecture|online\s+class|online\s+session|virtual\s+classroom|live\s+lecture|live\s+class|live\s+session)\b/i.test(name)) {
    return true;
  }
  // Hebrew keywords commonly used in Israeli Moodle courses
  if (/זום|מפגש מקוון|מפגשים מקוונים|מפגשי זום|מפגש זום|שיעור זום|שיעורי זום|חדר זום|חדרי זום|הרצאה מקוונת|הרצאות מקוונות|תרגול מקוון|תרגולים מקוונים|שיעור מקוון|שיעורים מקוונים|קישור לשיעור|קישור לשיעורים|קישורים לשיעורים|קישור להרצאה|קישור להרצאות|קישורים להרצאות|קישור לתרגול|קישור לתרגולים|קישורים לתרגולים|קישור למפגש|קישור למפגשים|קישורים למפגשים|קישור לזום|קישורי זום|קישורי מפגש|קישורי מפגשים|קישור לקורס|קישורים לקורס|קישור לכיתה|קישורים לכיתה|לינק לזום|לינק לשיעור|לינק להרצאה|לינק לתרגול|לינק למפגש|חדר הרצאות|חדר תרגולים|חדר שיעור|חדר השיעור|חדר הרצאה|חדר פגישות|חדר מפגש|היוועדות חזותית|כיתה וירטואלית|כיתה מקוונת|סינכרונ|הוראה מרחוק|למידה מרחוק|שיעור אונליין|שיעורים אונליין|הרצאה אונליין|הרצאות אונליין|תרגול אונליין|תרגולים אונליין/i.test(name)) {
    return true;
  }
  return false;
}

export function parseZoomUrl(rawUrl: string): { meetingUrl: string; meetingNumber?: string; password?: string } {
  let cleanUrl = decodeHTMLEntities(rawUrl).trim();
  let meetingNumber: string | undefined;
  let password: string | undefined;

  // Handle URL-encoded spaces (%20) or literal spaces in meeting ID
  const decodedForRegex = cleanUrl.replace(/%20/g, ' ');
  const matchNum =
    decodedForRegex.match(/\/(?:j|w|s)\/([0-9\s-]+)/i) ||
    decodedForRegex.match(/\/my\/([a-zA-Z0-9._-]+)/i) ||
    decodedForRegex.match(/[?&]confno=([0-9\s-]+)/i);
  if (matchNum) {
    meetingNumber = matchNum[1].replace(/[\s-]/g, '');
  }

  try {
    const urlObj = new URL(cleanUrl);
    const pwdParam = urlObj.searchParams.get('pwd');
    if (pwdParam) {
      password = pwdParam;
    }

    const host = urlObj.hostname.toLowerCase();
    const isTauOrGenericZoomHost =
      host === 'zoom.us' ||
      host === 'www.zoom.us' ||
      host === 'tau.zoom.us' ||
      host === 'tau-ac-il.zoom.us';
    if (meetingNumber && /^\d+$/.test(meetingNumber) && isTauOrGenericZoomHost) {
      const routeKind = /\/w\//i.test(urlObj.pathname) ? 'w' : 'j';
      cleanUrl = `https://tau-ac-il.zoom.us/${routeKind}/${meetingNumber}${password ? `?pwd=${encodeURIComponent(password)}` : ''}`;
    }
  } catch {}

  return {
    meetingUrl: cleanUrl,
    meetingNumber,
    password,
  };
}

export function extractZoomLinksFromHtml(html: string): { url: string; title?: string }[] {
  if (!html) return [];
  const results: { url: string; title?: string }[] = [];
  const seen = new Set<string>();

  // 1. Match <a> tags with href containing zoom
  const anchorRegex = /<a\s+[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  let match: RegExpExecArray | null;

  while ((match = anchorRegex.exec(html)) !== null) {
    const rawHref = decodeHTMLEntities(match[1]).trim();
    if (isZoomUrl(rawHref)) {
      const parsed = parseZoomUrl(rawHref);
      if (!isZoomJoinUrl(parsed.meetingUrl, parsed.meetingNumber)) continue;
      const key = parsed.meetingNumber || parsed.meetingUrl;
      if (!seen.has(key)) {
        seen.add(key);
        const innerText = match[2].replace(/<[^>]+>/g, '').trim();
        const title = innerText && !innerText.startsWith('http') ? decodeHTMLEntities(innerText) : undefined;
        results.push({ url: parsed.meetingUrl, title });
      }
    }
  }

  // 2. Match raw text URLs (e.g. plain text Zoom links not in <a> tags)
  const rawUrlRegex = /https?:\/\/[a-zA-Z0-9.\-]*zoom\.(?:us|com|gov)\/[^\s"'<>\\]+/gi;
  while ((match = rawUrlRegex.exec(html)) !== null) {
    const rawMatch = decodeHTMLEntities(match[0]).trim().replace(/[.,;:!?)\]]+$/, '');
    const parsed = parseZoomUrl(rawMatch);
    if (!isZoomJoinUrl(parsed.meetingUrl, parsed.meetingNumber)) continue;
    const key = parsed.meetingNumber || parsed.meetingUrl;
    if (!seen.has(key)) {
      seen.add(key);
      results.push({ url: parsed.meetingUrl });
    }
  }

  return results;
}

interface CookieEntry {
  name: string;
  value: string;
  domain: string;
  hostOnly: boolean;
  path: string;
  expiresAt?: number;
}

export class CookieJar implements CookieAdapter {
  private entries = new Map<string, CookieEntry>();

  private static makeKey(domain: string, path: string, name: string): string {
    return `${domain}\t${path}\t${name}`;
  }

  private static defaultPathForUrl(pathname: string): string {
    if (!pathname || !pathname.startsWith('/')) return '/';
    if (pathname === '/') return '/';
    const lastSlash = pathname.lastIndexOf('/');
    return lastSlash <= 0 ? '/' : pathname.slice(0, lastSlash);
  }

  private static domainMatches(entry: CookieEntry, reqHost: string): boolean {
    if (!entry.domain) return true;
    if (entry.hostOnly) return reqHost === entry.domain;
    return reqHost === entry.domain || reqHost.endsWith('.' + entry.domain);
  }

  private static pathMatches(cookiePath: string, reqPath: string): boolean {
    if (reqPath === cookiePath) return true;
    if (!reqPath.startsWith(cookiePath)) return false;
    return cookiePath.endsWith('/') || reqPath[cookiePath.length] === '/';
  }

  private purgeExpired(now: number = Date.now()): void {
    for (const [k, entry] of this.entries) {
      if (entry.expiresAt !== undefined && entry.expiresAt <= now) {
        this.entries.delete(k);
      }
    }
  }

  ingest(raw: string | null): void {
    this.ingestSetCookie('', raw);
  }

  ingestCookieHeader(raw: string | null): void {
    if (!raw) return;
    for (const part of raw.split(';')) {
      const trimmed = part.trim();
      const eq = trimmed.indexOf('=');
      if (eq > 0) {
        const name = trimmed.slice(0, eq).trim();
        const value = trimmed.slice(eq + 1).trim();
        if (name) {
          this.set(name, value);
        }
      }
    }
  }

  set(name: string, value: string): void {
    if (!name) return;
    const key = CookieJar.makeKey('', '/', name);
    this.entries.set(key, {
      name,
      value,
      domain: '',
      hostOnly: false,
      path: '/',
    });
  }

  private static compareSpecificity(a: CookieEntry, b: CookieEntry): number {
    const aHasDomain = a.domain ? 1 : 0;
    const bHasDomain = b.domain ? 1 : 0;
    if (aHasDomain !== bHasDomain) return aHasDomain - bHasDomain;
    if (a.path.length !== b.path.length) return a.path.length - b.path.length;
    return a.domain.length - b.domain.length;
  }

  private static splitCombinedSetCookieHeader(raw: string): string[] {
    const lines = raw
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length === 0) return [];
    // Multi-line Set-Cookie headers come from getSetCookie().join('\n') where each line is already one cookie.
    if (lines.length > 1) return lines;

    // Single-line header: may combine multiple cookies with ', '; split only outside double quotes before `name=`.
    const line = lines[0];
    const parts: string[] = [];
    let start = 0;
    let inQuotes = false;

    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        inQuotes = !inQuotes;
      } else if (ch === ',' && !inQuotes) {
        const rest = line.slice(i + 1);
        if (/^\s*[a-zA-Z0-9_\-!#$%&'*+.^`|~]+=/.test(rest)) {
          parts.push(line.slice(start, i).trim());
          start = i + 1;
        }
      }
    }
    const tail = line.slice(start).trim();
    if (tail) parts.push(tail);
    return parts;
  }

  get(name: string): string | undefined {
    this.purgeExpired();
    const matches: CookieEntry[] = [];
    for (const entry of this.entries.values()) {
      if (entry.name === name) matches.push(entry);
    }
    if (matches.length === 0) return undefined;
    matches.sort(CookieJar.compareSpecificity);
    return matches[matches.length - 1].value;
  }

  has(name: string): boolean {
    return this.get(name) !== undefined;
  }

  clear(): void {
    this.entries.clear();
  }

  toRecord(): Record<string, string> {
    this.purgeExpired();
    const sorted = Array.from(this.entries.values()).sort(CookieJar.compareSpecificity);
    const out: Record<string, string> = {};
    for (const entry of sorted) {
      out[entry.name] = entry.value;
    }
    return out;
  }

  header(): string {
    return Object.entries(this.toRecord())
      .map(([k, v]) => `${k}=${v}`)
      .join('; ');
  }

  getCookieHeader(url: string): string {
    this.purgeExpired();
    let parsed: URL;
    try {
      parsed = new URL(url);
    } catch {
      return this.header();
    }

    const reqHost = parsed.hostname.toLowerCase();
    const reqPath = parsed.pathname || '/';
    const matched: CookieEntry[] = [];

    for (const entry of this.entries.values()) {
      if (CookieJar.domainMatches(entry, reqHost) && CookieJar.pathMatches(entry.path, reqPath)) {
        matched.push(entry);
      }
    }

    // Order hostless first, then by domain specificity and path length so more specific cookies win
    matched.sort(CookieJar.compareSpecificity);

    const dedup = new Map<string, string>();
    for (const entry of matched) {
      dedup.set(entry.name, entry.value);
    }

    return Array.from(dedup.entries())
      .map(([k, v]) => `${k}=${v}`)
      .join('; ');
  }

  ingestSetCookie(url: string, raw: string | null): void {
    if (!raw) return;
    let reqHost = '';
    let defaultPath = '/';
    if (url) {
      try {
        const parsed = new URL(url);
        reqHost = parsed.hostname.toLowerCase();
        defaultPath = CookieJar.defaultPathForUrl(parsed.pathname || '/');
      } catch {
        // Treat invalid URL as hostless
      }
    }

    const now = Date.now();
    const parts = CookieJar.splitCombinedSetCookieHeader(raw);

    for (const part of parts) {
      const segments = part.split(';');
      const nameVal = segments[0].trim();
      const eq = nameVal.indexOf('=');
      if (eq <= 0) continue;

      const name = nameVal.slice(0, eq).trim();
      const value = nameVal.slice(eq + 1).trim();
      if (!name) continue;

      let domain = reqHost;
      let hostOnly = Boolean(reqHost);
      let path = defaultPath;
      let maxAgeSeconds: number | undefined;
      let expiresMs: number | undefined;
      let domainRejected = false;

      for (let i = 1; i < segments.length; i++) {
        const attr = segments[i].trim();
        if (!attr) continue;
        const attrEq = attr.indexOf('=');
        const attrName = (attrEq > 0 ? attr.slice(0, attrEq) : attr).trim().toLowerCase();
        const attrVal = attrEq > 0 ? attr.slice(attrEq + 1).trim() : '';

        if (attrName === 'domain' && attrVal) {
          const cleanDomain = attrVal.toLowerCase().replace(/^\.+/, '');
          if (reqHost) {
            if (cleanDomain && (reqHost === cleanDomain || reqHost.endsWith('.' + cleanDomain))) {
              domain = cleanDomain;
              hostOnly = false;
            } else {
              domainRejected = true;
              break;
            }
          } else {
            domain = cleanDomain;
            hostOnly = false;
          }
        } else if (attrName === 'path' && attrVal.startsWith('/')) {
          path = attrVal;
        } else if (attrName === 'max-age') {
          const parsedMaxAge = Number(attrVal);
          if (!Number.isNaN(parsedMaxAge)) {
            maxAgeSeconds = parsedMaxAge;
          }
        } else if (attrName === 'expires' && attrVal) {
          const parsedExp = Date.parse(attrVal);
          if (!Number.isNaN(parsedExp)) {
            expiresMs = parsedExp;
          }
        }
      }

      if (domainRejected) continue;

      let expiresAt: number | undefined;
      if (maxAgeSeconds !== undefined) {
        expiresAt = maxAgeSeconds <= 0 ? 0 : now + maxAgeSeconds * 1000;
      } else if (expiresMs !== undefined) {
        expiresAt = expiresMs;
      }

      const key = CookieJar.makeKey(domain, path, name);
      const isDeletion =
        value === '' ||
        (maxAgeSeconds !== undefined && maxAgeSeconds <= 0) ||
        (expiresAt !== undefined && expiresAt <= now);

      if (isDeletion) {
        this.entries.delete(key);
        this.entries.delete(CookieJar.makeKey('', '/', name));
        continue;
      }

      this.entries.set(key, {
        name,
        value,
        domain,
        hostOnly,
        path,
        ...(expiresAt !== undefined ? { expiresAt } : {}),
      });
    }
  }

  clone(): CookieJar {
    this.purgeExpired();
    const copy = new CookieJar();
    for (const [k, entry] of this.entries) {
      copy.entries.set(k, { ...entry });
    }
    return copy;
  }

  mergeFrom(other: CookieJar): void {
    other.purgeExpired();
    for (const [k, entry] of other.entries) {
      this.entries.set(k, { ...entry });
    }
  }

  static fromCookies(cookies: string | Record<string, string>): CookieJar {
    const jar = new CookieJar();
    if (typeof cookies === 'string') {
      jar.ingestCookieHeader(cookies);
    } else if (cookies && typeof cookies === 'object') {
      for (const [k, v] of Object.entries(cookies)) {
        if (k && typeof v === 'string') jar.set(k, v);
      }
    }
    return jar;
  }
}

export interface ZoomRequestOptions {
  fetch?: FetchFn;
  cookieAdapter?: CookieAdapter;
  userAgent?: string;
  useNativeCookies?: boolean;
  timeoutMs?: number;
}

export type ManagedInit = Omit<RequestInit, 'redirect'> & {
  fetch?: FetchFn;
  cookieAdapter?: CookieAdapter;
  useNativeCookies?: boolean;
  timeoutMs?: number;
};

export async function mfetch(jar: CookieJar, url: string, init: ManagedInit = {}): Promise<Response> {
  const isBrowser = isBrowserEnvironment();
  const { fetch: customFetch, cookieAdapter, useNativeCookies, timeoutMs, ...requestInit } = init;

  const headers: Record<string, string> = {};
  if (requestInit.headers) {
    if (requestInit.headers instanceof Headers) {
      requestInit.headers.forEach((v, k) => { headers[k] = v; });
    } else {
      Object.assign(headers, requestInit.headers as Record<string, string>);
    }
  }

  const fetchInit: RequestInit = {
    ...requestInit,
    headers,
    redirect: isBrowser ? 'follow' : 'manual'
  };

  if (isBrowser) {
    (fetchInit as any).credentials = 'include';
    // Browsers forbid setting User-Agent, Cookie, Host, etc. via fetch()
    delete headers['User-Agent'];
    delete headers['user-agent'];
  } else if (useNativeCookies === true && !cookieAdapter) {
    delete headers['Cookie'];
    delete headers['cookie'];
  } else {
    const adapterCookie = cookieAdapter ? await cookieAdapter.getCookieHeader(url) : undefined;
    const cookieStr = mergeCookieHeaders(adapterCookie, jar.getCookieHeader(url));
    if (cookieStr) headers['Cookie'] = cookieStr;
  }

  const res = await fetchWithTimeout(customFetch ?? fetch, url, fetchInit, timeoutMs ?? DEFAULT_FETCH_TIMEOUT_MS);

  if (!isBrowser) {
    const setCookie = extractSetCookieHeader(res.headers);
    jar.ingestSetCookie(url, setCookie);
    if (cookieAdapter?.ingestSetCookie) {
      await cookieAdapter.ingestSetCookie(url, setCookie);
    }
  }

  return res;
}

export async function mfetchFollow(
  jar: CookieJar,
  url: string,
  init: ManagedInit = {},
  maxRedirects = 15
): Promise<{ response: Response; finalUrl: string }> {
  let currentUrl = url;
  let currentInit: ManagedInit = { ...init };

  for (let i = 0; i <= maxRedirects; i++) {
    const res = await mfetch(jar, currentUrl, currentInit);
    const status = res.status;

    if (status >= 300 && status < 400) {
      const loc = res.headers?.get('location') ?? res.headers?.get('Location') ?? '';
      if (!loc) return { response: res, finalUrl: currentUrl };

      let nextUrl: string;
      try {
        nextUrl = loc.startsWith('http') ? loc : new URL(loc, currentUrl).href;
      } catch {
        nextUrl = loc;
      }

      if (nextUrl.startsWith('moodlemobile://') || nextUrl.startsWith('moodleapp://')) {
        return { response: res, finalUrl: nextUrl };
      }

      if (status === 301 || status === 302 || status === 303) {
        currentInit = {
          ...(init.fetch ? { fetch: init.fetch } : {}),
          ...(init.cookieAdapter ? { cookieAdapter: init.cookieAdapter } : {}),
          ...(init.useNativeCookies !== undefined ? { useNativeCookies: init.useNativeCookies } : {}),
          ...(init.timeoutMs !== undefined ? { timeoutMs: init.timeoutMs } : {}),
        };
      }
      currentUrl = nextUrl;
      continue;
    }
    return { response: res, finalUrl: i === 0 ? (res.url || currentUrl) : currentUrl };
  }
  throw new Error('Too many redirects');
}

export function tryExtractTokenFromUrl(url: string): string | null {
  if (!url) return null;
  const match = url.match(/(?:moodlemobile|moodleapp):\/\/token=([^&#\s]+)/i);
  if (!match) return null;
  try {
    let raw = match[1];
    try {
      raw = decodeURIComponent(raw);
    } catch {
      // Keep raw if not valid percent-encoding
    }
    // Support URL-safe base64 (- and _) and missing '=' padding
    let normalized = raw.replace(/-/g, '+').replace(/_/g, '/').replace(/\s+/g, '');
    const rem = normalized.length % 4;
    if (rem === 2) normalized += '==';
    else if (rem === 3) normalized += '=';
    if (!/^[A-Za-z0-9+/=]+$/.test(normalized)) return null;

    const decoded = atob(normalized);
    const parts = decoded.split(':::');
    return parts.length > 1 ? parts[1] : parts[0];
  } catch {
    return null;
  }
}

function assertTrustedNidpUrl(url: string): void {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error(`SSO Authentication failed: invalid SSO URL`);
  }
  if (parsed.protocol !== 'https:' || parsed.hostname.toLowerCase() !== 'nidp.tau.ac.il') {
    throw new Error(`Refusing to POST credentials to untrusted SSO host: ${parsed.protocol}//${parsed.hostname}`);
  }
}

export async function performLogin(
  jar: CookieJar,
  creds: MoodleCredentials,
  options?: ZoomRequestOptions
): Promise<string> {
  const reqOpts: ManagedInit = {
    ...(options?.fetch ? { fetch: options.fetch } : {}),
    ...(options?.cookieAdapter ? { cookieAdapter: options.cookieAdapter } : {}),
    ...(options?.useNativeCookies !== undefined ? { useNativeCookies: options.useNativeCookies } : {}),
    ...(options?.timeoutMs !== undefined ? { timeoutMs: options.timeoutMs } : {}),
  };
  const passport = Math.random().toString(36).substring(2, 15);
  const launchUrl = `https://moodle.tau.ac.il/admin/tool/mobile/launch.php?service=moodle_mobile_app&passport=${passport}`;

  const { response: res1, finalUrl: afterLaunch } = await mfetchFollow(jar, launchUrl, reqOpts);
  const earlyToken = tryExtractTokenFromUrl(afterLaunch);
  if (earlyToken) return earlyToken;

  let ssoUrl = afterLaunch;

  const html1 = await res1.text();
  const formMatch1 = html1.match(/<form[^>]+action=["']([^"']+)["']/i);
  if (formMatch1) {
    const action = decodeHTMLEntities(formMatch1[1]);
    try {
      ssoUrl = action.startsWith('http') ? action : new URL(action, ssoUrl || 'https://nidp.tau.ac.il').href;
    } catch {
      ssoUrl = new URL(action, 'https://nidp.tau.ac.il').href;
    }
    const initParams = new URLSearchParams();
    const inputTags = html1.match(/<input\b[^>]*>/gi) || [];
    for (const tag of inputTags) {
      const nameMatch = tag.match(/\bname=["']([^"']+)["']/i);
      const valMatch = tag.match(/\bvalue=["']([^"']*)["']/i);
      if (nameMatch) {
        initParams.append(decodeHTMLEntities(nameMatch[1]), valMatch ? decodeHTMLEntities(valMatch[1]) : '');
      }
    }
    const { finalUrl: afterInitForm } = await mfetchFollow(jar, ssoUrl, {
      ...reqOpts,
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: initParams.toString(),
    });
    const postInitToken = tryExtractTokenFromUrl(afterInitForm);
    if (postInitToken) return postInitToken;
    if (afterInitForm) ssoUrl = afterInitForm;
  }

  assertTrustedNidpUrl(ssoUrl);

  const { finalUrl: afterInitSeq } = await mfetchFollow(jar, ssoUrl, {
    ...reqOpts,
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: 'option=credential&initiateLoginSequence=true&isAjax=true',
  });
  if (afterInitSeq) ssoUrl = afterInitSeq;

  assertTrustedNidpUrl(ssoUrl);

  const credBody = [
    'option=credential',
    'isAjax=true',
    `Ecom_User_ID=${encodeURIComponent(creds.username)}`,
    `Ecom_User_Pid=${encodeURIComponent(creds.idNumber)}`,
    `Ecom_Password=${encodeURIComponent(creds.password)}`,
  ].join('&');

  const { response: credRes, finalUrl: afterCredUrl } = await mfetchFollow(jar, ssoUrl, {
    ...reqOpts,
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: credBody,
  });
  if (afterCredUrl) ssoUrl = afterCredUrl;

  const credText = await credRes.text();
  if (credText.replace(/\s/g, '').includes('"isError":true')) {
    throw new Error('SSO Authentication failed: invalid credentials');
  }

  const { response: samlRes, finalUrl: afterSamlGetUrl } = await mfetchFollow(jar, ssoUrl, reqOpts);
  if (afterSamlGetUrl) ssoUrl = afterSamlGetUrl;
  const html2 = await samlRes.text();

  const samlForms = html2.match(/<form\b[^>]*>[\s\S]*?<\/form>/gi) || [];
  const samlFormHtml = samlForms.find((f) => /\bname=["']SAMLResponse["']/i.test(f)) || html2;
  const actionMatch = samlFormHtml.match(/<form[^>]+action=["']([^"']+)["']/i);

  let samlResponse = '';
  let relayState = '';
  const samlInputs = samlFormHtml.match(/<input\b[^>]*>/gi) || [];
  for (const tag of samlInputs) {
    const nMatch = tag.match(/\bname=["']([^"']+)["']/i);
    const vMatch = tag.match(/\bvalue=["']([^"']*)["']/i);
    if (!nMatch || !vMatch) continue;
    const fieldName = decodeHTMLEntities(nMatch[1]);
    const fieldVal = decodeHTMLEntities(vMatch[1]);
    if (fieldName === 'SAMLResponse') samlResponse = fieldVal;
    else if (fieldName === 'RelayState') relayState = fieldVal;
  }

  if (!actionMatch || !samlResponse) {
    throw new Error('Failed to parse SAML assertion from SSO page');
  }

  const rawActionUrl = decodeHTMLEntities(actionMatch[1]);
  const actionUrl = rawActionUrl.startsWith('http') ? rawActionUrl : new URL(rawActionUrl, ssoUrl).href;

  const bodyParams = new URLSearchParams();
  bodyParams.append('SAMLResponse', samlResponse);
  if (relayState) bodyParams.append('RelayState', relayState);

  const { finalUrl } = await mfetchFollow(jar, actionUrl, {
    ...reqOpts,
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: bodyParams.toString(),
  });

  const token = tryExtractTokenFromUrl(finalUrl);
  if (!token) {
    throw new Error('Failed to extract Moodle mobile token from final redirect');
  }
  return token;
}

function parseLtiForm(html: string): { actionUrl: string; params: URLSearchParams } {
  const forms = html.match(/<form[\s\S]*?<\/form>/gi);
  if (!forms) throw new Error('No LTI launch form found in page');

  const ltiForm = forms.find(
    (f) =>
      f.includes('id="tool_launch_form"') ||
      f.includes("id='tool_launch_form'") ||
      f.includes('name="ltiLaunchForm"') ||
      f.includes("name='ltiLaunchForm'")
  );
  if (!ltiForm) throw new Error('LTI launch form (id=tool_launch_form) not found');

  const actionMatch = ltiForm.match(/\baction=["']([^"']+)["']/i);
  if (!actionMatch) throw new Error('LTI launch form action attribute not found');

  const actionUrl = decodeHTMLEntities(actionMatch[1]);

  const inputMatches = ltiForm.match(/<input\b[^>]+>/gi) || [];
  const params = new URLSearchParams();
  for (const input of inputMatches) {
    const nameMatch = input.match(/\bname=["']([^"']+)["']/i);
    if (!nameMatch) continue;
    const valueMatch = input.match(/\bvalue=["']([^"']*)["']/i);
    params.append(
      decodeHTMLEntities(nameMatch[1]),
      valueMatch ? decodeHTMLEntities(valueMatch[1]) : ''
    );
  }

  return { actionUrl, params };
}

export function parseAppConf(html: string): any {
  if (!html) return { ajaxHeaders: [] };
  // 1. Try matching JSON block for window.__appConf__
  const confMatch = html.match(/window\.__appConf__\s*=\s*(\{[\s\S]*?\});/);
  if (confMatch) {
    try {
      const parsed = JSON.parse(confMatch[1]);
      if (Array.isArray(parsed.ajaxHeaders)) {
        return { ajaxHeaders: parsed.ajaxHeaders };
      }
    } catch (_) {}
  }

  // 2. Extract ajaxHeaders block
  const headersBlockMatch = html.match(/["']?ajaxHeaders["']?\s*:\s*\[([\s\S]*?)\]/);
  if (headersBlockMatch) {
    const blockContent = headersBlockMatch[1];
    const ajaxHeaders: { key: string; value: string }[] = [];
    const objRegex = /\{([^{}]+)\}/g;
    let objMatch;
    while ((objMatch = objRegex.exec(blockContent)) !== null) {
      const item = objMatch[1];
      const keyMatch = item.match(/["']?key["']?\s*:\s*["']([^"']+)["']/);
      const valMatch = item.match(/["']?value["']?\s*:\s*["']([^"']+)["']/);
      if (keyMatch && valMatch) {
        ajaxHeaders.push({
          key: keyMatch[1],
          value: valMatch[1]
        });
      }
    }
    return { ajaxHeaders };
  }

  return { ajaxHeaders: [] };
}

export async function scrapeZoomMeetings(
  creds: MoodleCredentials,
  courseNumber: string
): Promise<LtiZoomMeeting[]> {
  const jar = new CookieJar();
  const token = await performLogin(jar, creds);

  // 1. Query the enrolled courses using WS API to find the target course ID
  const wsBaseUrl = 'https://moodle.tau.ac.il/webservice/rest/server.php';
  
  const apiCall = async (wsfunction: string, params: Record<string, any>) => {
    const allParams = {
      wstoken: token,
      wsfunction,
      moodlewsrestformat: 'json',
      ...params,
    };
    const urlParams = new URLSearchParams();
    for (const [k, v] of Object.entries(allParams)) {
      urlParams.append(k, String(v));
    }
    const res = await fetchWithTimeout(fetch, `${wsBaseUrl}?${urlParams.toString()}`, undefined, DEFAULT_FETCH_TIMEOUT_MS);
    if (!res.ok) throw new Error(`Moodle WS API failed: ${res.statusText}`);
    const data = await res.json();
    if (data && typeof data === 'object' && ('exception' in data || 'errorcode' in data)) {
      throw new Error(data.message || data.errorcode || 'Moodle WS API error');
    }
    return data;
  };

  const siteInfo = await apiCall('core_webservice_get_site_info', {});
  const coursesResponse = await apiCall('core_enrol_get_users_courses', { userid: siteInfo.userid });
  
  if (!Array.isArray(coursesResponse)) {
    throw new Error('Unexpected response format from enrolled courses API');
  }

  // Find course matching number
  const normalizedCourseNum = courseNumber.replace(/\D/g, ''); // strip dashes/dots
  const trimmedCourseNumber = courseNumber.trim();
  const targetCourse = coursesResponse.find(c => {
    const idNum = String(c.idnumber || '').replace(/\D/g, '');
    const fullname = String(c.fullname || '');
    return (
      (normalizedCourseNum.length > 0 && idNum.includes(normalizedCourseNum)) ||
      (trimmedCourseNumber.length > 0 && fullname.includes(trimmedCourseNumber))
    );
  });

  if (!targetCourse) {
    throw new Error(`Course matching number "${courseNumber}" was not found among enrolled courses.`);
  }

  // 2. Fetch course contents to locate ZOOM LTI module
  const contents = await apiCall('core_course_get_contents', { courseid: targetCourse.id });
  let zoomModule: any = null;
  
  if (Array.isArray(contents)) {
    for (const section of contents) {
      if (!section.modules) continue;
      for (const m of section.modules) {
        if (m.modname === 'lti' && isZoomOrMeetingName(m.name || '')) {
          zoomModule = m;
          break;
        }
      }
      if (zoomModule) break;
    }
  }

  if (!zoomModule) {
    throw new Error(`Zoom LTI activity was not found in the course "${targetCourse.fullname}"`);
  }

  return scrapeZoomMeetingsWithToken(token, zoomModule.instance, 'https://moodle.tau.ac.il', zoomModule.id, jar);
}

/**
 * Parses a Zoom meeting date-time string into a UTC Date.
 *
 * Crucial Zoom LTI API Detail:
 * Zoom's LTI API (`applications.zoom.us/api/v1/lti/rich/meeting/...`) ALWAYS returns
 * `startTime` in UTC as a SQL-formatted string (e.g. "2026-11-17 10:00:00").
 * Even when the JSON payload includes `"timezone": "Asia/Jerusalem"` or another zone,
 * that field only reflects the host's display preference. The actual timestamp in
 * `startTime` is already UTC.
 *
 * In standard JavaScript, passing "YYYY-MM-DD HH:mm:ss" without 'Z' to `new Date()`
 * parses the string in the client's local timezone (e.g. UTC+2 in Israel), which shifts
 * the time by the local offset.
 *
 * By ensuring the datetime string ends with 'Z' (or handling explicit offsets),
 * the timestamp is accurately treated as UTC, allowing the browser's standard
 * `.toLocaleString()` / `.toLocaleTimeString()` to format it correctly in the
 * user's local timezone.
 */
export function parseDateTimeInZone(dateStr: string): Date {
  const cleanStr = dateStr.trim().replace(' ', 'T');

  // If cleanStr already has an explicit offset or UTC indicator ('Z' or '+02:00' or '-05:00')
  if (/[zZ]$|[+-]\d{2}(?::?\d{2})?$/.test(cleanStr)) {
    return new Date(cleanStr);
  }

  // Zoom LTI API always outputs startTime in UTC. Append 'Z' to prevent JavaScript
  // from parsing it as a local device timestamp.
  return new Date(cleanStr.endsWith('Z') ? cleanStr : cleanStr + 'Z');
}

export function parseZoomHumanDateTime(rawStr: string, referenceDate: Date = new Date()): Date | undefined {
  if (!rawStr) return undefined;
  const clean = rawStr
    .replace(/\(recurring\)/gi, '')
    .replace(/\s+/g, ' ')
    .trim();

  // Try standard parsing first if it looks like an ISO / standard format
  if (/^\d{4}-\d{2}-\d{2}/.test(clean)) {
    const std = parseDateTimeInZone(clean);
    if (!isNaN(std.getTime()) && std.getTime() > 0) return std;
  }

  // Handle "Tomorrow 7:05 AM", "Tomorrow at 7:05 AM"
  const tomorrowMatch = clean.match(/^tomorrow\s*(?:at\s*)?(\d{1,2}):(\d{2})(?:\s*(am|pm))?/i);
  if (tomorrowMatch) {
    const d = new Date(referenceDate);
    d.setDate(d.getDate() + 1);
    let hours = parseInt(tomorrowMatch[1], 10);
    const minutes = parseInt(tomorrowMatch[2], 10);
    const meridiem = tomorrowMatch[3]?.toLowerCase();
    if (meridiem === 'pm' && hours < 12) hours += 12;
    if (meridiem === 'am' && hours === 12) hours = 0;
    d.setHours(hours, minutes, 0, 0);
    return d;
  }

  // Handle "Today 8:05 AM"
  const todayMatch = clean.match(/^today\s*(?:at\s*)?(\d{1,2}):(\d{2})(?:\s*(am|pm))?/i);
  if (todayMatch) {
    const d = new Date(referenceDate);
    let hours = parseInt(todayMatch[1], 10);
    const minutes = parseInt(todayMatch[2], 10);
    const meridiem = todayMatch[3]?.toLowerCase();
    if (meridiem === 'pm' && hours < 12) hours += 12;
    if (meridiem === 'am' && hours === 12) hours = 0;
    d.setHours(hours, minutes, 0, 0);
    return d;
  }

  // Handle "Thu, Nov 12 4:00 AM", "Thursday, November 12, 2026 4:00 AM", "Nov 12 4:00 AM"
  const dateMatch = clean.match(
    /(?:[a-zA-Z]+,\s*)?([a-zA-Z]{3,9})\s+(\d{1,2})(?:,?\s*(\d{4}))?\s*(?:at\s*)?(\d{1,2}):(\d{2})(?:\s*(am|pm))?/i
  );
  if (dateMatch) {
    const monthMap: Record<string, number> = {
      jan: 0, january: 0,
      feb: 1, february: 1,
      mar: 2, march: 2,
      apr: 3, april: 3,
      may: 4,
      jun: 5, june: 5,
      jul: 6, july: 6,
      aug: 7, august: 7,
      sep: 8, sept: 8, september: 8,
      oct: 9, october: 9,
      nov: 10, november: 10,
      dec: 11, december: 11,
    };
    const monthIdx = monthMap[dateMatch[1].toLowerCase()];
    if (monthIdx !== undefined) {
      const day = parseInt(dateMatch[2], 10);
      const year = dateMatch[3] ? parseInt(dateMatch[3], 10) : referenceDate.getFullYear();
      let hours = parseInt(dateMatch[4], 10);
      const minutes = parseInt(dateMatch[5], 10);
      const meridiem = dateMatch[6]?.toLowerCase();
      if (meridiem === 'pm' && hours < 12) hours += 12;
      if (meridiem === 'am' && hours === 12) hours = 0;
      const candidate = new Date(year, monthIdx, day, hours, minutes, 0, 0);
      if (!dateMatch[3]) {
        const halfYearMs = 180 * 24 * 60 * 60 * 1000;
        const diff = candidate.getTime() - referenceDate.getTime();
        if (diff < -halfYearMs) {
          candidate.setFullYear(year + 1);
        } else if (diff > halfYearMs) {
          candidate.setFullYear(year - 1);
        }
      }
      return candidate;
    }
  }

  const std = parseDateTimeInZone(clean);
  if (!isNaN(std.getTime()) && std.getTime() > 0) return std;

  return undefined;
}

/**
 * Extracts Zoom meetings from server-rendered HTML tables or embedded snippets
 * (e.g. Moodle mod_zoom / mod_lti view page or Zoom LTI HTML).
 */
export function extractZoomMeetingsFromHtml(html: string, referenceDate: Date = new Date()): LtiZoomMeeting[] {
  if (!html) return [];
  const results: LtiZoomMeeting[] = [];
  const seenKeys = new Set<string>();

  const tableMatches = Array.from(html.matchAll(/<table\b[^>]*>[\s\S]*?<\/table>/gi)).map((m) => m[0]);
  const containers = tableMatches.length > 0 ? tableMatches : [html];

  for (const container of containers) {
    const hasTableZoomContext =
      /<th\b[^>]*>[\s\S]*?(?:meeting\s*id|מזהה\s*פגישה|zoom|זום)[\s\S]*?<\/th>/i.test(container) ||
      /\b(?:id|class)=["'][^"']*zoom[^"']*["']/i.test(container);

    const rowMatches = container.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi);
    for (const rm of rowMatches) {
      const row = rm[1];
      const cells = Array.from(row.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)).map((m) =>
        decodeHTMLEntities(
          m[1]
            .replace(/<br\s*\/?>/gi, ' ')
            .replace(/<[^>]+>/g, ' ')
            .replace(/\s+/g, ' ')
            .trim()
        )
      );
      if (cells.length === 0) continue;

      let matchedIdRaw = '';
      let rawId = '';
      for (const cell of cells) {
        const idMatch = cell.match(/\b(\d{3}[\s-]*\d{3,4}[\s-]*\d{4})\b/) || cell.match(/\b(\d{9,11})\b/);
        if (idMatch) {
          const candidate = idMatch[1].replace(/[\s-]/g, '');
          if (/^\d{9,11}$/.test(candidate)) {
            matchedIdRaw = idMatch[1];
            rawId = candidate;
            break;
          }
        }
      }
      if (!rawId) continue;

      let joinUrl = '';
      const anchorMatches = row.matchAll(/href=["']([^"']+)["']/gi);
      for (const am of anchorMatches) {
        const href = decodeHTMLEntities(am[1]);
        if (isZoomJoinUrl(href, rawId)) {
          joinUrl = href;
          break;
        }
      }

      const hasRowZoomContext =
        Boolean(joinUrl) ||
        cells.some((cell) => /\b(?:join|invitation|recurring|zoom)\b|הצטרף|הצטרפות|הזמנה|זום/i.test(cell)) ||
        /https?:\/\/[a-zA-Z0-9.\-]*zoom\.(?:us|com|gov)\//i.test(row);

      if (!hasRowZoomContext && !hasTableZoomContext) continue;

      let topic = '';
      let startTimeRaw = '';

      for (const cell of cells) {
        if (!cell) continue;
        if (cell.includes(matchedIdRaw) || cell.replace(/[\s-]/g, '').includes(rawId)) continue;
        if (/^(?:join|invitation|delete|edit|start|details|הצטרף|הזמנה|הצטרפות)$/i.test(cell)) continue;

        if (
          /\b(?:recurring|tomorrow|yesterday|today|mon|tue|wed|thu|fri|sat|sun|jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec|january|february|march|april|june|july|august|september|october|november|december)\b/i.test(cell) ||
          /\b\d{1,2}:\d{2}\s*(?:am|pm)\b/i.test(cell)
        ) {
          if (!startTimeRaw) startTimeRaw = cell;
          continue;
        }

        if (!topic) {
          topic = cell;
        }
      }

      const pwdMatch = row.match(/[?&]pwd=([a-zA-Z0-9._-]+)/i);
      const password = pwdMatch ? pwdMatch[1] : undefined;

      if (!joinUrl) {
        joinUrl = `https://tau-ac-il.zoom.us/j/${rawId}${password ? `?pwd=${encodeURIComponent(password)}` : ''}`;
      }

      const parsedDate = startTimeRaw ? parseZoomHumanDateTime(startTimeRaw, referenceDate) : undefined;
      const startTimeIso = parsedDate && !isNaN(parsedDate.getTime()) ? parsedDate.toISOString() : undefined;
      const dedupKey = `${rawId}_${startTimeIso || ''}`;
      if (seenKeys.has(dedupKey)) continue;
      seenKeys.add(dedupKey);

      results.push({
        topic: topic || `Meeting ${rawId}`,
        meetingId: rawId,
        meetingNumber: rawId,
        startTime: startTimeIso,
        joinUrl,
        password,
        isUpcoming: true,
      });
    }
  }

  return results;
}

/**
 * Normalizes and validates a Zoom meeting startTime from the LTI Rich API.
 *
 * Why weird/unrelated hours happen:
 * 1. In Zoom's API, "Recurring meeting with no fixed time" (`type === 3`), Instant meetings (`type === 1`),
 *    and Personal Meeting Rooms (`type === 4`) populate `startTime` with the timestamp when the lecturer
 *    created/saved the room in Moodle (e.g. `02:37:41` or `23:14:52`), which is completely unrelated to class hours.
 * 2. Scheduled Zoom meetings (`type === 2` or `type === 8`) can only be scheduled on 5-minute intervals with `:00` seconds.
 *    Any timestamp with non-zero seconds or non-5-minute granularity is a creation/instant-launch artifact.
 * 3. Zoom LTI Rich API returns UTC date-time strings (e.g. "YYYY-MM-DD HH:mm:ss") without a 'Z' suffix.
 *    They are normalized to UTC ISO strings so the browser can format them in the user's local timezone.
 */
export function normalizeZoomStartTime(
  m: any,
  isUpcoming = true,
  referenceDate: Date = new Date()
): string | undefined {
  if (!m) return undefined;

  const raw =
    m.startTime !== undefined && m.startTime !== null && m.startTime !== ''
      ? m.startTime
      : m.start_time;

  if (raw === undefined || raw === null || raw === '') {
    return undefined;
  }

  // Filter out non-scheduled meeting types:
  // Zoom meeting types: 1 = Instant, 2 = Scheduled, 3 = Recurring with no fixed time, 4 = PMI, 8 = Recurring with fixed time
  if (m.type !== undefined && m.type !== null && ![2, 8].includes(Number(m.type))) {
    return undefined;
  }
  if (m.noFixedTime === true || m.recurrence?.type === 4) {
    return undefined;
  }

  let date: Date;

  if (typeof raw === 'number') {
    // Handle Unix seconds vs milliseconds
    const ms = raw < 1e11 ? raw * 1000 : raw;
    date = new Date(ms);
  } else if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return undefined;
    if (/^\d+$/.test(trimmed)) {
      const num = Number(trimmed);
      date = new Date(num < 1e11 ? num * 1000 : num);
    } else {
      date = parseZoomHumanDateTime(trimmed, referenceDate) || parseDateTimeInZone(trimmed);
    }
  } else if (raw instanceof Date) {
    date = raw;
  } else {
    return undefined;
  }

  const timeMs = date.getTime();
  if (isNaN(timeMs) || timeMs <= 0) {
    return undefined;
  }

  // Scheduled Zoom meetings are always aligned to 5-minute boundaries with 0 seconds.
  // Creation timestamps on "No Fixed Time" rooms almost always have arbitrary minutes/seconds (e.g. 14:23:47).
  if (date.getUTCSeconds() !== 0 || date.getUTCMinutes() % 5 !== 0) {
    return undefined;
  }

  // If this came from the `previous` meetings list and ended more than 3 hours ago,
  // strip the timestamp so an old finished session doesn't show a stale hour on the room card.
  const durationMinutes = Number(m.duration) > 0 ? Number(m.duration) : 120;
  const endTimeMs = timeMs + durationMinutes * 60 * 1000;
  if (!isUpcoming && endTimeMs + 3 * 60 * 60 * 1000 < referenceDate.getTime()) {
    return undefined;
  }

  return date.toISOString();
}

let zoomLtiMutexTail: Promise<void> = Promise.resolve();

async function withZoomLtiMutex<T>(fn: () => Promise<T>): Promise<T> {
  const prev = zoomLtiMutexTail;
  let release!: () => void;
  zoomLtiMutexTail = new Promise<void>((resolve) => {
    release = resolve;
  });
  await prev;
  try {
    return await fn();
  } finally {
    release();
  }
}

/**
 * Extracts balanced `[...]` JSON arrays from a script string that contain Zoom meeting keys,
 * avoiding greedy cross-array regex matches.
 */
function extractBalancedMeetingArrays(scriptContent: string): any[][] {
  const arrays: any[][] = [];
  const startRegex = /\[\s*\{/g;
  let match: RegExpExecArray | null;

  // Scan candidate `[{` offsets directly so arbitrary preceding JS (e.g. /"/g) cannot break string state
  while ((match = startRegex.exec(scriptContent)) !== null) {
    const start = match.index;
    let depth = 0;
    let inString = false;
    let escaped = false;

    for (let i = start; i < scriptContent.length; i++) {
      const ch = scriptContent[i];
      if (inString) {
        if (escaped) {
          escaped = false;
        } else if (ch === '\\') {
          escaped = true;
        } else if (ch === '"') {
          inString = false;
        }
        continue;
      }

      if (ch === '"') {
        inString = true;
      } else if (ch === '[') {
        depth++;
      } else if (ch === ']') {
        depth--;
        if (depth === 0) {
          const candidate = scriptContent.slice(start, i + 1);
          if (/"(?:topic|meetingNumber|meetingId|joinUrl)"/.test(candidate)) {
            try {
              const parsed = JSON.parse(candidate);
              if (Array.isArray(parsed)) {
                arrays.push(parsed);
                startRegex.lastIndex = i + 1;
              }
            } catch {
              // Ignore non-JSON JS array fragments
            }
          }
          break;
        }
      }
    }
  }

  return arrays;
}

export async function scrapeZoomMeetingsWithToken(
  token: string,
  instanceId: number,
  baseUrl = 'https://moodle.tau.ac.il',
  cmid?: number,
  jar?: CookieJar | null,
  modname = 'lti',
  options?: ZoomRequestOptions
): Promise<LtiZoomMeeting[]> {
  const cleanBaseUrl = baseUrl.replace(/\/+$/, '');
  const meetings: LtiZoomMeeting[] = [];
  const seenMeetingKeys = new Set<string>();
  const reqOpts: ManagedInit = {
    ...(options?.fetch ? { fetch: options.fetch } : {}),
    ...(options?.cookieAdapter ? { cookieAdapter: options.cookieAdapter } : {}),
    ...(options?.useNativeCookies !== undefined ? { useNativeCookies: options.useNativeCookies } : {}),
    ...(options?.timeoutMs !== undefined ? { timeoutMs: options.timeoutMs } : {}),
  };

  const addParsedMeetings = (list: LtiZoomMeeting[]) => {
    for (const m of list) {
      if (!m || !m.joinUrl || !isZoomJoinUrl(m.joinUrl, m.meetingNumber)) continue;
      const key = m.meetingNumber || m.joinUrl;
      const uniqueKey = m.startTime ? `${key}_${m.startTime}` : key;
      if (!seenMeetingKeys.has(uniqueKey)) {
        seenMeetingKeys.add(uniqueKey);
        meetings.push(m);
      }
    }
  };

  const isSharedCookieMode =
    isBrowserEnvironment() || reqOpts.useNativeCookies === true || Boolean(reqOpts.cookieAdapter);
  const zoomJar = !isBrowserEnvironment() && jar ? jar.clone() : (jar || new CookieJar());
  const targetCmid = cmid || instanceId;

  let endpoint: string | undefined;
  const ltiParams = new URLSearchParams();

  // 1. For mod_lti, try pure-REST mod_lti_get_tool_launch_data FIRST (instanceId first, then cmid)
  if (modname === 'lti' && token) {
    const wsUrl = `${cleanBaseUrl}/webservice/rest/server.php`;
    const candidateToolIds = [instanceId, cmid].filter((id): id is number => typeof id === 'number' && !isNaN(id) && id > 0);
    const uniqueCandidateIds = Array.from(new Set(candidateToolIds));

    for (const tid of uniqueCandidateIds) {
      try {
        const urlParams = new URLSearchParams({
          wstoken: token,
          wsfunction: 'mod_lti_get_tool_launch_data',
          moodlewsrestformat: 'json',
          toolid: String(tid),
        });

        const wsFetch = options?.fetch ?? fetch;
        const wsFullUrl = `${wsUrl}?${urlParams.toString()}`;
        const wsInit: RequestInit | undefined =
          !isBrowserEnvironment() && options?.userAgent !== ''
            ? { headers: { 'User-Agent': options?.userAgent ?? 'MoodleMobile' } }
            : undefined;
        const res = await fetchWithTimeout(wsFetch, wsFullUrl, wsInit, options?.timeoutMs ?? DEFAULT_FETCH_TIMEOUT_MS);
        if (res.ok) {
          const data = await res.json();
          if (!data.exception && data.endpoint) {
            endpoint = data.endpoint;
            if (Array.isArray(data.parameters)) {
              data.parameters.forEach((p: any) => {
                if (p && p.name) ltiParams.append(p.name, p.value ?? '');
              });
            }
            break;
          }
        }
      } catch (_) {}
    }
  }

  // 2. Fetch Moodle view page: /mod/${modname}/view.php?id=${targetCmid}
  // (Always for non-LTI modules like mod_zoom; fallback for mod_lti only if REST launch failed)
  if (targetCmid && (modname !== 'lti' || !endpoint)) {
    try {
      const viewUrl = `${cleanBaseUrl}/mod/${modname}/view.php?id=${targetCmid}`;
      const { response: viewRes } = await mfetchFollow(zoomJar, viewUrl, reqOpts);
      if (viewRes.ok) {
        const viewHtml = await viewRes.text();

        // 2a. Table rows directly on view.php (e.g. mod_zoom)
        const tableMeetings = extractZoomMeetingsFromHtml(viewHtml);
        if (tableMeetings.length > 0) {
          addParsedMeetings(tableMeetings);
        }

        // 2b. Embedded Zoom URLs
        const embeddedLinks = extractZoomLinksFromHtml(viewHtml);
        for (const el of embeddedLinks) {
          const parsed = parseZoomUrl(el.url);
          if (isZoomJoinUrl(parsed.meetingUrl, parsed.meetingNumber)) {
            addParsedMeetings([
              {
                topic: el.title || (parsed.meetingNumber ? `Meeting ${parsed.meetingNumber}` : 'Zoom Meeting'),
                meetingId: parsed.meetingNumber || '',
                meetingNumber: parsed.meetingNumber || '',
                joinUrl: parsed.meetingUrl,
                password: parsed.password,
                isUpcoming: true,
              },
            ]);
          }
        }

        // 2c. Check if viewHtml has an LTI launch form
        try {
          const parsedForm = parseLtiForm(viewHtml);
          if (parsedForm && parsedForm.actionUrl) {
            endpoint = parsedForm.actionUrl;
            parsedForm.params.forEach((v, k) => ltiParams.append(k, v));
          }
        } catch (_) {}

        // 2d. Check if viewHtml embeds an iframe (contentframe -> launch.php or applications.zoom.us)
        const iframeMatch = viewHtml.match(/<iframe[^>]+src=["']([^"']+)["']/i);
        if (iframeMatch) {
          try {
            const rawSrc = decodeHTMLEntities(iframeMatch[1]);
            const iframeUrl = rawSrc.startsWith('http') ? rawSrc : new URL(rawSrc, viewUrl).href;
            const { response: iframeRes } = await mfetchFollow(zoomJar, iframeUrl, reqOpts);
            if (iframeRes.ok) {
              const iframeHtml = await iframeRes.text();

              const iframeTableMeetings = extractZoomMeetingsFromHtml(iframeHtml);
              if (iframeTableMeetings.length > 0) {
                addParsedMeetings(iframeTableMeetings);
              }

              const iframeLinks = extractZoomLinksFromHtml(iframeHtml);
              for (const el of iframeLinks) {
                const parsed = parseZoomUrl(el.url);
                if (isZoomJoinUrl(parsed.meetingUrl, parsed.meetingNumber)) {
                  addParsedMeetings([
                    {
                      topic: el.title || (parsed.meetingNumber ? `Meeting ${parsed.meetingNumber}` : 'Zoom Meeting'),
                      meetingId: parsed.meetingNumber || '',
                      meetingNumber: parsed.meetingNumber || '',
                      joinUrl: parsed.meetingUrl,
                      password: parsed.password,
                      isUpcoming: true,
                    },
                  ]);
                }
              }

              if (!endpoint) {
                try {
                  const parsedIframeForm = parseLtiForm(iframeHtml);
                  if (parsedIframeForm && parsedIframeForm.actionUrl) {
                    endpoint = parsedIframeForm.actionUrl;
                    parsedIframeForm.params.forEach((v, k) => ltiParams.append(k, v));
                  }
                } catch (_) {}
              }
            }
          } catch (_) {}
        }
      }
    } catch (viewErr) {
      console.warn(`[ZoomScraper] Failed to fetch Moodle view page for cmid ${targetCmid}:`, viewErr);
    }
  }

  // 3. Fallback to /mod/lti/launch.php?id={cmid}&triggerview=0 if still no endpoint
  if (!endpoint && modname === 'lti' && targetCmid) {
    try {
      const launchUrl = `${cleanBaseUrl}/mod/lti/launch.php?id=${targetCmid}&triggerview=0`;
      const { response: launchRes } = await mfetchFollow(zoomJar, launchUrl, reqOpts);
      if (launchRes.ok) {
        const launchHtml = await launchRes.text();
        const launchTableMeetings = extractZoomMeetingsFromHtml(launchHtml);
        if (launchTableMeetings.length > 0) {
          addParsedMeetings(launchTableMeetings);
        }
        try {
          const parsedForm = parseLtiForm(launchHtml);
          if (parsedForm && parsedForm.actionUrl) {
            endpoint = parsedForm.actionUrl;
            parsedForm.params.forEach((val, key) => ltiParams.append(key, val));
          }
        } catch (_) {}
      }
    } catch (_) {}
  }

  // 4. If endpoint was found, POST to Zoom LTI endpoint and fetch LTI API
  if (endpoint) {
    const targetEndpoint = endpoint;
    const executeZoomLtiLaunch = async () => {
      let zoomHtml = '';
      try {
        const { response: zoomRes } = await mfetchFollow(zoomJar, targetEndpoint, {
          ...reqOpts,
          method: 'POST',
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded',
            'User-Agent':
              'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
          },
          body: ltiParams.toString(),
        });
        if (zoomRes.ok) {
          zoomHtml = await zoomRes.text();
        }
      } catch (postErr: any) {
        console.warn('[ZoomScraper] POST to Zoom LTI endpoint failed:', postErr);
      }

      if (zoomHtml) {
        // 4a. JSON blocks inside scripts
        const jsonMatches = zoomHtml.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/gi);
        for (const sm of jsonMatches) {
          const parsedArrays = extractBalancedMeetingArrays(sm[1]);
          for (const parsed of parsedArrays) {
            for (const item of parsed) {
              if (!item || typeof item !== 'object') continue;
              const num = String(item.meetingNumber || item.meetingId || item.id || '').replace(/[\s-]/g, '');
              const url = item.joinUrl || item.join_url || (num ? `https://tau-ac-il.zoom.us/j/${num}` : '');
              if (url && isZoomJoinUrl(url, num)) {
                addParsedMeetings([
                  {
                    topic: item.topic || item.title || (num ? `Meeting ${num}` : 'Zoom Meeting'),
                    meetingId: num,
                    meetingNumber: num,
                    startTime: normalizeZoomStartTime(item, true),
                    joinUrl: url,
                    password: item.password,
                    isUpcoming: true,
                  },
                ]);
              }
            }
          }
        }

        // 4b. Table rows from Zoom HTML
        const zoomTableMeetings = extractZoomMeetingsFromHtml(zoomHtml);
        if (zoomTableMeetings.length > 0) {
          addParsedMeetings(zoomTableMeetings);
        }

        // 4c. Embedded Zoom links
        const embeddedLinks = extractZoomLinksFromHtml(zoomHtml);
        for (const el of embeddedLinks) {
          const parsed = parseZoomUrl(el.url);
          if (isZoomJoinUrl(parsed.meetingUrl, parsed.meetingNumber)) {
            addParsedMeetings([
              {
                topic: el.title || (parsed.meetingNumber ? `Meeting ${parsed.meetingNumber}` : 'Zoom Meeting'),
                meetingId: parsed.meetingNumber || '',
                meetingNumber: parsed.meetingNumber || '',
                joinUrl: parsed.meetingUrl,
                password: parsed.password,
                isUpcoming: true,
              },
            ]);
          }
        }

        // 4d. Zoom LTI Rich API calls (with bounded pagination up to 5 pages)
        const appConf = parseAppConf(zoomHtml);
        const ajaxHeaders: Record<string, string> = {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
          Accept: 'application/json, text/plain, */*',
        };
        if (appConf?.ajaxHeaders) {
          for (const h of appConf.ajaxHeaders) {
            ajaxHeaders[h.key] = h.value;
          }
        }

        const MAX_LTI_PAGES = 5;
        const fetchLtiApi = async (apiUrl: string, isUpcoming: boolean) => {
          let fetchedCount = 0;
          let knownTotal = 0;
          for (let page = 1; page <= MAX_LTI_PAGES; page++) {
            try {
              const pageUrlObj = new URL(apiUrl);
              pageUrlObj.searchParams.set('page', String(page));
              pageUrlObj.searchParams.set('total', String(knownTotal));

              const apiRes = await mfetch(zoomJar, pageUrlObj.toString(), { ...reqOpts, method: 'GET', headers: ajaxHeaders });
              if (!apiRes.ok) break;
              const data = await apiRes.json();
              const list = data?.result?.list;
              if (!Array.isArray(list) || list.length === 0) break;

              for (const m of list) {
                const num = String(m.meetingNumber || m.meetingId || m.id || '').replace(/[\s-]/g, '');
                const url = m.joinUrl || m.join_url || (num ? `https://tau-ac-il.zoom.us/j/${num}` : '');
                if (url && isZoomJoinUrl(url, num)) {
                  addParsedMeetings([
                    {
                      topic: m.topic || m.title || (num ? `Meeting ${num}` : 'Zoom Meeting'),
                      meetingId: num,
                      meetingNumber: num,
                      startTime: normalizeZoomStartTime(m, isUpcoming),
                      joinUrl: url,
                      password: m.password,
                      isUpcoming,
                    },
                  ]);
                }
              }

              fetchedCount += list.length;
              const total = Number(data?.result?.total ?? 0);
              if (!Number.isFinite(total) || total <= 0 || fetchedCount >= total) break;
              knownTotal = total;
            } catch {
              break;
            }
          }
        };

        await Promise.all([
          fetchLtiApi('https://applications.zoom.us/api/v1/lti/rich/meeting/upComing/COURSE/all?page=1&total=0', true),
          fetchLtiApi('https://applications.zoom.us/api/v1/lti/rich/meeting/previous/COURSE/all?page=1&total=0', false),
        ]);
      }
    };

    if (isSharedCookieMode) {
      await withZoomLtiMutex(executeZoomLtiLaunch);
    } else {
      await executeZoomLtiLaunch();
    }
  }

  return meetings;
}

/**
 * Collapses recurring Zoom meetings (sharing the same room/meeting number or URL)
 * into a single meeting representing the currently active or closest upcoming session
 * (or the latest past session).
 * Sorts active/upcoming sessions chronologically, then non-timestamped, then past sessions.
 */
export function collapseRecurringMeetings(meetings: ZoomMeeting[], referenceDate: Date = new Date()): ZoomMeeting[] {
  const groups = new Map<string, ZoomMeeting[]>();

  for (const m of meetings || []) {
    if (!m || !m.meetingUrl) continue;
    const key = `${m.courseId || m.courseName}_${m.meetingNumber || m.meetingUrl}`;
    if (!groups.has(key)) {
      groups.set(key, []);
    }
    groups.get(key)!.push(m);
  }

  const result: ZoomMeeting[] = [];
  const refTime = referenceDate.getTime();
  const activeWindowMs = 2 * 60 * 60 * 1000; // 2 hours active meeting window

  const isActiveOrFuture = (timeMs: number) => timeMs + activeWindowMs >= refTime;

  for (const [, list] of groups.entries()) {
    if (list.length === 1) {
      result.push(list[0]);
      continue;
    }

    // 1. Find currently active or upcoming meetings (startTime + 2h >= refTime)
    const activeOrFuture = list.filter((m) => {
      if (!m.startTime) return false;
      const t = new Date(m.startTime).getTime();
      return !isNaN(t) && isActiveOrFuture(t);
    });
    if (activeOrFuture.length > 0) {
      // Sort ascending (currently active or nearest upcoming first)
      activeOrFuture.sort((a, b) => new Date(a.startTime!).getTime() - new Date(b.startTime!).getTime());
      result.push(activeOrFuture[0]);
      continue;
    }

    // 2. If no active/upcoming, find most recent past meeting (startTime + 2h < refTime)
    const past = list.filter((m) => {
      if (!m.startTime) return false;
      const t = new Date(m.startTime).getTime();
      return !isNaN(t) && !isActiveOrFuture(t);
    });
    if (past.length > 0) {
      // Sort descending (latest past first)
      past.sort((a, b) => new Date(b.startTime!).getTime() - new Date(a.startTime!).getTime());
      result.push(past[0]);
      continue;
    }

    // 3. Meetings without startTime
    result.push(list[0]);
  }

  // Sort: active/upcoming first (chronological), then undated, then past
  return result.sort((a, b) => {
    const validTimeA = a.startTime ? new Date(a.startTime).getTime() : NaN;
    const validTimeB = b.startTime ? new Date(b.startTime).getTime() : NaN;
    const hasTimeA = !isNaN(validTimeA);
    const hasTimeB = !isNaN(validTimeB);

    const isFutureA = hasTimeA && isActiveOrFuture(validTimeA);
    const isFutureB = hasTimeB && isActiveOrFuture(validTimeB);

    if (isFutureA && isFutureB) {
      return validTimeA - validTimeB;
    }
    if (isFutureA !== isFutureB) return isFutureA ? -1 : 1;

    // Undated rooms come before past meetings
    if (!hasTimeA && hasTimeB) return -1;
    if (hasTimeA && !hasTimeB) return 1;

    if (hasTimeA && hasTimeB && validTimeA !== validTimeB) {
      return validTimeB - validTimeA;
    }

    return (a.title || '').localeCompare(b.title || '');
  });
}

