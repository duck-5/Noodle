import { normalizePersonName } from './panoptoScraper.js';
import type {
  CoursePanoptoStaffEntry,
  PanoptoRecording,
  PanoptoRecordingType,
} from './types.js';

/**
 * Formats a recording duration in seconds as `M:SS` or `H:MM:SS`,
 * returning `null` for missing or non-positive values.
 */
export function formatRecordingDuration(seconds?: number | null): string | null {
  if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds <= 0) {
    return null;
  }
  const totalSeconds = Math.round(seconds);
  if (totalSeconds <= 0) {
    return null;
  }
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const secs = totalSeconds % 60;
  if (hours > 0) {
    return `${hours}:${String(minutes).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${minutes}:${String(secs).padStart(2, '0')}`;
}

export type SsoLoginErrorCategory = 'network_timeout' | 'invalid_credentials' | 'generic';

/**
 * Categorizes raw SSO login error messages into actionable failure buckets.
 */
export function classifySsoLoginErrorCategory(
  rawMessage: string | undefined | null
): SsoLoginErrorCategory {
  const msg = (rawMessage || '').trim();
  const lower = msg.toLowerCase();

  if (
    lower.includes('timeout') ||
    lower.includes('timed out') ||
    lower.includes('network') ||
    lower.includes('failed to fetch') ||
    lower.includes('abort') ||
    lower.includes('offline') ||
    lower.includes('unreachable') ||
    lower.includes('err_') ||
    lower.includes('econn') ||
    /\b(502|503|504)\b/.test(lower)
  ) {
    return 'network_timeout';
  }

  if (
    lower.includes('invalid') ||
    lower.includes('incorrect') ||
    lower.includes('wrong') ||
    lower.includes('credential') ||
    lower.includes('password') ||
    lower.includes('username') ||
    lower.includes('unauthorized') ||
    lower.includes('forbidden') ||
    /\b(401|403)\b/.test(lower) ||
    lower.includes('failed to generate token') ||
    lower.includes('login failed') ||
    lower.includes('authentication') ||
    msg.includes('שגוי') ||
    msg.includes('לא תקינים') ||
    msg.includes('סיסמה')
  ) {
    return 'invalid_credentials';
  }

  return 'generic';
}

export type SsoErrorMessageKey =
  | 'sso_error_network_timeout'
  | 'sso_error_invalid_credentials'
  | 'sso_error_generic';

/**
 * Maps a raw SSO login error message into a localized user-facing message.
 */
export function classifySsoLoginError(
  rawMessage: string | undefined | null,
  t: (key: SsoErrorMessageKey) => string
): string {
  const msg = (rawMessage || '').trim();
  const category = classifySsoLoginErrorCategory(msg);
  if (category === 'network_timeout') {
    return t('sso_error_network_timeout');
  }
  if (category === 'invalid_credentials') {
    return t('sso_error_invalid_credentials');
  }
  return msg ? `${t('sso_error_generic')} (${msg})` : t('sso_error_generic');
}

export interface MultiHostCoursePromptHost {
  hostName: string;
  recordingType: PanoptoRecordingType;
  count: number;
  isSelected: boolean;
}

export interface MultiHostCoursePrompt {
  courseId: number;
  rawCourseName: string;
  totalRecordings: number;
  selectedCount: number;
  hosts: MultiHostCoursePromptHost[];
}

/**
 * Computes inline multi-select Lecturer/TA picker prompts for courses with
 * multiple unconfigured Panopto recording hosts.
 */
export function getMultiHostCoursePrompts(
  recordings: PanoptoRecording[],
  coursesPanoptoStaff: Record<number, CoursePanoptoStaffEntry[]> | undefined,
  dismissedCourseIds: Set<number>,
  activeEditingCourseIds?: Set<number>,
  maxCourses?: number
): MultiHostCoursePrompt[] {
  const byCourse = new Map<
    number,
    {
      rawCourseName: string;
      totalRecordings: number;
      configuredStaff: CoursePanoptoStaffEntry[];
      hostMap: Map<string, { hostName: string; lectureCount: number; recitationCount: number; total: number }>;
    }
  >();

  for (const rec of recordings) {
    const hostRaw = (rec.host || '').trim();
    if (!hostRaw) continue;
    const norm = normalizePersonName(hostRaw);
    if (!norm) continue;

    if (dismissedCourseIds.has(rec.courseId)) continue;
    const configuredStaff =
      coursesPanoptoStaff?.[rec.courseId] ||
      (coursesPanoptoStaff as Record<string, CoursePanoptoStaffEntry[]> | undefined)?.[String(rec.courseId)] ||
      [];
    const isActivelyEditing = Boolean(activeEditingCourseIds?.has(rec.courseId));
    if (Array.isArray(configuredStaff) && configuredStaff.length > 0 && !isActivelyEditing) continue;

    let entry = byCourse.get(rec.courseId);
    if (!entry) {
      entry = {
        rawCourseName: rec.courseName || `Course ${rec.courseId}`,
        totalRecordings: 0,
        configuredStaff: Array.isArray(configuredStaff) ? configuredStaff : [],
        hostMap: new Map(),
      };
      byCourse.set(rec.courseId, entry);
    }
    entry.totalRecordings += 1;

    let hostStats = entry.hostMap.get(norm);
    if (!hostStats) {
      hostStats = { hostName: hostRaw, lectureCount: 0, recitationCount: 0, total: 0 };
      entry.hostMap.set(norm, hostStats);
    }
    hostStats.total += 1;
    if (rec.type === 'Recitation') hostStats.recitationCount += 1;
    else hostStats.lectureCount += 1;
  }

  const prompts: MultiHostCoursePrompt[] = [];
  for (const [courseId, entry] of byCourse.entries()) {
    if (entry.hostMap.size <= 1) continue;
    const selectedNorms = new Set(
      entry.configuredStaff
        .flatMap((s) => [s.panoptoName, s.moodleName].filter(Boolean) as string[])
        .map((n) => normalizePersonName(n))
        .filter(Boolean)
    );
    const hosts = Array.from(entry.hostMap.values())
      .sort((a, b) => {
        const aRec = a.recitationCount > a.lectureCount ? 1 : 0;
        const bRec = b.recitationCount > b.lectureCount ? 1 : 0;
        if (aRec !== bRec) return aRec - bRec;
        return b.total - a.total || a.hostName.localeCompare(b.hostName);
      })
      .map((h) => {
        const norm = normalizePersonName(h.hostName);
        return {
          hostName: h.hostName,
          recordingType: (h.recitationCount > h.lectureCount ? 'Recitation' : 'Lecture') as PanoptoRecordingType,
          count: h.total,
          isSelected: Boolean(norm && selectedNorms.has(norm)),
        };
      });
    prompts.push({
      courseId,
      rawCourseName: entry.rawCourseName,
      totalRecordings: entry.totalRecordings,
      selectedCount: hosts.filter((h) => h.isSelected).length,
      hosts,
    });
  }

  prompts.sort((a, b) => b.totalRecordings - a.totalRecordings || a.courseId - b.courseId);
  return typeof maxCourses === 'number' ? prompts.slice(0, maxCourses) : prompts;
}

/**
 * Extracts a normalized dotted numeric version string (e.g., "4.2.4") from inputs like "v4.2.4".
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
