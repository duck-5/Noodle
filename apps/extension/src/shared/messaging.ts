import {
  createDefaultSessionKeepAliveState,
  type SyncResult,
  type CourseStaffMember,
  type SyncScope,
  type SessionKeepAliveState,
} from '@tautracker/moodle-client';
import type { StoreVersionCheckResult } from './versionChecker.js';
import browser from 'webextension-polyfill';

function rawSendMessage(msg: unknown): Promise<any> {
  if (typeof chrome !== 'undefined' && chrome.runtime?.sendMessage) {
    return new Promise((resolve, reject) => {
      chrome.runtime.sendMessage(msg, (response) => {
        if (chrome.runtime.lastError) {
          reject(new Error(chrome.runtime.lastError.message));
        } else {
          resolve(response);
        }
      });
    });
  }
  return browser.runtime.sendMessage(msg);
}

export async function sendMessageToBackground(message: any): Promise<any> {
  const delays = [200, 500, 1000, 1500]; // Multi-stage progressive backoff allowing up to ~3.2s for dormant SW to boot
  const maxRetries = delays.length;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      const response = await rawSendMessage(message);
      return response;
    } catch (error: unknown) {
      const err = error as Error;
      if (err.message?.includes('Extension context invalidated')) {
        console.warn('[TauTracker] Extension context invalidated (extension was reloaded/updated). Please refresh this page.');
        return { success: false, error: 'Extension context invalidated. Please refresh the page.' };
      }

      // The service worker may have been terminated (MV3 lifecycle). The first
      // sendMessage attempt triggers Chrome to restart the SW, but the message
      // itself is dropped. Wait briefly with progressive backoff for the SW to spin up.
      const isNotReady = err.message?.includes('Receiving end does not exist');
      if (isNotReady && attempt < maxRetries) {
        const delay = delays[attempt];
        console.warn(`[TauTracker] SW not ready (attempt ${attempt + 1}/${maxRetries}), retrying in ${delay}ms…`);
        await new Promise((r) => setTimeout(r, delay));
        continue;
      }

      if (isNotReady) {
        console.warn('[TauTracker] SW retry also failed after maximum attempts:', err.message);
        return { success: false, error: 'Service Worker not responding. Please reload the extension.' };
      }

      console.warn('[TauTracker] SW message port closed:', err.message);
      return { success: false, error: err.message };
    }
  }

  return { success: false, error: 'Maximum attempts reached.' };
}

export async function validateTokenOnBackground(
  token: string
): Promise<{ success: boolean; info?: any; error?: string }> {
  return sendMessageToBackground({ type: 'VALIDATE_TOKEN', token });
}

export async function fetchEnrolledCoursesOnBackground(
  token: string
): Promise<{ success: boolean; courses?: any[]; error?: string; errorcode?: string }> {
  return sendMessageToBackground({ type: 'FETCH_ENROLLED_COURSES', token });
}

export async function syncNowOnBackground(scope: SyncScope = 'all'): Promise<{ success: boolean; result?: SyncResult; error?: string }> {
  return sendMessageToBackground({ type: 'SYNC_NOW', scope });
}

export async function syncGoogleTasksOnBackground(
  interactive = false
): Promise<{ success: boolean; status?: string; error?: string }> {
  return sendMessageToBackground({ type: 'SYNC_GOOGLE_TASKS', interactive });
}

export async function loginTauSsoOnBackground(
  username: string,
  idNumber: string,
  pass: string,
  skipInvalidate: boolean = false
): Promise<{ success: boolean; token?: string; error?: string }> {
  return sendMessageToBackground({ type: 'LOGIN_TAU_SSO', username, idNumber, pass, skipInvalidate });
}

export async function logoutOnBackground(): Promise<{ success: boolean; error?: string }> {
  return sendMessageToBackground({ type: 'LOGOUT' });
}

export async function startLocalFsSyncOnBackground(forceRescan = false): Promise<{ success: boolean; error?: string }> {
  return sendMessageToBackground({ type: 'LOCAL_FS_START_SYNC', forceRescan });
}

export async function pauseLocalFsSyncOnBackground(): Promise<{ success: boolean; error?: string }> {
  return sendMessageToBackground({ type: 'LOCAL_FS_PAUSE' });
}

