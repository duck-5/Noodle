import {
  SyncResult,
  MoodleCourse,
  CourseSection,
  CourseFile,
  CourseFolder,
  Assignment,
} from './types.js';
import {
  groupEnrolledCourses,
  aggregateUnifiedCourseItems,
  cleanCourseDisplayName,
} from './courseGrouping.js';

const ILLEGAL_PATH_CHARS_REGEX = /[\\/:*?"<>|\x00-\x1f]/g;
const WINDOWS_RESERVED_NAME_REGEX = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i;

export interface PlannedLocalFile {
  moodleFileId: string;
  courseId: number;
  sourceCourseId: number;
  courseFolderName: string;
  relativePath: string;
  fileName: string;
  fileUrl: string;
  canonicalUrlPath: string;
  fileSize: number;
  timeModified: number;
  kind: 'resource' | 'folder' | 'assignment_attachment' | 'assignment_submission';
}

export interface LocalFsManifestLike {
  moodleFileId: string;
  relativePath: string;
  lastModified: number;
  size?: number;
  canonicalUrlPath?: string;
}

export interface LocalFsPlanOptions {
  trackedCourseIds?: number[];
  enrolledCourses?: MoodleCourse[];
  coursesCustomNames?: Record<number, string>;
  useCourseNicknames?: boolean;
  includeAssignments?: boolean;
  includeSubmissions?: boolean;
  existingCourseFolderNames?: Record<number, string>;
  existingManifest?: Record<string, LocalFsManifestLike>;
}

export interface LocalFsTreePlan {
  files: PlannedLocalFile[];
  courseFolderNames: Record<number, string>;
}

export type LocalFsDiffReason = 'new' | 'updated';

export interface LocalFsDiffItem {
  file: PlannedLocalFile;
  reason: LocalFsDiffReason;
}

export interface LocalFsDiffResult {
  toDownload: LocalFsDiffItem[];
  unchanged: LocalFsManifestLike[];
  skippedTooLarge: PlannedLocalFile[];
}

/**
 * Truncates a segment cleanly to maxLength while preserving a short file extension if present.
 */
function truncateSegmentPreservingExt(name: string, maxLength: number): string {
  if (name.length <= maxLength) return name;
  const dotIdx = name.lastIndexOf('.');
  if (dotIdx > 0 && name.length - dotIdx <= 12 && maxLength > name.length - dotIdx + 1) {
    const ext = name.slice(dotIdx);
    const base = name.slice(0, maxLength - ext.length).replace(/[. ]+$/, '');
    return `${base || '_'}${ext}`;
  }
  return name.slice(0, maxLength).replace(/[. ]+$/, '') || '_';
}

/**
 * Sanitizes a single directory or file name segment so it is valid across Windows, macOS, Linux,
 * Chromium File System Access API, and Firefox browser.downloads.download().
 */
export function sanitizePathSegment(segment: string, maxLength = 100): string {
  let clean = String(segment || '')
    .replace(ILLEGAL_PATH_CHARS_REGEX, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[. ]+$/, '');

  if (!clean || clean === '.' || clean === '..' || /^\.+$/.test(clean)) {
    return '_';
  }

  if (WINDOWS_RESERVED_NAME_REGEX.test(clean)) {
    clean = `_${clean}`;
  }

  clean = truncateSegmentPreservingExt(clean, maxLength);
  if (WINDOWS_RESERVED_NAME_REGEX.test(clean)) {
    clean = `_${clean}`.slice(0, maxLength);
  }
  return clean || '_';
}

/**
 * Sanitizes a forward-slash relative path, stripping traversal sequences (.. / .),
 * sanitizing every segment, and bounding total path length.
 */
export function sanitizeRelativePath(relativePath: string, maxTotalLength = 210): string {
  const rawSegments = String(relativePath || '').replace(/\\/g, '/').split('/');
  const safeSegments: string[] = [];

  for (const raw of rawSegments) {
    const trimmed = raw.trim();
    if (!trimmed || trimmed === '.' || trimmed === '..') continue;
    safeSegments.push(sanitizePathSegment(trimmed));
  }

  if (safeSegments.length === 0) {
    return 'file';
  }

  let joined = safeSegments.join('/');
  if (joined.length <= maxTotalLength) {
    return joined;
  }

  // Proportionally trim intermediate directory segments first while keeping filename readable
  const lastIdx = safeSegments.length - 1;
  const fileSeg = truncateSegmentPreservingExt(safeSegments[lastIdx], Math.min(80, maxTotalLength));
  const dirSegments = safeSegments.slice(0, lastIdx);

  if (dirSegments.length === 0) {
    return fileSeg;
  }

  const budgetForDirs = Math.max(dirSegments.length * 8, maxTotalLength - fileSeg.length - 1);
  const perDirMax = Math.max(8, Math.floor((budgetForDirs - dirSegments.length) / dirSegments.length));
  const compactDirs = dirSegments.map((seg) => sanitizePathSegment(seg, perDirMax));
  joined = [...compactDirs, fileSeg].join('/');

  if (joined.length > maxTotalLength && compactDirs.length > 0) {
    const overflow = joined.length - maxTotalLength;
    const shortenedFile = truncateSegmentPreservingExt(
      fileSeg,
      Math.max(12, fileSeg.length - overflow)
    );
    joined = [...compactDirs, shortenedFile].join('/');
  }

  return joined;
}

/**
 * Extracts a stable URL path without volatile query tokens (?token=..., ?forcedownload=1).
 */
export function getCanonicalFileUrlPath(rawUrl: string): string {
  if (!rawUrl) return '';
  try {
    const parsed = new URL(rawUrl, 'https://moodle.tau.ac.il');
    return `${parsed.origin}${parsed.pathname}`;
  } catch {
    return rawUrl.split('?')[0];
  }
}

function appendCollisionSuffix(relativePath: string, counter: number): string {
  const slashIdx = relativePath.lastIndexOf('/');
  const dirPrefix = slashIdx >= 0 ? relativePath.slice(0, slashIdx + 1) : '';
  const fileName = slashIdx >= 0 ? relativePath.slice(slashIdx + 1) : relativePath;
  const dotIdx = fileName.lastIndexOf('.');
  if (dotIdx > 0) {
    return `${dirPrefix}${fileName.slice(0, dotIdx)} (${counter})${fileName.slice(dotIdx)}`;
  }
  return `${dirPrefix}${fileName} (${counter})`;
}

function unifySyncResultForPlanning(
  syncResult: SyncResult,
  options?: LocalFsPlanOptions
): SyncResult {
  const enrolledCourses = options?.enrolledCourses;
  const trackedCourseIds = options?.trackedCourseIds;
  if (!enrolledCourses || enrolledCourses.length === 0 || !trackedCourseIds || trackedCourseIds.length === 0) {
    return syncResult;
  }

  const grouped = groupEnrolledCourses(enrolledCourses);
  const trackedSet = new Set(trackedCourseIds);
  const multiPortalGroups = grouped.academicCourses
    .filter((u) => u.subCourses.length > 1 && trackedSet.has(u.id))
    .map((u) => ({
      ...u,
      subCourses: u.subCourses.filter((s) => trackedSet.has(s.courseId)),
    }))
    .filter((u) => u.subCourses.length > 1);

  if (multiPortalGroups.length === 0) {
    return syncResult;
  }

  const childCourseIds = new Set<number>();
  for (const u of multiPortalGroups) {
    for (const s of u.subCourses) {
      if (s.courseId !== u.id) childCourseIds.add(s.courseId);
    }
  }
  if (childCourseIds.size === 0) {
    return syncResult;
  }

  let assignments = (syncResult.assignments || []).filter((a) => !childCourseIds.has(a.courseId));
  let files = (syncResult.files || []).filter((f) => !childCourseIds.has(f.courseId));
  let folders = (syncResult.folders || []).filter((fld) => !childCourseIds.has(fld.courseId));
  let sections = (syncResult.sections || []).filter((sec) => !childCourseIds.has(sec.courseId));

  for (const u of multiPortalGroups) {
    const agg = aggregateUnifiedCourseItems(u, syncResult);
    assignments = assignments.filter((a) => a.courseId !== u.id).concat(agg.assignments);
    files = files.filter((f) => f.courseId !== u.id).concat(agg.files);
    folders = folders.filter((fld) => fld.courseId !== u.id).concat(agg.folders);
    sections = sections.filter((sec) => sec.courseId !== u.id).concat(agg.sections);
  }

  return {
    ...syncResult,
    assignments,
    files,
    folders,
    sections,
  };
}

function resolveSectionPathSegments(
  sectionId: number | undefined,
  fallbackSectionName: string | undefined,
  sectionById: Map<number, CourseSection>
): string[] {
  if (sectionId !== undefined && sectionById.has(sectionId)) {
    const chain: string[] = [];
    const visited = new Set<number>();
    let cursor: CourseSection | undefined = sectionById.get(sectionId);
    while (cursor && !visited.has(cursor.id)) {
      visited.add(cursor.id);
      chain.unshift(sanitizePathSegment(cursor.name || 'General'));
      cursor =
        cursor.parentSectionId !== null && cursor.parentSectionId !== undefined
          ? sectionById.get(cursor.parentSectionId)
          : undefined;
    }
    if (chain.length > 0) {
      return chain;
    }
  }

  return [sanitizePathSegment(fallbackSectionName || 'General')];
}

/**
 * Builds a deterministic, cross-OS-safe mirrored directory tree plan from SyncResult.
 */
export function buildLocalFsTreePlan(
  syncResult: SyncResult,
  options: LocalFsPlanOptions = {}
): LocalFsTreePlan {
  const effectiveSync = unifySyncResultForPlanning(syncResult, options);
  const useNicknames = options.useCourseNicknames ?? true;
  const includeAssignments = options.includeAssignments ?? true;
  const includeSubmissions = options.includeSubmissions ?? false;
  const existingFolders = options.existingCourseFolderNames || {};
  const existingManifest = options.existingManifest || {};

  // Build course raw-name lookup
  const rawCourseNameById = new Map<number, string>();
  for (const c of options.enrolledCourses || []) {
    rawCourseNameById.set(c.id, cleanCourseDisplayName(c.fullname) || c.fullname || c.shortname);
  }
  for (const f of effectiveSync.files || []) {
    if (!rawCourseNameById.has(f.courseId) && f.courseName) {
      rawCourseNameById.set(f.courseId, cleanCourseDisplayName(f.courseName) || f.courseName);
    }
  }
  for (const fld of effectiveSync.folders || []) {
    if (!rawCourseNameById.has(fld.courseId) && fld.courseName) {
      rawCourseNameById.set(fld.courseId, cleanCourseDisplayName(fld.courseName) || fld.courseName);
    }
  }
  for (const a of effectiveSync.assignments || []) {
    if (!rawCourseNameById.has(a.courseId) && a.courseName) {
      rawCourseNameById.set(a.courseId, cleanCourseDisplayName(a.courseName) || a.courseName);
    }
  }

  // Discover all courseIds present in downloadable items (scoped to trackedCourseIds when provided)
  const trackedSet =
    options.trackedCourseIds && options.trackedCourseIds.length > 0
      ? new Set(options.trackedCourseIds)
      : null;
  const courseIdSet = new Set<number>();
  for (const f of effectiveSync.files || []) {
    if (!f.folderId && f.fileUrl && (!trackedSet || trackedSet.has(f.courseId))) {
      courseIdSet.add(f.courseId);
    }
  }
  for (const fld of effectiveSync.folders || []) {
    if (fld.files?.length && (!trackedSet || trackedSet.has(fld.courseId))) {
      courseIdSet.add(fld.courseId);
    }
  }
  if (includeAssignments) {
    for (const a of effectiveSync.assignments || []) {
      if (
        ((a.attachments && a.attachments.length > 0) || (includeSubmissions && a.submittedFiles?.length)) &&
        (!trackedSet || trackedSet.has(a.courseId))
      ) {
        courseIdSet.add(a.courseId);
      }
    }
  }

  // Assign deterministic, collision-free folder names per courseId.
  // Seed usedCourseFoldersLower from existingFolders first so newly introduced courses
  // with smaller courseIds cannot hijack an already-anchored folder name.
  const courseFolderNames: Record<number, string> = {};
  const usedCourseFoldersLower = new Set<string>();
  const existingEntries = Object.entries(existingFolders)
    .map(([id, name]) => ({
      cId: Number(id),
      name: typeof name === 'string' && name.trim() ? sanitizePathSegment(name) : '',
    }))
    .filter((entry) => Number.isFinite(entry.cId) && entry.name.length > 0)
    .sort((a, b) => a.cId - b.cId);

  for (const entry of existingEntries) {
    let resolved = entry.name;
    if (usedCourseFoldersLower.has(resolved.toLowerCase())) {
      resolved = sanitizePathSegment(`${resolved} (${entry.cId})`);
    }
    while (usedCourseFoldersLower.has(resolved.toLowerCase())) {
      resolved = sanitizePathSegment(`${resolved}_`);
    }
    usedCourseFoldersLower.add(resolved.toLowerCase());
    courseFolderNames[entry.cId] = resolved;
  }

  const sortedCourseIds = Array.from(courseIdSet).sort((a, b) => a - b);
  for (const cId of sortedCourseIds) {
    if (courseFolderNames[cId]) {
      continue;
    }

    const nickname = useNicknames ? options.coursesCustomNames?.[cId]?.trim() : '';
    const rawName = nickname || rawCourseNameById.get(cId) || `Course ${cId}`;
    let candidate = sanitizePathSegment(rawName);

    if (usedCourseFoldersLower.has(candidate.toLowerCase())) {
      candidate = sanitizePathSegment(`${candidate} (${cId})`);
    }
    while (usedCourseFoldersLower.has(candidate.toLowerCase())) {
      candidate = sanitizePathSegment(`${candidate}_`);
    }
    usedCourseFoldersLower.add(candidate.toLowerCase());
    courseFolderNames[cId] = candidate;
  }

  // Index sections by ID for 2-level hierarchy resolution
  const sectionById = new Map<number, CourseSection>();
  for (const sec of effectiveSync.sections || []) {
    sectionById.set(sec.id, sec);
  }

  interface PendingLocalItem {
    moodleFileId: string;
    courseId: number;
    sourceCourseId: number;
    courseFolderName: string;
    segments: string[];
    rawFileName: string;
    fileUrl: string;
    fileSize: number;
    timeModified: number;
    kind: PlannedLocalFile['kind'];
  }

  const pendingItems: PendingLocalItem[] = [];
  const seenFileIds = new Set<string>();

  const queueItem = (item: PendingLocalItem) => {
    if (!item.fileUrl || seenFileIds.has(item.moodleFileId)) return;
    seenFileIds.add(item.moodleFileId);
    pendingItems.push(item);
  };

  // 1. Standalone resource files (exclude folderId files to avoid CR-09 duplication)
  const standaloneFiles: CourseFile[] = (effectiveSync.files || []).filter(
    (f) => !f.folderId && Boolean(f.fileUrl)
  );
  for (const f of standaloneFiles) {
    if (trackedSet && !trackedSet.has(f.courseId)) continue;
    const courseFolder = courseFolderNames[f.courseId];
    if (!courseFolder) continue;
    const srcCourseId = f.sourceCourseId ?? f.courseId;
    const sectionSegs = resolveSectionPathSegments(f.sectionId, f.sectionName, sectionById);
    const moodleFileId = `res:${srcCourseId}:${f.id ?? 0}:${f.fileName}`;
    queueItem({
      moodleFileId,
      courseId: f.courseId,
      sourceCourseId: srcCourseId,
      courseFolderName: courseFolder,
      segments: sectionSegs,
      rawFileName: f.fileName,
      fileUrl: f.fileUrl,
      fileSize: f.fileSize,
      timeModified: f.timeModified,
      kind: 'resource',
    });
  }

  // 2. Moodle folder modules (mod_folder) with internal relativePath hierarchy
  const folders: CourseFolder[] = effectiveSync.folders || [];
  for (const fld of folders) {
    if (trackedSet && !trackedSet.has(fld.courseId)) continue;
    const courseFolder = courseFolderNames[fld.courseId];
    if (!courseFolder) continue;
    const srcCourseId = fld.sourceCourseId ?? fld.courseId;
    const sectionSegs = resolveSectionPathSegments(fld.sectionId, fld.sectionName, sectionById);
    const folderSeg = sanitizePathSegment(fld.name || `Folder ${fld.id}`);

    for (const ff of fld.files || []) {
      if (!ff.fileUrl) continue;
      const innerRelSegs = (ff.relativePath || '')
        .replace(/\\/g, '/')
        .split('/')
        .map((s) => s.trim())
        .filter((s) => s !== '' && s !== '.' && s !== '..')
        .map((s) => sanitizePathSegment(s));
      const moodleFileId = `fld:${srcCourseId}:${fld.id}:${ff.relativePath || ''}:${ff.fileName}`;
      queueItem({
        moodleFileId,
        courseId: fld.courseId,
        sourceCourseId: srcCourseId,
        courseFolderName: courseFolder,
        segments: [...sectionSegs, folderSeg, ...innerRelSegs],
        rawFileName: ff.fileName,
        fileUrl: ff.fileUrl,
        fileSize: ff.fileSize,
        timeModified: ff.timeModified,
        kind: 'folder',
      });
    }
  }

  // 3. Assignment attachments & optional student submissions
  if (includeAssignments) {
    const assigns: Assignment[] = effectiveSync.assignments || [];
    for (const a of assigns) {
      if (trackedSet && !trackedSet.has(a.courseId)) continue;
      const courseFolder = courseFolderNames[a.courseId];
      if (!courseFolder) continue;
      const srcCourseId = a.sourceCourseId ?? a.courseId;
      const sectionSegs = resolveSectionPathSegments(a.sectionId, a.sectionName, sectionById);
      const assignSeg = sanitizePathSegment(a.name || `Assignment ${a.id}`);

      for (const att of a.attachments || []) {
        if (!att.url) continue;
        const moodleFileId = `asg_att:${srcCourseId}:${a.id}:${att.name}`;
        queueItem({
          moodleFileId,
          courseId: a.courseId,
          sourceCourseId: srcCourseId,
          courseFolderName: courseFolder,
          segments: [...sectionSegs, assignSeg],
          rawFileName: att.name,
          fileUrl: att.url,
          fileSize: att.fileSize || 0,
          timeModified: att.timeModified || 0,
          kind: 'assignment_attachment',
        });
      }

      if (includeSubmissions && a.submittedFiles) {
        for (const sub of a.submittedFiles) {
          if (!sub.url) continue;
          const moodleFileId = `asg_sub:${srcCourseId}:${a.id}:${sub.name}`;
          queueItem({
            moodleFileId,
            courseId: a.courseId,
            sourceCourseId: srcCourseId,
            courseFolderName: courseFolder,
            segments: [...sectionSegs, assignSeg, 'Submitted'],
            rawFileName: sub.name,
            fileUrl: sub.url,
            fileSize: sub.fileSize || 0,
            timeModified: sub.timeModified || 0,
            kind: 'assignment_submission',
          });
        }
      }
    }
  }

  // Pre-seed reservedPathOwner and usedDirsLower from existingManifest for files still present
  // in the current sync so newly discovered files cannot hijack and overwrite existing synced files.
  const reservedPathOwner = new Map<string, string>();
  const usedPathsLower = new Set<string>();
  const usedDirsLower = new Set<string>();

  for (const item of pendingItems) {
    const prev = existingManifest[item.moodleFileId];
    if (!prev?.relativePath) continue;
    const cleanPrev = sanitizeRelativePath(prev.relativePath);
    if (!cleanPrev) continue;
    const lowerPrev = cleanPrev.toLowerCase();
    const segs = lowerPrev.split('/');
    let ancestorConflictsWithFile = false;
    for (let i = 0; i < segs.length - 1; i++) {
      if (reservedPathOwner.has(segs.slice(0, i + 1).join('/'))) {
        ancestorConflictsWithFile = true;
        break;
      }
    }
    if (ancestorConflictsWithFile || reservedPathOwner.has(lowerPrev) || usedDirsLower.has(lowerPrev)) {
      continue;
    }
    reservedPathOwner.set(lowerPrev, item.moodleFileId);
    for (let i = 0; i < segs.length - 1; i++) {
      usedDirsLower.add(segs.slice(0, i + 1).join('/'));
    }
  }

  const isFilePathTaken = (lowerPath: string, ownerId: string): boolean => {
    if (usedPathsLower.has(lowerPath)) return true;
    const owner = reservedPathOwner.get(lowerPath);
    return owner !== undefined && owner !== ownerId;
  };

  const hasAnyPathConflict = (candidatePath: string, ownerId: string): boolean => {
    const lower = candidatePath.toLowerCase();
    if (isFilePathTaken(lower, ownerId) || usedDirsLower.has(lower)) {
      return true;
    }
    const segs = lower.split('/');
    for (let i = 0; i < segs.length - 1; i++) {
      if (isFilePathTaken(segs.slice(0, i + 1).join('/'), ownerId)) {
        return true;
      }
    }
    return false;
  };

  const resolveNonCollidingPath = (initialPath: string, ownerId: string): string => {
    const segs = initialPath.split('/');
    for (let i = 0; i < segs.length - 1; i++) {
      let prefixLower = segs.slice(0, i + 1).join('/').toLowerCase();
      if (isFilePathTaken(prefixLower, ownerId)) {
        const baseSeg = segs[i];
        let dirCounter = 2;
        while (isFilePathTaken(prefixLower, ownerId)) {
          segs[i] = sanitizePathSegment(`${baseSeg} (${dirCounter++})`);
          prefixLower = segs.slice(0, i + 1).join('/').toLowerCase();
        }
      }
    }

    const dirSafePath = segs.join('/');
    let candidate = dirSafePath;
    let counter = 2;
    while (
      isFilePathTaken(candidate.toLowerCase(), ownerId) ||
      usedDirsLower.has(candidate.toLowerCase())
    ) {
      candidate = appendCollisionSuffix(dirSafePath, counter++);
    }
    return candidate;
  };

  const planned: PlannedLocalFile[] = [];
  for (const item of pendingItems) {
    const safeFileName = sanitizePathSegment(item.rawFileName || 'file');
    let relPath = sanitizeRelativePath([item.courseFolderName, ...item.segments, safeFileName].join('/'));

    const prev = existingManifest[item.moodleFileId];
    if (prev?.relativePath) {
      const cleanPrev = sanitizeRelativePath(prev.relativePath);
      if (cleanPrev && !hasAnyPathConflict(cleanPrev, item.moodleFileId)) {
        relPath = cleanPrev;
      }
    }

    const candidate = resolveNonCollidingPath(relPath, item.moodleFileId);
    const candidateLower = candidate.toLowerCase();
    usedPathsLower.add(candidateLower);
    reservedPathOwner.set(candidateLower, item.moodleFileId);
    const finalSegs = candidateLower.split('/');
    for (let i = 0; i < finalSegs.length - 1; i++) {
      usedDirsLower.add(finalSegs.slice(0, i + 1).join('/'));
    }

    const finalFileName = candidate.slice(candidate.lastIndexOf('/') + 1);
    planned.push({
      moodleFileId: item.moodleFileId,
      courseId: item.courseId,
      sourceCourseId: item.sourceCourseId,
      courseFolderName: item.courseFolderName,
      relativePath: candidate,
      fileName: finalFileName,
      fileUrl: item.fileUrl,
      canonicalUrlPath: getCanonicalFileUrlPath(item.fileUrl),
      fileSize: Math.max(0, Number(item.fileSize) || 0),
      timeModified: Math.max(0, Number(item.timeModified) || 0),
      kind: item.kind,
    });
  }

  return {
    files: planned,
    courseFolderNames,
  };
}

/**
 * Compares the desired tree plan against the persisted local FS manifest to isolate
 * newly added and modified files while enforcing maxFileSizeMb bounds.
 */
export function planLocalFsDiff(
  plan: LocalFsTreePlan,
  existingManifest: Record<string, LocalFsManifestLike>,
  options: { maxFileSizeMb?: number } = {}
): LocalFsDiffResult {
  const maxBytes =
    options.maxFileSizeMb && options.maxFileSizeMb > 0
      ? options.maxFileSizeMb * 1024 * 1024
      : Infinity;

  const toDownload: LocalFsDiffItem[] = [];
  const unchanged: LocalFsManifestLike[] = [];
  const skippedTooLarge: PlannedLocalFile[] = [];

  for (const file of plan.files) {
    if (file.fileSize > 0 && file.fileSize > maxBytes) {
      skippedTooLarge.push(file);
      continue;
    }

    const prev = existingManifest[file.moodleFileId];
    if (!prev) {
      toDownload.push({ file, reason: 'new' });
      continue;
    }

    const isTimeNewer = file.timeModified > 0 && file.timeModified > (prev.lastModified || 0);
    const isSizeChanged =
      file.fileSize > 0 && Boolean(prev.size) && prev.size! > 0 && file.fileSize !== prev.size;
    const isUrlChanged =
      Boolean(prev.canonicalUrlPath) &&
      Boolean(file.canonicalUrlPath) &&
      prev.canonicalUrlPath !== file.canonicalUrlPath;

    if (isTimeNewer || isSizeChanged || isUrlChanged) {
      toDownload.push({ file, reason: 'updated' });
    } else {
      unchanged.push(prev);
    }
  }

  return {
    toDownload,
    unchanged,
    skippedTooLarge,
  };
}

