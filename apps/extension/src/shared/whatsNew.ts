import {
  getActivityUid,
  type SyncResult,
  type Assignment,
  type CourseFile,
  type PanoptoRecording,
} from '@tautracker/moodle-client';
import type { LastSeenSnapshot } from './storage.js';

export interface WhatsNewGradeItem {
  key: string;
  courseId: number;
  courseName: string;
  title: string;
  gradeRaw: number | string;
  gradeMax?: number | null;
  prevGradeRaw?: number | string | null;
  url?: string;
}

export interface WhatsNewFileItem {
  signature: string;
  courseId: number;
  courseName: string;
  fileName: string;
  sectionName?: string;
  url: string;
  file: CourseFile;
}

export interface WhatsNewRecordingItem {
  id: string;
  courseId: number;
  courseName: string;
  title: string;
  publishedDate: string;
  type: PanoptoRecording['type'];
  host?: string;
  url: string;
  recording: PanoptoRecording;
}

export interface WhatsNewDeadlineChangeItem {
  uid: string;
  courseId: number;
  courseName: string;
  title: string;
  previousDeadline: string | null;
  newDeadline: string | null;
  url: string;
  assignment: Assignment;
}

export interface WhatsNewDiff {
  newGrades: WhatsNewGradeItem[];
  newFiles: WhatsNewFileItem[];
  newRecordings: WhatsNewRecordingItem[];
  deadlineChanges: WhatsNewDeadlineChangeItem[];
  totalCount: number;
}