export async function resumeLocalFsSyncOnBackground(): Promise<{ success: boolean; error?: string }> {
  return sendMessageToBackground({ type: 'LOCAL_FS_RESUME' });
}

export async function retryFailedLocalFsOnBackground(): Promise<{ success: boolean; error?: string }> {
  return sendMessageToBackground({ type: 'LOCAL_FS_RETRY_FAILED' });
}

export async function resetLocalFsFolderOnBackground(): Promise<{ success: boolean; error?: string }> {
  return sendMessageToBackground({ type: 'LOCAL_FS_RESET_FOLDER' });
}

export interface ScannedLocalFileMetadata {
  relativePath: string;
  size: number;
  lastModified: number;
}

export async function adoptScannedLocalFilesOnBackground(
  files: ScannedLocalFileMetadata[]
): Promise<{ success: boolean; adoptedCount?: number; totalSynced?: number; error?: string }> {
  return sendMessageToBackground({ type: 'LOCAL_FS_ADOPT_SCANNED', files });
}

export async function reconcileLocalFsOnBackground(): Promise<{
  success: boolean;
  repaired?: number;
  cleared?: number;
  confirmedMissingIds?: string[];
  error?: string;
}> {
  return sendMessageToBackground({ type: 'LOCAL_FS_RECONCILE' });
}

export async function fetchCourseStaffOnBackground(
  courseIds: number[],
  courseBaseUrls?: Record<number, string>,
  forceRefresh = false
): Promise<{
  success: boolean;
  byCourseId?: Record<number, CourseStaffMember[]>;
  error?: string;
}> {
  return sendMessageToBackground({ type: 'FETCH_COURSE_STAFF', courseIds, courseBaseUrls, forceRefresh });
}

export async function checkStoreUpdateOnBackground(force = false): Promise<{
  success: boolean;
  result?: StoreVersionCheckResult;
  error?: string;
}> {
  return sendMessageToBackground({ type: 'CHECK_STORE_UPDATE', force });
}

export async function ensureAuthAndOpenUrlOnBackground(
  url: string,
  options?: { active?: boolean }
): Promise<{
  success: boolean;
  opened: boolean;
  reauthenticated?: boolean;
  credentialsInvalidated?: boolean;
  error?: string;
}> {
  const res = await sendMessageToBackground({
    type: 'ENSURE_AUTH_AND_OPEN_URL',
    url,
    active: options?.active,
  });
  return {
    success: Boolean(res?.success),
    opened: Boolean(res?.opened),
    reauthenticated: res?.reauthenticated,
    credentialsInvalidated: res?.credentialsInvalidated,
    error: res?.error,
  };
}

export async function keepSessionsAliveNowOnBackground(force = false): Promise<{
  success: boolean;
  moodleAlive: boolean;
  panoptoAlive: boolean;
  credentialsInvalidated?: boolean;
}> {
  const res = await sendMessageToBackground({
    type: 'KEEP_SESSIONS_ALIVE_NOW',
    force: Boolean(force),
  });
  return {
    success: Boolean(res?.success),
    moodleAlive: Boolean(res?.moodleAlive),
    panoptoAlive: Boolean(res?.panoptoAlive),
    credentialsInvalidated: res?.credentialsInvalidated,
  };
}

export async function getSessionKeepAliveStatusOnBackground(): Promise<{
  enabled: boolean;
  hasCredentials: boolean;
  state: SessionKeepAliveState;
}> {
  const res = await sendMessageToBackground({ type: 'GET_SESSION_KEEP_ALIVE_STATUS' });
  return {
    enabled: Boolean(res?.enabled),
    hasCredentials: Boolean(res?.hasCredentials),
    state: res?.state || createDefaultSessionKeepAliveState(),
  };
}

export async function updateSavedCredentialsOnBackground(
  username: string,
  idNumber: string,
  password: string
): Promise<{ success: boolean; error?: string }> {
  const res = await sendMessageToBackground({
    type: 'UPDATE_SAVED_CREDENTIALS',
    username,
    idNumber,
    password,
  });
  return {
    success: Boolean(res?.success),
    error: res?.error,
  };
}

export async function clearSavedCredentialsOnBackground(): Promise<{ success: boolean }> {
  const res = await sendMessageToBackground({ type: 'CLEAR_SAVED_CREDENTIALS' });
  return { success: Boolean(res?.success) };
}
