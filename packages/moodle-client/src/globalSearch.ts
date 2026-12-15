import { decodeHTMLEntities } from './zoomScraper.js';
import {
  getActivityUid,
  isActivityHidden,
  isMoodleActivitySubmitted,
} from './activityState.js';
import type {
  Assignment,
  CourseFile,
  CourseFolder,
  MoodleCourse,
  PanoptoRecording,
  SyncResult,
} from './types.js';

export type SearchResultType =
  | 'assignment'
  | 'quiz'
  | 'file'
  | 'recording'
  | 'folder'
  | 'course';

export interface SearchResultItem {
  id: string;
  type: SearchResultType;
  title: string;
  courseId: number;
  courseName: string;
  courseColor: string;
  sectionName?: string;
  dueDate?: string | null;
  recordingDate?: string;
  hostName?: string;
  url?: string;
  itemRef?: Assignment | CourseFile | CourseFolder | PanoptoRecording | MoodleCourse;
  score: number;
}

export interface SearchNoodleItemsInput {
  syncResult: SyncResult | null | undefined;
  /** Optional explicit course list (e.g. Mobile's enrolledCourses, since runSync() does not always populate syncResult.courses). */
  courses?: MoodleCourse[];
  trackedCourseIds: number[];
  getCourseDisplayName: (courseId: number, fallbackName?: string) => string;
  getCourseColor: (courseId: number) => string;
  hiddenAssignments?: Array<number | string> | null;
  hiddenRecordings?: string[] | null;
  /** Optional reference timestamp (ms) for deterministic testing of upcoming deadline boosts. */
  nowMs?: number;
}

/**
 * Normalizes Hebrew & English search text:
 * - Decodes HTML entities
 * - Strips Hebrew niqqud / cantillation marks (\u0591-\u05C7)
 * - Removes quotes / geresh / gershayim (״, ", ', ׳, ’, ‘)
 * - Replaces dashes / hyphens (–, —, -) with spaces
 * - Lowercases and collapses whitespace
 */