export function normalizeFileUrlForSignature(rawUrl: string): string {
  const withoutQueryOrHash = (rawUrl || '').split(/[?#]/)[0].trim();
  if (!withoutQueryOrHash) return '';

  let normalized = withoutQueryOrHash
    .replace(/\/webservice\/pluginfile\.php\//i, '/pluginfile.php/')
    .replace(/(\/mod_[^/]+\/content\/)\d+(\/)/i, '$10$2')
    .replace(/\/+$/, '');

  try {
    const parsed = new URL(normalized);
    normalized = `${parsed.protocol.toLowerCase()}//${parsed.host.toLowerCase()}${parsed.pathname}`;
  } catch {
    // Non-URL identifier — keep as-is
  }

  try {
    normalized = decodeURIComponent(normalized);
  } catch {
    // Malformed percent-encoding — keep as-is
  }

  return normalized;
}

export function normalizeCourseFileSignature(sig: string): string {
  const colonIdx = sig.indexOf(':');
  if (colonIdx <= 0) return sig.trim();
  const coursePrefix = sig.slice(0, colonIdx);
  const identifier = sig.slice(colonIdx + 1);
  const normalizedIdentifier = identifier.includes('://')
    ? normalizeFileUrlForSignature(identifier)
    : identifier.trim();
  return `${coursePrefix}:${normalizedIdentifier}`;
}

export function getCourseFileSignature(file: CourseFile): string {
  const cleanUrl = normalizeFileUrlForSignature(file.fileUrl || '');
  const identifier = cleanUrl || (file.fileName || '').trim();
  return `${file.courseId}:${identifier}`;
}

function normalizeRecordingId(id: string | null | undefined): string {
  return (id || '').trim().toLowerCase();
}

function normalizeGradeValue(grade: number | string | null | undefined): string | null {
  if (grade === null || grade === undefined) return null;
  if (typeof grade === 'number') {
    return Number.isFinite(grade) ? String(grade) : null;
  }
  const trimmed = String(grade).trim();
  if (!trimmed || trimmed === '-' || trimmed === '—' || trimmed === 'N/A') {
    return null;
  }
  const asNum = Number(trimmed);
  if (Number.isFinite(asNum)) {
    return String(asNum);
  }
  return trimmed;
}

function normalizeDeadlineForCompare(deadline: string | null | undefined): string | null {
  if (!deadline) return null;
  const parsed = new Date(deadline).getTime();
  if (!Number.isNaN(parsed)) {
    return String(parsed);
  }
  return deadline.trim();
}

function collectSyncCourseIds(syncResult: SyncResult): number[] {
  const ids = new Set<number>();
  for (const c of syncResult.courses || []) {
    if (typeof c?.id === 'number' && Number.isFinite(c.id)) ids.add(c.id);
  }
  for (const a of syncResult.assignments || []) {
    if (typeof a?.courseId === 'number' && Number.isFinite(a.courseId)) ids.add(a.courseId);
  }
  for (const f of syncResult.files || []) {
    if (typeof f?.courseId === 'number' && Number.isFinite(f.courseId)) ids.add(f.courseId);
  }
  for (const r of syncResult.recordings || []) {
    if (typeof r?.courseId === 'number' && Number.isFinite(r.courseId)) ids.add(r.courseId);
  }
  for (const [courseIdStr, summary] of Object.entries(syncResult.gradeSummaries || {})) {
    const cid = Number(summary?.courseId ?? courseIdStr);
    if (Number.isFinite(cid)) ids.add(cid);
  }
  return Array.from(ids).sort((a, b) => a - b);
}

interface ExtractedGradeEntry {
  key: string;
  courseId: number;
  courseName: string;
  title: string;
  gradeRaw: number | string;
  gradeMax?: number | null;
  url?: string;
}

function extractPublishedGrades(syncResult: SyncResult): ExtractedGradeEntry[] {
  const entries: ExtractedGradeEntry[] = [];
  const seenKeys = new Set<string>();
  const assignmentCmidKeys = new Set<string>();

  const courseNameById = new Map<number, string>();
  for (const c of syncResult.courses || []) {
    courseNameById.set(c.id, c.fullname || c.shortname || `Course ${c.id}`);
  }

  for (const a of syncResult.assignments || []) {
    if (a.cmid) {
      assignmentCmidKeys.add(`${a.courseId}:${a.cmid}`);
    }
    if (normalizeGradeValue(a.grade) !== null) {
      const key = getActivityUid(a);
      if (!seenKeys.has(key)) {
        seenKeys.add(key);
        entries.push({
          key,
          courseId: a.courseId,
          courseName: a.courseName || courseNameById.get(a.courseId) || `Course ${a.courseId}`,
          title: a.name,
          gradeRaw: a.grade as number | string,
          gradeMax: a.gradeMax,
          url: a.link,
        });
      }
    }
  }

  for (const [courseIdStr, summary] of Object.entries(syncResult.gradeSummaries || {})) {
    const courseId = Number(summary?.courseId ?? courseIdStr);
    const courseName = courseNameById.get(courseId) || `Course ${courseId}`;
    for (const item of summary?.items || []) {
      if (item.itemType === 'course' || item.itemType === 'category') continue;
      if (normalizeGradeValue(item.gradeRaw) === null) continue;
      if (item.cmid && assignmentCmidKeys.has(`${courseId}:${item.cmid}`)) {
        // Already tracked via syncResult.assignments (prevents double-counting the same grade)
        continue;
      }
      const key = `grade:${courseId}:${item.cmid ?? item.itemName}`;
      if (!seenKeys.has(key)) {
        seenKeys.add(key);
        entries.push({
          key,
          courseId,
          courseName,
          title: item.itemName,
          gradeRaw: item.gradeRaw as number | string,
          gradeMax: item.gradeMax,
        });
      }
    }
  }

  return entries;
}

/**
 * Captures a compact, storage-efficient snapshot of the current SyncResult
 * for later comparison in the "What's New Since Last Visit" feed.
 */
export function buildSyncSnapshot(syncResult: SyncResult): LastSeenSnapshot {
  const grades: Record<string, number | string> = {};
  for (const entry of extractPublishedGrades(syncResult)) {
    grades[entry.key] = entry.gradeRaw;
  }

  const fileSet = new Set<string>();
  for (const f of syncResult.files || []) {
    fileSet.add(getCourseFileSignature(f));
  }

  const recordingSet = new Set<string>();
  for (const r of syncResult.recordings || []) {
    const recId = normalizeRecordingId(r?.id);
    if (recId) {
      recordingSet.add(recId);
    }
  }

  const deadlines: Record<string, string | null> = {};
  for (const a of syncResult.assignments || []) {
    deadlines[getActivityUid(a)] = a.deadline ?? null;
  }

  return {
    capturedAt: syncResult.syncedAt || new Date().toISOString(),
    courseIds: collectSyncCourseIds(syncResult),
    grades,
    files: Array.from(fileSet),
    recordings: Array.from(recordingSet),
    deadlines,
  };
}

export type WhatsNewCategory = 'grades' | 'files' | 'recordings' | 'deadlines';

/**
 * Monotonically merges `currentSyncResult` into `prevSnapshot`.
 * Preserves previously seen files, recordings, grades, and deadlines so a transient
 * sync error (e.g. Panopto auth blip or course timeout) can never wipe seen state
 * and trigger false-positive "new" items on the next successful sync.
 *
 * When `categories` is provided, only those categories are advanced while the others
 * remain anchored at `prevSnapshot`.
 */
export function mergeSyncSnapshots(
  prevSnapshot: LastSeenSnapshot | null,
  currentSyncResult: SyncResult,
  categories?: Partial<Record<WhatsNewCategory, boolean>>
): LastSeenSnapshot {
  const next = buildSyncSnapshot(currentSyncResult);
  if (!prevSnapshot) {
    return next;
  }

  const mergeAll = !categories;
  const mergeGrades = mergeAll || Boolean(categories?.grades);
  const mergeFiles = mergeAll || Boolean(categories?.files);
  const mergeRecordings = mergeAll || Boolean(categories?.recordings);
  const mergeDeadlines = mergeAll || Boolean(categories?.deadlines);

  const mergedCourseIds = Array.from(
    new Set<number>([...(prevSnapshot.courseIds || []), ...(next.courseIds || [])])
  ).sort((a, b) => a - b);

  const mergedGrades: Record<string, number | string> = {
    ...(prevSnapshot.grades || {}),
    ...(mergeGrades ? next.grades : {}),
  };

  const mergedFileSet = new Set<string>();
  for (const sig of prevSnapshot.files || []) {
    mergedFileSet.add(normalizeCourseFileSignature(sig));
  }
  if (mergeFiles) {
    for (const sig of next.files) {
      mergedFileSet.add(sig);
    }
  }

  const mergedRecSet = new Set<string>();
  for (const recId of prevSnapshot.recordings || []) {
    const norm = normalizeRecordingId(recId);
    if (norm) mergedRecSet.add(norm);
  }
  if (mergeRecordings) {
    for (const recId of next.recordings) {
      mergedRecSet.add(recId);
    }
  }

  const mergedDeadlines: Record<string, string | null> = {
    ...(prevSnapshot.deadlines || {}),
    ...(mergeDeadlines ? next.deadlines : {}),
  };

  return {
    capturedAt: next.capturedAt,
    courseIds: mergedCourseIds,
    grades: mergedGrades,
    files: Array.from(mergedFileSet),
    recordings: Array.from(mergedRecSet),
    deadlines: mergedDeadlines,
  };
}

/**
 * When `currentSyncResult` introduces course IDs absent from `prevSnapshot.courseIds`,
 * baselines only those newly added courses' current items into `prevSnapshot` so future
 * syncs track changes in them without emitting false positives on their initial items
 * and without acknowledging pending diffs in existing courses.
 * Returns `null` if `prevSnapshot` has no `courseIds` baseline or no new courses exist.
 */
export function mergeNewCoursesIntoSnapshot(
  prevSnapshot: LastSeenSnapshot | null,
  currentSyncResult: SyncResult | null | undefined
): LastSeenSnapshot | null {
  if (!prevSnapshot || !currentSyncResult) return null;
  if (!Array.isArray(prevSnapshot.courseIds) || prevSnapshot.courseIds.length === 0) {
    return null;
  }

  const knownSet = new Set<number>(prevSnapshot.courseIds);
  const currentCourseIds = collectSyncCourseIds(currentSyncResult);
  const newCourseIds = currentCourseIds.filter((cid) => !knownSet.has(cid));
  if (newCourseIds.length === 0) {
    return null;
  }

  const newCourseSet = new Set<number>(newCourseIds);
  const filteredGradeSummaries: NonNullable<SyncResult['gradeSummaries']> = {};
  for (const [courseIdStr, summary] of Object.entries(currentSyncResult.gradeSummaries || {})) {
    const cid = Number(summary?.courseId ?? courseIdStr);
    if (newCourseSet.has(cid)) {
      filteredGradeSummaries[Number(courseIdStr)] = summary;
    }
  }

  const newCoursesOnlySync: SyncResult = {
    ...currentSyncResult,
    courses: (currentSyncResult.courses || []).filter((c) => newCourseSet.has(c.id)),
    assignments: (currentSyncResult.assignments || []).filter((a) => newCourseSet.has(a.courseId)),
    files: (currentSyncResult.files || []).filter((f) => newCourseSet.has(f.courseId)),
    recordings: (currentSyncResult.recordings || []).filter((r) => newCourseSet.has(r.courseId)),
    gradeSummaries: filteredGradeSummaries,
  };

  const newCoursesSnap = buildSyncSnapshot(newCoursesOnlySync);

  return {
    capturedAt: prevSnapshot.capturedAt,
    courseIds: Array.from(new Set<number>([...prevSnapshot.courseIds, ...newCourseIds])).sort((a, b) => a - b),
    grades: {
      ...newCoursesSnap.grades,
      ...(prevSnapshot.grades || {}),
    },
    files: Array.from(
      new Set<string>([
        ...(prevSnapshot.files || []).map((sig) => normalizeCourseFileSignature(sig)),
        ...newCoursesSnap.files,
      ])
    ),
    recordings: Array.from(
      new Set<string>([
        ...(prevSnapshot.recordings || []).map((id) => normalizeRecordingId(id)).filter(Boolean),
        ...newCoursesSnap.recordings,
      ])
    ),
    deadlines: {
      ...newCoursesSnap.deadlines,
      ...(prevSnapshot.deadlines || {}),
    },
  };
}

/**
 * Computes the diff between a previously seen snapshot and the current SyncResult.
 * Returns `null` when `prevSnapshot` is `null` (first sync) or when nothing changed.
 */
export function computeWhatsNewDiff(
  prevSnapshot: LastSeenSnapshot | null,
  currentSyncResult: SyncResult | null | undefined
): WhatsNewDiff | null {
  if (!prevSnapshot || !currentSyncResult) {
    return null;
  }

  const knownCourseIds =
    prevSnapshot.courseIds && prevSnapshot.courseIds.length > 0
      ? new Set<number>(prevSnapshot.courseIds)
      : null;

  const isCoursePreviouslyTracked = (courseId: number): boolean =>
    !knownCourseIds || knownCourseIds.has(courseId);

  const prevGrades = prevSnapshot.grades || {};
  const newGrades: WhatsNewGradeItem[] = [];
  for (const entry of extractPublishedGrades(currentSyncResult)) {
    if (!isCoursePreviouslyTracked(entry.courseId)) continue;
    const hasPrev = Object.prototype.hasOwnProperty.call(prevGrades, entry.key);
    const prevVal = hasPrev ? prevGrades[entry.key] : null;
    const prevNorm = normalizeGradeValue(prevVal);
    const curNorm = normalizeGradeValue(entry.gradeRaw);
    if (curNorm === null) continue;
    if (!hasPrev || prevNorm !== curNorm) {
      newGrades.push({
        key: entry.key,
        courseId: entry.courseId,
        courseName: entry.courseName,
        title: entry.title,
        gradeRaw: entry.gradeRaw,
        gradeMax: entry.gradeMax,
        prevGradeRaw: prevVal,
        url: entry.url,
      });
    }
  }

  const prevFileSet = new Set<string>(
    (prevSnapshot.files || []).map((sig) => normalizeCourseFileSignature(sig))
  );
  const seenNewFiles = new Set<string>();
  const newFiles: WhatsNewFileItem[] = [];
  for (const file of currentSyncResult.files || []) {
    if (!isCoursePreviouslyTracked(file.courseId)) continue;
    const sig = getCourseFileSignature(file);
    if (!prevFileSet.has(sig) && !seenNewFiles.has(sig)) {
      seenNewFiles.add(sig);
      newFiles.push({
        signature: sig,
        courseId: file.courseId,
        courseName: file.courseName,
        fileName: file.fileName,
        sectionName: file.sectionName,
        url: file.downloadUrl || file.fileUrl,
        file,
      });
    }
  }

  const prevRecSet = new Set<string>(
    (prevSnapshot.recordings || []).map((id) => normalizeRecordingId(id)).filter(Boolean)
  );
  const seenNewRecs = new Set<string>();
  const newRecordings: WhatsNewRecordingItem[] = [];
  for (const rec of currentSyncResult.recordings || []) {
    if (!isCoursePreviouslyTracked(rec.courseId)) continue;
    const normId = normalizeRecordingId(rec?.id);
    if (!normId) continue;
    if (!prevRecSet.has(normId) && !seenNewRecs.has(normId)) {
      seenNewRecs.add(normId);
      newRecordings.push({
        id: rec.id,
        courseId: rec.courseId,
        courseName: rec.courseName,
        title: rec.title,
        publishedDate: rec.publishedDate,
        type: rec.type,
        host: rec.host,
        url: rec.recordingUrl,
        recording: rec,
      });
    }
  }

  const prevDeadlines = prevSnapshot.deadlines || {};
  const deadlineChanges: WhatsNewDeadlineChangeItem[] = [];
  for (const a of currentSyncResult.assignments || []) {
    if (!isCoursePreviouslyTracked(a.courseId)) continue;
    const uid = getActivityUid(a);
    if (!Object.prototype.hasOwnProperty.call(prevDeadlines, uid)) {
      continue;
    }
    const prevDl = prevDeadlines[uid] ?? null;
    const curDl = a.deadline ?? null;
    if (normalizeDeadlineForCompare(prevDl) !== normalizeDeadlineForCompare(curDl)) {
      deadlineChanges.push({
        uid,
        courseId: a.courseId,
        courseName: a.courseName,
        title: a.name,
        previousDeadline: prevDl,
        newDeadline: curDl,
        url: a.link,
        assignment: a,
      });
    }
  }

  const totalCount =
    newGrades.length +
    newFiles.length +
    newRecordings.length +
    deadlineChanges.length;

  if (totalCount === 0) {
    return null;
  }

  return {
    newGrades,
    newFiles,
    newRecordings,
    deadlineChanges,
    totalCount,
  };
}
