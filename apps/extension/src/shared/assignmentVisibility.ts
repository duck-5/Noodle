import { getActivityUid, matchesActivityIdentifier } from '@tautracker/moodle-client';

/**
 * Determines whether an assignment's submittable window has passed.
 * When a cutoffDate (grace period) is later than the nominal deadline,
 * the assignment stays active/pending until cutoffDate passes.
 */
export function isAssignmentPastDeadline(
  assign: { deadline?: string | null; cutoffDate?: string | null },
  now: Date = new Date()
): boolean {
  if (!assign.deadline) return false;
  const dueMs = new Date(assign.deadline).getTime();
  if (Number.isNaN(dueMs)) return false;
  const cutoffMs = assign.cutoffDate ? new Date(assign.cutoffDate).getTime() : NaN;
  const effectiveMs = !Number.isNaN(cutoffMs) && cutoffMs > dueMs ? cutoffMs : dueMs;
  return effectiveMs < now.getTime();
}

/**
 * Parses a raw activity identifier ("assign:123", "quiz:45", or numeric 123)
 * into a safe activity stub for matching and unhide/hide fallback when the full
 * assignment object is not currently loaded in memory.
 */
export function parseActivityUidFallback(rawId: number | string): {
  id: number;
  activityType?: 'assign' | 'quiz';
  uid?: string;
} {
  if (typeof rawId === 'number') {
    return { id: rawId };
  }
  const str = String(rawId).trim();
  const prefixed = str.match(/^(assign|quiz):(\d+)$/);
  if (prefixed) {
    const activityType = prefixed[1] as 'assign' | 'quiz';
    const id = Number(prefixed[2]);
    return { id, activityType, uid: `${activityType}:${id}` };
  }
  const numeric = Number(str);
  return {
    id: Number.isFinite(numeric) ? numeric : 0,
    ...(str ? { uid: str } : {}),
  };
}

/**
 * Computes an updated hiddenAssignments list after confirming "Hide All"
 * for one or more lab course IDs using canonical UIDs (never bare numeric IDs).
 */
export function computeLabHiddenAssignments(
  assignments: Array<{
    id: number;
    activityType?: string;
    uid?: string;
    courseId: number;
    sourceCourseId?: number;
  }>,
  labCourseIds: number[],
  existingHidden: Array<number | string> = []
): Array<number | string> {
  if (labCourseIds.length === 0) return [...existingHidden];
  const labCourseSet = new Set(labCourseIds);
  const matching = assignments.filter(
    (a) =>
      labCourseSet.has(a.courseId) ||
      (a.sourceCourseId !== undefined && labCourseSet.has(a.sourceCourseId))
  );
  if (matching.length === 0) return [...existingHidden];

  let nextHidden = [...existingHidden];
  for (const a of matching) {
    const uid = getActivityUid(a);
    const unhiddenKey = `unhidden:${uid}`;
    nextHidden = nextHidden.filter(
      (entry) => entry !== unhiddenKey && !matchesActivityIdentifier(entry, a)
    );
    nextHidden.push(uid);
  }
  return Array.from(new Set(nextHidden));
}
