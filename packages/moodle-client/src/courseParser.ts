import { TauCourseMetadata, TauSemester } from './types.js';

/**
 * Parses academic year, semester, course code, and group ID from Moodle's idnumber or shortname.
 * Supported TAU formats:
 * - Standard: [8-digit Course Code]-[2-digit Group]-[4-digit Year]-[1-digit Semester]
 *   e.g. 03211100-01-2025-1 -> Year 2025, Semester A (1)
 *   e.g. 01022312-99-2026-3 -> Year 2026, Summer (3)
 * - Reversed: [Year]-[Group]-[CourseCode]-[Semester]
 *   e.g. 2026-01-01022312-1
 * - Standalone 10 digits: [8-digit Course Code][2-digit Group]
 *   e.g. 0102231201 -> Course 01022312, Group 01
 * - Standalone 8 digits: [8-digit Course Code]
 *   e.g. 01022312 -> Course 01022312, Group 00
 */
export function parseTauCourseMetadata(idnumberOrShortname: string): TauCourseMetadata | null {
  if (!idnumberOrShortname) return null;
  const str = idnumberOrShortname.trim();

  // Pattern 1: Standard [8-digit Course Code]-[2-digit Group]-[4-digit Year]-[1-digit Semester]
  const matchStandard = str.match(/^(\d{4}-?\d{4})-(\d{2})-(\d{4})-(\d)(?:[\s\-:|/]|$)/);
  if (matchStandard) {
    const [, rawCourseCode, groupId, year, semesterCode] = matchStandard;
    const courseCode = rawCourseCode.replace('-', '');
    let semester: TauSemester = 'Other';
    if (semesterCode === '1') semester = 'SemesterA';
    else if (semesterCode === '2') semester = 'SemesterB';
    else if (semesterCode === '3') semester = 'Summer';
    else if (semesterCode === '0' || semesterCode === '9') semester = 'Yearly';

    return {
      courseCode,
      groupId,
      year,
      semester,
    };
  }

  // Pattern 2: Reversed format [Year]-[Group]-[CourseCode]-[Semester]
  const matchReversed = str.match(/^(\d{4})-(\d{2})-(\d{8,10})-(\d)(?:[\s\-:|/]|$)/);
  if (matchReversed) {
    const [, year, groupId, rawCode, semesterCode] = matchReversed;
    const courseCode = rawCode.substring(0, 8);
    const resolvedGroup = rawCode.length === 10 ? rawCode.substring(8, 10) : groupId;
    let semester: TauSemester = 'Other';
    if (semesterCode === '1') semester = 'SemesterA';
    else if (semesterCode === '2') semester = 'SemesterB';
    else if (semesterCode === '3') semester = 'Summer';
    else if (semesterCode === '0' || semesterCode === '9') semester = 'Yearly';

    return {
      courseCode,
      groupId: resolvedGroup,
      year,
      semester,
    };
  }

  // Pattern 3: Standalone 10-digit code [8-digit course][2-digit group] (with optional trailing title)
  const matchTenDigits = str.match(/^(\d{8})(\d{2})(?:\s+[-–—:]\s*|\s*:\s*|\s+[^\d\s]|[\s/]+|$)/);
  if (matchTenDigits) {
    return {
      courseCode: matchTenDigits[1],
      groupId: matchTenDigits[2],
      year: '',
      semester: 'Other',
    };
  }

  // Pattern 4: Standalone 8-digit code [8-digit course] (with optional trailing title)
  const matchEightDigits = str.match(/^(\d{8})(?:\s+[-–—:]\s*|\s*:\s*|\s+[^\d\s]|[\s/]+|$)/);
  if (matchEightDigits) {
    return {
      courseCode: matchEightDigits[1],
      groupId: '00',
      year: '',
      semester: 'Other',
    };
  }

  return null;
}

