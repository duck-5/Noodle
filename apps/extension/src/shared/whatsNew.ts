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

export function getCourseFileSignature(file: CourseFile): string {
  const cleanUrl = (file.fileUrl || '').split('?')[0].trim();
  const identifier = cleanUrl || file.fileName;
  return `${file.courseId}:${identifier}`;
}

function normalizeDeadlineForCompare(deadline: string | null | undefined): string | null {
  if (!deadline) return null;
  const parsed = new Date(deadline).getTime();
  if (!Number.isNaN(parsed)) {
    return String(parsed);
  }
  return deadline.trim();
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
    if (a.grade !== null && a.grade !== undefined) {
      const key = getActivityUid(a);
      if (!seenKeys.has(key)) {
        seenKeys.add(key);
        entries.push({
          key,
          courseId: a.courseId,
          courseName: a.courseName || courseNameById.get(a.courseId) || `Course ${a.courseId}`,
          title: a.name,
          gradeRaw: a.grade,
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
      if (item.gradeRaw === null || item.gradeRaw === undefined) continue;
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
          gradeRaw: item.gradeRaw,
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
    if (r?.id) {
      recordingSet.add(r.id);
    }
  }

  const deadlines: Record<string, string | null> = {};
  for (const a of syncResult.assignments || []) {
    deadlines[getActivityUid(a)] = a.deadline ?? null;
  }

  return {
    capturedAt: syncResult.syncedAt || new Date().toISOString(),
    grades,
    files: Array.from(fileSet),
    recordings: Array.from(recordingSet),
    deadlines,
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

  const prevGrades = prevSnapshot.grades || {};
  const newGrades: WhatsNewGradeItem[] = [];
  for (const entry of extractPublishedGrades(currentSyncResult)) {
    const hasPrev = Object.prototype.hasOwnProperty.call(prevGrades, entry.key);
    const prevVal = hasPrev ? prevGrades[entry.key] : null;
    if (!hasPrev || prevVal !== entry.gradeRaw) {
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

  const prevFileSet = new Set<string>(prevSnapshot.files || []);
  const seenNewFiles = new Set<string>();
  const newFiles: WhatsNewFileItem[] = [];
  for (const file of currentSyncResult.files || []) {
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

  const prevRecSet = new Set<string>(prevSnapshot.recordings || []);
  const seenNewRecs = new Set<string>();
  const newRecordings: WhatsNewRecordingItem[] = [];
  for (const rec of currentSyncResult.recordings || []) {
    if (!rec?.id) continue;
    if (!prevRecSet.has(rec.id) && !seenNewRecs.has(rec.id)) {
      seenNewRecs.add(rec.id);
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