export function normalizeSearchText(text: string): string {
  if (!text) return '';
  return decodeHTMLEntities(text)
    .replace(/[\u0591-\u05C7]/g, '')
    .replace(/[״"'׳’‘]/g, '')
    .replace(/[-–—]/g, ' ')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function scoreCandidate(
  normQuery: string,
  tokens: string[],
  tokenBoundaryRegexes: RegExp[],
  normTitle: string,
  haystack: string,
  isTrackedCourse: boolean,
  isUpcomingUnsubmitted: boolean,
  isUrgentUpcoming: boolean
): number | null {
  for (const token of tokens) {
    if (!haystack.includes(token)) {
      return null;
    }
  }

  let score = 10;

  if (normTitle === normQuery) {
    score += 100;
  } else if (normTitle.startsWith(normQuery)) {
    score += 60;
  } else if (normTitle.includes(normQuery)) {
    score += 35;
  } else if (tokens.every((t) => normTitle.includes(t))) {
    score += 20;
  }

  for (let i = 0; i < tokens.length; i += 1) {
    const token = tokens[i];
    if (normTitle.includes(token)) {
      score += 8;
      // Word-boundary prefix boost inside title
      if (tokenBoundaryRegexes[i].test(normTitle)) {
        score += 5;
      }
    }
  }

  if (isTrackedCourse) {
    score += 25;
  }

  if (isUpcomingUnsubmitted) {
    score += 30;
    if (isUrgentUpcoming) {
      score += 10;
    }
  }

  return score;
}

/**
 * Pure client-side global search across all synced Noodle entities
 * (courses, assignments, quizzes, files, folders, and Panopto recordings).
 */
export function searchNoodleItems(
  query: string,
  input: SearchNoodleItemsInput,
  limit = 25
): SearchResultItem[] {
  const { syncResult } = input;
  if (!syncResult || limit <= 0) return [];

  const normQuery = normalizeSearchText(query);
  if (!normQuery) return [];

  const tokens = normQuery.split(' ').filter(Boolean);
  if (tokens.length === 0) return [];
  const tokenBoundaryRegexes = tokens.map((t) => new RegExp(`(?:^|\\s)${escapeRegExp(t)}`));

  const trackedSet = new Set<number>(input.trackedCourseIds || []);
  const hiddenRecSet = new Set<string>(input.hiddenRecordings || []);
  const nowMs = input.nowMs ?? Date.now();
  const sevenDaysMs = 7 * 24 * 60 * 60 * 1000;

  const results: Array<SearchResultItem & { _tracked: boolean }> = [];

  // 1. Courses (deduplicated across optional explicit list + syncResult.courses)
  const coursesMap = new Map<number, MoodleCourse>();
  for (const course of syncResult.courses || []) {
    if (course && typeof course.id === 'number') coursesMap.set(course.id, course);
  }
  for (const course of input.courses || []) {
    if (course && typeof course.id === 'number') coursesMap.set(course.id, course);
  }
  for (const course of coursesMap.values()) {
    const courseName = input.getCourseDisplayName(course.id, course.fullname || course.shortname);
    const title = decodeHTMLEntities(courseName || course.fullname || course.shortname || '');
    const courseColor = input.getCourseColor(course.id);
    const normTitle = normalizeSearchText(title);
    const haystack = normalizeSearchText(
      [title, course.fullname, course.shortname, course.courseId].filter(Boolean).join(' ')
    );
    const isTracked = trackedSet.has(course.id);
    const score = scoreCandidate(normQuery, tokens, tokenBoundaryRegexes, normTitle, haystack, isTracked, false, false);
    if (score !== null) {
      const base = (course.baseUrl || 'https://moodle.tau.ac.il').replace(/\/+$/, '');
      results.push({
        id: `course:${course.id}`,
        type: 'course',
        title,
        courseId: course.id,
        courseName: title,
        courseColor,
        url: `${base}/course/view.php?id=${course.id}`,
        itemRef: course,
        score,
        _tracked: isTracked,
      });
    }
  }

  // 2. Assignments & Quizzes
  for (const a of syncResult.assignments || []) {
    if (isActivityHidden(a, input.hiddenAssignments)) continue;

    const uid = getActivityUid(a);
    const title = decodeHTMLEntities(a.name || '');
    const courseName = input.getCourseDisplayName(a.courseId, a.courseName);
    const courseColor = input.getCourseColor(a.courseId);
    const sectionName = a.sectionName ? decodeHTMLEntities(a.sectionName) : undefined;
    const normTitle = normalizeSearchText(title);
    const haystack = normalizeSearchText(
      [title, courseName, a.courseName, sectionName].filter(Boolean).join(' ')
    );
    const isTracked = trackedSet.has(a.courseId);

    let isUpcomingUnsubmitted = false;
    let isUrgentUpcoming = false;
    if (a.deadline && !isMoodleActivitySubmitted(a)) {
      const dlMs = new Date(a.deadline).getTime();
      if (!Number.isNaN(dlMs) && dlMs > nowMs) {
        isUpcomingUnsubmitted = true;
        if (dlMs - nowMs <= sevenDaysMs) {
          isUrgentUpcoming = true;
        }
      }
    }

    const score = scoreCandidate(
      normQuery,
      tokens,
      tokenBoundaryRegexes,
      normTitle,
      haystack,
      isTracked,
      isUpcomingUnsubmitted,
      isUrgentUpcoming
    );

    if (score !== null) {
      results.push({
        id: uid,
        type: a.activityType === 'quiz' ? 'quiz' : 'assignment',
        title,
        courseId: a.courseId,
        courseName,
        courseColor,
        sectionName,
        dueDate: a.deadline,
        url: a.link,
        itemRef: a,
        score,
        _tracked: isTracked,
      });
    }
  }

  // 3. Files
  for (const f of syncResult.files || []) {
    const title = decodeHTMLEntities(f.fileName || f.moduleName || '');
    const courseName = input.getCourseDisplayName(f.courseId, f.courseName);
    const courseColor = input.getCourseColor(f.courseId);
    const sectionName = f.sectionName ? decodeHTMLEntities(f.sectionName) : undefined;
    const normTitle = normalizeSearchText(title);
    const haystack = normalizeSearchText(
      [title, f.moduleName, f.folderName, courseName, f.courseName, sectionName]
        .filter(Boolean)
        .join(' ')
    );
    const isTracked = trackedSet.has(f.courseId);
    const score = scoreCandidate(normQuery, tokens, tokenBoundaryRegexes, normTitle, haystack, isTracked, false, false);

    if (score !== null) {
      results.push({
        id: `file:${f.courseId}:${f.id ?? ''}:${(f.fileUrl || f.fileName || '').split('?')[0]}`,
        type: 'file',
        title,
        courseId: f.courseId,
        courseName,
        courseColor,
        sectionName,
        url: f.downloadUrl || f.fileUrl,
        itemRef: f,
        score,
        _tracked: isTracked,
      });
    }
  }

  // 4. Folders
  for (const folder of syncResult.folders || []) {
    const title = decodeHTMLEntities(folder.name || '');
    const courseName = input.getCourseDisplayName(folder.courseId, folder.courseName);
    const courseColor = input.getCourseColor(folder.courseId);
    const sectionName = folder.sectionName ? decodeHTMLEntities(folder.sectionName) : undefined;
    const normTitle = normalizeSearchText(title);
    const haystack = normalizeSearchText(
      [title, courseName, folder.courseName, sectionName].filter(Boolean).join(' ')
    );
    const isTracked = trackedSet.has(folder.courseId);
    const score = scoreCandidate(normQuery, tokens, tokenBoundaryRegexes, normTitle, haystack, isTracked, false, false);

    if (score !== null) {
      results.push({
        id: `folder:${folder.courseId}:${folder.id}`,
        type: 'folder',
        title,
        courseId: folder.courseId,
        courseName,
        courseColor,
        sectionName,
        url: folder.moodleUrl,
        itemRef: folder,
        score,
        _tracked: isTracked,
      });
    }
  }

  // 5. Panopto Recordings
  for (const r of syncResult.recordings || []) {
    if (!r?.id || hiddenRecSet.has(r.id)) continue;

    const title = decodeHTMLEntities(r.title || '');
    const courseName = input.getCourseDisplayName(r.courseId, r.courseName);
    const courseColor = input.getCourseColor(r.courseId);
    const sectionName = r.sectionName ? decodeHTMLEntities(r.sectionName) : undefined;
    const hostName = r.host ? decodeHTMLEntities(r.host) : undefined;
    const normTitle = normalizeSearchText(title);
    const haystack = normalizeSearchText(
      [title, courseName, r.courseName, sectionName, hostName].filter(Boolean).join(' ')
    );
    const isTracked = trackedSet.has(r.courseId);
    const score = scoreCandidate(normQuery, tokens, tokenBoundaryRegexes, normTitle, haystack, isTracked, false, false);

    if (score !== null) {
      results.push({
        id: `recording:${r.id}`,
        type: 'recording',
        title,
        courseId: r.courseId,
        courseName,
        courseColor,
        sectionName,
        recordingDate: r.publishedDate,
        hostName,
        url: r.recordingUrl,
        itemRef: r,
        score,
        _tracked: isTracked,
      });
    }
  }

  results.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (a._tracked !== b._tracked) return a._tracked ? -1 : 1;
    return a.title.localeCompare(b.title);
  });

  return results.slice(0, limit).map(({ _tracked: _, ...item }) => item);
}
