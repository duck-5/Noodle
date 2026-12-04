import { CookieJar, mfetch, mfetchFollow } from './zoomScraper.js';
import {
  CookieAdapter,
  FORMAT_STATE_TIMEOUT_MS,
  FetchFn,
  fetchWithTimeout,
  isBrowserEnvironment,
} from './runtimeEnv.js';

export interface ParsedSectionState {
  parentSectionId: number | null;
  level: 0 | 1;
  sectionUrl?: string;
}

export interface ParsedCourseFormatState {
  sections: Map<number, ParsedSectionState>;
  lockedCmids?: Set<number>;
}

export async function fetchSesskeyFromJar(
  jar: CookieJar,
  instanceBaseUrl: string,
  options?: { fetch?: FetchFn; cookieAdapter?: CookieAdapter; useNativeCookies?: boolean; timeoutMs?: number }
): Promise<string | null> {
  try {
    const targetUrl = `${instanceBaseUrl.replace(/\/$/, '')}/my/`;
    const { response, finalUrl } = await mfetchFollow(jar, targetUrl, {
      ...(options?.fetch ? { fetch: options.fetch } : {}),
      ...(options?.cookieAdapter ? { cookieAdapter: options.cookieAdapter } : {}),
      ...(options?.useNativeCookies !== undefined ? { useNativeCookies: options.useNativeCookies } : {}),
      timeoutMs: options?.timeoutMs ?? FORMAT_STATE_TIMEOUT_MS,
    });
    if (!response.ok) return null;
    if (finalUrl.includes('/login/') || finalUrl.includes('nidp.tau.ac.il')) return null;
    const html = await response.text();
    if (/id=["']login["']|name=["']Ecom_User_ID["']/i.test(html)) return null;
    const match = html.match(/["']sesskey["']\s*:\s*["']([A-Za-z0-9]+)["']/i) ||
      html.match(/sesskey=([A-Za-z0-9]+)/i);
    return match ? match[1] : null;
  } catch {
    return null;
  }
}

export async function fetchCourseFormatState(options: {
  instanceBaseUrl: string;
  courseId: number;
  sesskey: string;
  jar?: CookieJar;
  fetch?: FetchFn;
  cookieAdapter?: CookieAdapter;
  useNativeCookies?: boolean;
  timeoutMs?: number;
}): Promise<ParsedCourseFormatState | null> {
  const { instanceBaseUrl, courseId, sesskey, jar } = options;
  if (!sesskey || !courseId) return null;

  try {
    const url = `${instanceBaseUrl.replace(/\/$/, '')}/lib/ajax/service.php?sesskey=${encodeURIComponent(sesskey)}&info=core_courseformat_get_state`;
    const body = JSON.stringify([
      {
        index: 0,
        methodname: 'core_courseformat_get_state',
        args: { courseid: courseId },
      },
    ]);
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    };

    const timeoutMs = options.timeoutMs ?? FORMAT_STATE_TIMEOUT_MS;
    let res: Response;
    if (jar || (!isBrowserEnvironment() && (options.cookieAdapter || options.useNativeCookies))) {
      res = await mfetch(jar ?? new CookieJar(), url, {
        method: 'POST',
        headers,
        body,
        ...(options.fetch ? { fetch: options.fetch } : {}),
        ...(options.cookieAdapter ? { cookieAdapter: options.cookieAdapter } : {}),
        ...(options.useNativeCookies !== undefined ? { useNativeCookies: options.useNativeCookies } : {}),
        timeoutMs,
      });
    } else {
      res = await fetchWithTimeout(
        options.fetch ?? fetch,
        url,
        {
          method: 'POST',
          headers,
          body,
          credentials: 'include',
        },
        timeoutMs
      );
    }

    if (!res.ok) return null;

    const resJson = await res.json();
    if (!Array.isArray(resJson) || !resJson[0] || resJson[0].error) {
      return null;
    }

    const rawData = resJson[0].data;
    if (!rawData) return null;

    const data = typeof rawData === 'string' ? JSON.parse(rawData) : rawData;
    const sectionMap = new Map<number, ParsedSectionState>();

    // Identify Section 0 (general/header) so topics pointing to it are not treated as subsections
    let sectionZeroId: number | null = null;
    if (Array.isArray(data.section)) {
      for (const s of data.section) {
        if (s.section === 0 || s.section === '0') {
          const sid = Number(s.id);
          if (!isNaN(sid)) {
            sectionZeroId = sid;
          }
          break;
        }
      }
    }

    if (Array.isArray(data.section)) {
      for (const s of data.section) {
        const secId = Number(s.id);
        if (isNaN(secId)) continue;

        const rawParentId = s.parentid !== undefined && s.parentid !== null && s.parentid !== ''
          ? Number(s.parentid)
          : null;
        const parentSectionId = rawParentId !== null &&
          rawParentId > 0 &&
          rawParentId !== secId &&
          (sectionZeroId === null || rawParentId !== sectionZeroId)
          ? rawParentId
          : null;
        const levelsanNum = typeof s.levelsan === 'number' ? s.levelsan : Number(s.levelsan);
        const isNestedLevel = !isNaN(levelsanNum) ? levelsanNum >= 2 : false;
        const level: 0 | 1 = (isNestedLevel || parentSectionId !== null) ? 1 : 0;
        const sectionUrl = s.sectionurl ? String(s.sectionurl) : undefined;

        sectionMap.set(secId, {
          parentSectionId,
          level,
          sectionUrl,
        });
      }
    }

    // Inspect course.tabsdata (used by multitopic courses)
    if (data.course && Array.isArray(data.course.tabsdata)) {
      for (const tab of data.course.tabsdata) {
        const topSecId = Number(tab.sectionid);
        if (isNaN(topSecId)) continue;

        // Ensure top-level tab is level: 0 and parentSectionId: null
        const existingTop = sectionMap.get(topSecId);
        sectionMap.set(topSecId, {
          parentSectionId: null,
          level: 0,
          sectionUrl: existingTop?.sectionUrl,
        });

        if (Array.isArray(tab.subtree)) {
          for (const child of tab.subtree) {
            const childSecId = Number(child.sectionid);
            if (isNaN(childSecId) || childSecId === topSecId) continue;

            const existing = sectionMap.get(childSecId);
            sectionMap.set(childSecId, {
              parentSectionId: topSecId,
              level: 1,
              sectionUrl: existing?.sectionUrl,
            });
          }
        }
      }
    }

    const lockedCmids = new Set<number>();
    if (Array.isArray(data.cm)) {
      for (const cm of data.cm) {
        const cmid = Number(cm.id);
        if (isNaN(cmid)) continue;
        if (
          cm.uservisible === false ||
          (cm.visible === false && cm.uservisible !== true) ||
          (typeof cm.accessvisible === 'boolean' && cm.accessvisible === false && cm.uservisible !== true)
        ) {
          lockedCmids.add(cmid);
        }
      }
    }

    return { sections: sectionMap, lockedCmids };
  } catch {
    return null;
  }
}