const TAU_CATALOG_PREFIX_PATTERNS: RegExp[] = [
  /^\s*\d{4}[-–—]\d{4}(?:[-–—]\d{2})?(?:[-–—]\d{4}[-–—]\d)?\s*[-–—:|]\s*/,
  /^\s*\d{8,10}(?:[-–—]\d{2})?(?:[-–—]\d{4}[-–—]\d)?\s*[-–—:|]\s*/,
];

const TAU_SEMESTER_SUFFIX_PATTERNS: RegExp[] = [
  /\s*[-–—|]\s*סמסטר\s+[אבג]['׳]?(?:\s+תש[פצק][א-ת]?["״'][א-ת])?\s*$/,
  /\s*[-–—|]\s*(?:Semester\s+[ABC12]|Fall|Spring|Summer)\s+\d{4}(?:[/-]\d{2,4})?\s*$/i,
  /\s*[-–—|]\s*תש[פצק][א-ת]?["״'][א-ת]\s*$/,
];

const LETTER_REGEX = /[a-zA-Z\u0590-\u05FF]/;

/**
 * Safely strips known TAU catalog code prefixes and semester/year suffixes from a raw
 * Moodle course name. Never invents or alters remaining text: if the result is shorter
 * than 2 characters, lacks any Hebrew/Latin letter, or does not appear verbatim inside
 * `rawName`, the original trimmed `rawName` is returned unchanged.
 */
export function formatSafeCourseDisplayName(rawName: string): string {
  if (!rawName || typeof rawName !== 'string') return '';
  const original = rawName.trim();
  if (!original) return '';

  let cleaned = original;

  // Strip at most one matching TAU catalog code prefix
  for (const prefixPattern of TAU_CATALOG_PREFIX_PATTERNS) {
    const next = cleaned.replace(prefixPattern, '');
    if (next !== cleaned) {
      cleaned = next.trim();
      break;
    }
  }

  // Strip known TAU semester/year suffixes (up to 2 passes for chained e.g. "- סמסטר א' - תשפ"ו")
  for (let pass = 0; pass < 2; pass++) {
    let changed = false;
    for (const suffixPattern of TAU_SEMESTER_SUFFIX_PATTERNS) {
      const next = cleaned.replace(suffixPattern, '');
      if (next !== cleaned) {
        cleaned = next.trim();
        changed = true;
      }
    }
    if (!changed) break;
  }

  // Strict sanity guards: never corrupt or empty a course name
  if (
    cleaned.length < 2 ||
    !LETTER_REGEX.test(cleaned) ||
    !original.includes(cleaned)
  ) {
    return original;
  }

  return cleaned;
}

/**
 * Builds a collision-safe display name map for a list of tracked courses.
 * If two or more distinct courses would collapse to the exact same cleaned name
 * (trimmed, case-insensitive), all colliding courses revert to their full original name
 * so they remain distinguishable.
 */
export function buildSafeCourseDisplayNameMap(
  courses: Array<{ id: number; name: string }>
): Record<number, string> {
  const cleanedById = new Map<number, { original: string; cleaned: string }>();
  const idsByNormalizedCleaned = new Map<string, Set<number>>();

  for (const course of courses) {
    const original = typeof course.name === 'string' ? course.name.trim() : '';
    const cleaned = formatSafeCourseDisplayName(original);
    cleanedById.set(course.id, { original, cleaned });

    const normKey = cleaned.trim().toLowerCase();
    if (!idsByNormalizedCleaned.has(normKey)) {
      idsByNormalizedCleaned.set(normKey, new Set());
    }
    idsByNormalizedCleaned.get(normKey)!.add(course.id);
  }

  const result: Record<number, string> = {};
  for (const [id, { original, cleaned }] of cleanedById.entries()) {
    const normKey = cleaned.trim().toLowerCase();
    const collidingIds = idsByNormalizedCleaned.get(normKey);
    if (collidingIds && collidingIds.size > 1) {
      result[id] = original;
    } else {
      result[id] = cleaned;
    }
  }

  return result;
}
