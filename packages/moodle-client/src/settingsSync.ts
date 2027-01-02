import { MoodleClient } from './moodleApi.js';

export interface TrackedValue<T> {
  value: T;
  updatedAt: number; // Unix timestamp in ms
  deviceId: string;
}

export const WATCHED_RECORDINGS_AT_MAX_AGE_DAYS = 90;
export const RELATIVE_PROGRESS_MIN_DAYS = 1;
export const RELATIVE_PROGRESS_MAX_DAYS = 15;
export const RELATIVE_PROGRESS_DEFAULT_DAYS = 7;

export function clampRelativeProgressDays(days: unknown): number {
  if (days === null || days === undefined || days === '') {
    return RELATIVE_PROGRESS_DEFAULT_DAYS;
  }
  const num = typeof days === 'number' ? days : Number(days);
  if (!Number.isFinite(num)) return RELATIVE_PROGRESS_DEFAULT_DAYS;
  return Math.max(RELATIVE_PROGRESS_MIN_DAYS, Math.min(RELATIVE_PROGRESS_MAX_DAYS, Math.round(num)));
}

/**
 * Prunes `watchedRecordingsAt` (recordingId -> Unix epoch seconds) to a rolling window
 * (default 90 days) so cross-device sync payloads stay compact within browser storage quotas.
 */
export function pruneWatchedRecordingsAt(
  map: Record<string, number> | null | undefined,
  nowMs: number = Date.now(),
  maxAgeDays: number = WATCHED_RECORDINGS_AT_MAX_AGE_DAYS,
  activeWatchedIds?: Iterable<string>
): Record<string, number> {
  if (!map || typeof map !== 'object' || Array.isArray(map)) return {};
  const nowSec = Math.floor(nowMs / 1000);
  const minSec = nowSec - Math.max(1, maxAgeDays) * 86400;
  const maxSec = nowSec + 86400; // small clock-skew tolerance
  const activeSet = activeWatchedIds ? new Set(activeWatchedIds) : null;
  const out: Record<string, number> = {};

  for (const [rawKey, rawTs] of Object.entries(map)) {
    const key = String(rawKey).trim();
    if (!key) continue;
    if (activeSet && !activeSet.has(key)) continue;
    const ts = Math.floor(Number(rawTs));
    if (!Number.isFinite(ts) || ts <= 0) continue;
    if (ts >= minSec && ts <= maxSec) {
      out[key] = ts;
    }
  }
  return out;
}

export interface SharedSettings {
  hidden_assignments?: TrackedValue<number[]>;
  completed_assignments?: TrackedValue<number[]>;
  uncompleted_assignments?: TrackedValue<number[]>;
  theme?: TrackedValue<string>;
  watchedRecordingsAt?: TrackedValue<Record<string, number>>;
  relativeProgressEnabled?: TrackedValue<boolean>;
  relativeProgressDays?: TrackedValue<number>;
  statisticsViewMode?: TrackedValue<'cards' | 'list'>;
  // Allow arbitrary extra settings
  [key: string]: TrackedValue<any> | undefined;
}

/**
 * Resolves the active UI theme, supporting static themes ('dark', 'noodle', 'coffee', 'light'),
 * OS-matched scheduling ('system'), and dynamic theme-by-time scheduling ('time').
 */
export function getEffectiveTheme(
  theme?: string | null,
  dayStart = 7,
  dayEnd = 17,
  currentHour = new Date().getHours(),
  systemScheme?: 'light' | 'dark' | null
): 'dark' | 'noodle' | 'coffee' | 'light' {
  if (!theme || theme === 'noodle') return 'noodle';
  if (theme === 'dark' || theme === 'coffee' || theme === 'light') return theme;
  if (theme === 'system') {
    if (systemScheme === 'dark') return 'dark';
    return 'light';
  }
  if (theme === 'time') {
    if (dayStart <= dayEnd) {
      return currentHour >= dayStart && currentHour < dayEnd ? 'noodle' : 'coffee';
    } else {
      return currentHour >= dayStart || currentHour < dayEnd ? 'noodle' : 'coffee';
    }
  }
  return 'noodle';
}

export class SettingsSyncManager {
  constructor(private moodleClient: MoodleClient, private deviceId: string) {}

  /**
   * Helper to create or update a tracked value.
   */
  public createTrackedValue<T>(value: T): TrackedValue<T> {
    return {
      value,
      updatedAt: Date.now(),
      deviceId: this.deviceId,
    };
  }

  /**
   * Merges local settings with remote settings.
   * For each key, it picks the TrackedValue with the highest `updatedAt` timestamp.
   * If a value only exists on one side, it is kept.
   * 
   * Returns an object containing the `mergedSettings` and a boolean `needsUpload`
   * which is true if the local settings had newer data than remote.
   */
  public mergeSettings(local: SharedSettings, remote: SharedSettings): { merged: SharedSettings; needsUpload: boolean } {
    const merged: SharedSettings = {};
    let needsUpload = false;

    // Get all unique keys from both local and remote
    const allKeys = new Set([...Object.keys(local), ...Object.keys(remote)]);

    for (const key of allKeys) {
      const localVal = local[key];
      const remoteVal = remote[key];

      if (localVal && remoteVal) {
        if (localVal.updatedAt > remoteVal.updatedAt) {
          merged[key] = localVal;
          needsUpload = true; // We have newer data to push
        } else if (remoteVal.updatedAt > localVal.updatedAt) {
          merged[key] = remoteVal;
        } else {
          // Exactly the same timestamp, fallback to keeping remote to avoid unnecessary uploads
          merged[key] = remoteVal;
        }
      } else if (localVal && !remoteVal) {
        merged[key] = localVal;
        needsUpload = true; // Local has a new setting remote doesn't know about
      } else if (remoteVal && !localVal) {
        merged[key] = remoteVal;
      }
    }

    return { merged, needsUpload };
  }

  /**
   * Performs a full sync operation:
   * 1. Fetches remote settings from Moodle Calendar.
   * 2. Merges with provided local settings based on timestamps.
   * 3. Uploads back to Moodle if local had newer changes.
   * 4. Returns the final merged settings state.
   */
  public async sync(localSettings: SharedSettings): Promise<SharedSettings> {
    // Do NOT swallow loadNoodleSettings() errors: abort/propagate so transient network/auth/parse
    // failures never overwrite remote settings with local defaults.
    const remoteSettings: SharedSettings | null = await this.moodleClient.loadNoodleSettings();

    if (remoteSettings === null || remoteSettings === undefined) {
      // Remote genuinely has no NOODLE_SYNC_DATA event yet, so initialize it with local settings
      if (Object.keys(localSettings).length > 0) {
        try {
          await this.moodleClient.saveNoodleSettings(JSON.stringify(localSettings));
        } catch (e) {
          console.warn('[SettingsSyncManager] Failed to save local settings to Moodle.', e);
        }
      }
      return localSettings;
    }

    const { merged, needsUpload } = this.mergeSettings(localSettings, remoteSettings);

    if (needsUpload) {
      try {
        await this.moodleClient.saveNoodleSettings(JSON.stringify(merged));
      } catch (e) {
        console.warn('[SettingsSyncManager] Failed to save merged settings to Moodle.', e);
      }
    }

    return merged;
  }
}
