import { Platform } from 'react-native';
import {
  Assignment,
  decodeHTMLEntities,
  getActivityUid,
  isActivityCompleted,
  isActivityHidden,
} from '@tautracker/moodle-client';
import { getPreference, setPreference } from './database';
import { getLanguage } from './i18n';

// expo-notifications remote push support was removed from Expo Go in SDK 53.
// All calls are guarded so the app still runs cleanly on Web, Jest, and Expo Go.
let Notifications: typeof import('expo-notifications') | null = null;

if (Platform.OS !== 'web') {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    Notifications = require('expo-notifications');
  } catch (e) {
    console.warn('expo-notifications is not available in this environment:', e);
  }
}

if (Notifications && typeof Notifications.setNotificationHandler === 'function') {
  try {
    Notifications.setNotificationHandler({
      handleNotification: async () => ({
        shouldShowAlert: true,
        shouldPlaySound: true,
        shouldSetBadge: false,
        shouldShowBanner: true,
        shouldShowList: true,
      }),
    });
  } catch (e) {
    console.warn('expo-notifications: failed to set notification handler:', e);
  }
}

export const DEADLINE_CHANNEL_ID = 'deadline-reminders';
export const UPDATES_CHANNEL_ID = 'sync-updates';

export type DeadlineNotificationMode = 'off' | 'all' | 'urgent_only';
export type NotificationPermissionState = 'granted' | 'denied' | 'undetermined' | 'unavailable';

export interface NewAssignmentNotificationInput {
  prevAssignments: Assignment[];
  nextAssignments: Assignment[];
  hiddenAssignments?: (number | string)[];
  completedAssignments?: (number | string)[];
  uncompletedAssignments?: (number | string)[];
  coursesCustomNames?: Record<number, string>;
  isInitialSync?: boolean;
}

const NOTIFIED_ASSIGNMENTS_PREF = 'notified_new_assign_uids';
const BASELINE_SEEDED_PREF = 'assignments_notif_baseline_seeded';
const MAX_TRACKED_NOTIFIED_UIDS = 300;
const MAX_DEADLINE_NOTIFS_IOS = 60;
const MAX_DEADLINE_NOTIFS_ANDROID = 100;

function resolveNotificationLanguage(): 'he' | 'en' {
  const pref = getPreference('language');
  if (pref === 'he' || pref === 'en') return pref;
  try {
    return getLanguage() === 'en' ? 'en' : 'he';
  } catch {
    return 'he';
  }
}

function parseJsonPref<T>(key: string, fallback: T): T {
  try {
    const raw = getPreference(key);
    return raw ? ((JSON.parse(raw) ?? fallback) as T) : fallback;
  } catch {
    return fallback;
  }
}

function parseThresholdDays(key: string, fallback: number, min: number, max: number): number {
  const raw = getPreference(key);
  if (raw === null || raw === '') return fallback;
  const n = Number(raw);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.round(n)));
}

function resolveDeadlineMode(): DeadlineNotificationMode {
  const raw = getPreference('deadline_notification_mode');
  return raw === 'off' || raw === 'urgent_only' || raw === 'all' ? raw : 'all';
}

function getImmediateTrigger(channelId: string): any {
  return Platform.OS === 'android' ? { channelId } : null;
}

async function hasOsPermission(): Promise<boolean> {
  if (!Notifications || typeof Notifications.getPermissionsAsync !== 'function') return true;
  try {
    return (await Notifications.getPermissionsAsync())?.status === 'granted';
  } catch {
    return true;
  }
}

function formatDeadlineTitle(
  kind: 'yellow' | 'red' | '24h' | '1h',
  days: number,
  lang: 'he' | 'en'
): string {
  const isHe = lang === 'he';
  if (kind === 'yellow') {
    return isHe ? `מועד הגשה מתקרב (נותרו ${days} ימים)` : `Approaching deadline (${days}d left)`;
  }
  if (kind === 'red') {
    return isHe ? `מטלה דחופה (נותרו ${days} ימים)` : `Urgent deadline (${days}d left)`;
  }
  if (kind === '24h') {
    return isHe ? 'תזכורת: מטלה להגשה מחר' : 'Assignment due tomorrow';
  }
  return isHe ? 'תזכורת דחופה: נותרה שעה להגשה' : 'Due in 1 hour';
}

export async function ensureNotificationChannel(): Promise<void> {
  if (Platform.OS !== 'android' || !Notifications) return;
  if (typeof Notifications.setNotificationChannelAsync !== 'function') return;
  const isHe = resolveNotificationLanguage() === 'he';
  const importance = Notifications.AndroidImportance?.HIGH ?? 4;
  try {
    await Notifications.setNotificationChannelAsync(DEADLINE_CHANNEL_ID, {
      name: isHe ? 'תזכורות הגשה' : 'Deadline Reminders',
      importance,
      vibrationPattern: [0, 250, 250, 250],
      enableVibrate: true,
    });
    await Notifications.setNotificationChannelAsync(UPDATES_CHANNEL_ID, {
      name: isHe ? 'מטלות חדשות' : 'New Assignments',
      importance,
      vibrationPattern: [0, 200, 150, 200],
      enableVibrate: true,
    });
  } catch (e) {
    console.warn('expo-notifications: failed to create notification channel:', e);
  }
}

export async function getNotificationPermissionStatus(): Promise<NotificationPermissionState> {
  if (Platform.OS === 'web' || !Notifications || typeof Notifications.getPermissionsAsync !== 'function') {
    return 'unavailable';
  }
  try {
    const status = (await Notifications.getPermissionsAsync())?.status;
    return status === 'granted' ? 'granted' : status === 'denied' ? 'denied' : 'undetermined';
  } catch {
    return 'unavailable';
  }
}

let scheduleNotificationsChain: Promise<void> = Promise.resolve();

export async function scheduleDeadlineNotifications(assignments: Assignment[]): Promise<void> {
  if (Platform.OS === 'web' || !Notifications) return;
  const run = async () => {
    try {
      await ensureNotificationChannel();
      try {
        if (
          typeof Notifications.getAllScheduledNotificationsAsync === 'function' &&
          typeof Notifications.cancelScheduledNotificationAsync === 'function'
        ) {
          const scheduled = await Notifications.getAllScheduledNotificationsAsync();
          const deadlineIds = (Array.isArray(scheduled) ? scheduled : [])
            .map((item) => item?.identifier)
            .filter((id): id is string => typeof id === 'string' && id.startsWith('deadline_'));
          if (deadlineIds.length > 0) {
            await Promise.allSettled(
              deadlineIds.map((id) => Notifications!.cancelScheduledNotificationAsync(id))
            );
          }
        } else if (typeof Notifications.cancelAllScheduledNotificationsAsync === 'function') {
          await Notifications.cancelAllScheduledNotificationsAsync();
        }
      } catch {
        // Ignore cancellation failures in partial mock/native environments
      }

      const mode = resolveDeadlineMode();
      if (getPreference('notifications_enabled') === 'false' || mode === 'off') {
        return;
      }

      const lang = resolveNotificationLanguage();
      const greenDays = parseThresholdDays('due_date_green_days', 7, 1, 90);
      const yellowDays = parseThresholdDays('due_date_yellow_days', 3, 1, 60);
      const hiddenIds = parseJsonPref<(string | number)[]>('hidden_assignments', []);
      const completedIds = parseJsonPref<(string | number)[]>('completed_assignments', []);
      const uncompletedIds = parseJsonPref<(string | number)[]>('uncompleted_assignments', []);

      const reminders: { kind: 'yellow' | 'red' | '24h' | '1h'; days: number; hours: number }[] = [];
      if (mode === 'all' && greenDays > yellowDays && greenDays > 1) {
        reminders.push({ kind: 'yellow', days: greenDays, hours: greenDays * 24 });
      }
      if (yellowDays > 1) {
        reminders.push({ kind: 'red', days: yellowDays, hours: yellowDays * 24 });
      }
      reminders.push({ kind: '24h', days: 1, hours: 24 });
      reminders.push({ kind: '1h', days: 0, hours: 1 });

      const nowMs = Date.now();
      const triggerType = Notifications.SchedulableTriggerInputTypes?.DATE ?? ('date' as any);
      const candidates: {
        triggerMs: number;
        request: Parameters<typeof Notifications.scheduleNotificationAsync>[0];
      }[] = [];

      for (const assignment of assignments) {
        if (!assignment.deadline) continue;
        if (isActivityHidden(assignment, hiddenIds)) continue;
        if (isActivityCompleted(assignment, completedIds, uncompletedIds)) continue;

        const deadlineMs = new Date(assignment.deadline).getTime();
        if (!Number.isFinite(deadlineMs) || deadlineMs <= nowMs) continue;

        const uid = assignment.uid || getActivityUid(assignment);
        const assignName = decodeHTMLEntities(assignment.name || '');
        const courseName = decodeHTMLEntities(assignment.courseName || '');
        const body = courseName ? `${assignName} - ${courseName}` : assignName;

        for (const spec of reminders) {
          const triggerMs = deadlineMs - spec.hours * 60 * 60 * 1000;
          if (triggerMs <= nowMs + 5000) continue;

          candidates.push({
            triggerMs,
            request: {
              identifier: `deadline_${spec.kind}_${uid}`,
              content: {
                title: formatDeadlineTitle(spec.kind, spec.days, lang),
                body,
                data: { assignmentId: assignment.id, uid, link: assignment.link, kind: `deadline_${spec.kind}` },
              },
              trigger: {
                type: triggerType,
                date: new Date(triggerMs),
                ...(Platform.OS === 'android' ? { channelId: DEADLINE_CHANNEL_ID } : {}),
              } as any,
            },
          });
        }
      }

      candidates.sort((a, b) => a.triggerMs - b.triggerMs);
      const maxScheduled = Platform.OS === 'ios' ? MAX_DEADLINE_NOTIFS_IOS : MAX_DEADLINE_NOTIFS_ANDROID;
      const toSchedule = candidates.slice(0, maxScheduled);

      if (toSchedule.length > 0) {
        await Promise.allSettled(
          toSchedule.map((entry) => Notifications!.scheduleNotificationAsync(entry.request))
        );
      }
    } catch (e) {
      console.error('Failed to schedule notifications:', e);
    }
  };
  const next = scheduleNotificationsChain.then(run, run);
  scheduleNotificationsChain = next;
  return next;
}

export async function notifyNewAssignments(input: NewAssignmentNotificationInput): Promise<number> {
  if (Platform.OS === 'web' || !Notifications) return 0;
  if (getPreference('notifications_enabled') === 'false') return 0;
  if (getPreference('notify_new_assignments') === 'false') return 0;
  if (!Array.isArray(input.prevAssignments)) return 0;

  const hasBaselinePref =
    getPreference(BASELINE_SEEDED_PREF) === 'true' ||
    Boolean(getPreference('last_synced_at'));
  const hasSeededBaseline =
    input.isInitialSync === false ||
    (input.isInitialSync !== true &&
      (hasBaselinePref || input.prevAssignments.length > 0));

  if (!hasSeededBaseline) {
    setPreference(BASELINE_SEEDED_PREF, 'true');
    return 0;
  }
  if (getPreference(BASELINE_SEEDED_PREF) !== 'true') {
    setPreference(BASELINE_SEEDED_PREF, 'true');
  }

  try {
    if (!(await hasOsPermission())) return 0;
    await ensureNotificationChannel();

    const isHe = resolveNotificationLanguage() === 'he';
    const hiddenIds = input.hiddenAssignments ?? parseJsonPref<(string | number)[]>('hidden_assignments', []);
    const completedIds = input.completedAssignments ?? parseJsonPref<(string | number)[]>('completed_assignments', []);
    const uncompletedIds = input.uncompletedAssignments ?? parseJsonPref<(string | number)[]>('uncompleted_assignments', []);
    const customNames = input.coursesCustomNames ?? parseJsonPref<Record<number, string>>('courses_custom_names', {});
    const notifiedSet = new Set(parseJsonPref<string[]>(NOTIFIED_ASSIGNMENTS_PREF, []));
    const prevIds = new Set(input.prevAssignments.map((a) => a.uid || getActivityUid(a)));

    const fresh = input.nextAssignments.filter((assign) => {
      const uid = assign.uid || getActivityUid(assign);
      return (
        !prevIds.has(uid) &&
        !notifiedSet.has(uid) &&
        !isActivityHidden(assign, hiddenIds) &&
        !isActivityCompleted(assign, completedIds, uncompletedIds)
      );
    });

    if (fresh.length === 0) return 0;

    for (const assign of fresh) {
      notifiedSet.add(assign.uid || getActivityUid(assign));
    }
    const trackedArr = Array.from(notifiedSet);
    setPreference(
      NOTIFIED_ASSIGNMENTS_PREF,
      JSON.stringify(trackedArr.slice(-MAX_TRACKED_NOTIFIED_UIDS))
    );

    const trigger = getImmediateTrigger(UPDATES_CHANNEL_ID);
    const directCount = fresh.length > 3 ? 2 : fresh.length;
    const requests = fresh.slice(0, directCount).map((assign) => {
      const uid = assign.uid || getActivityUid(assign);
      const assignName = decodeHTMLEntities(assign.name || '');
      const courseName = decodeHTMLEntities(customNames[assign.courseId]?.trim() || assign.courseName || '').trim();
      let duePart = '';
      if (assign.deadline) {
        const d = new Date(assign.deadline);
        if (!Number.isNaN(d.getTime())) {
          const dateLabel = d.toLocaleDateString(isHe ? 'he-IL' : 'en-US', {
            day: 'numeric',
            month: 'short',
            hour: '2-digit',
            minute: '2-digit',
          });
          duePart = isHe ? `הגשה: ${dateLabel}` : `Due: ${dateLabel}`;
        }
      }
      return {
        title: isHe ? 'מטלה חדשה במודל' : 'New Moodle Assignment',
        body: [assignName, courseName, duePart].filter(Boolean).join(' - '),
        data: { kind: 'new_assignment', assignmentId: assign.id, uid, link: assign.link },
      };
    });

    const remaining = fresh.length - directCount;
    if (remaining > 0) {
      requests.push({
        title: isHe ? `נוספו עוד ${remaining} מטלות חדשות` : `${remaining} more new assignments`,
        body: isHe ? 'פתחו את האפליקציה לצפייה במטלות החדשות' : 'Open Noodle to review your new assignments',
        data: { kind: 'new_assignment_summary', assignmentId: fresh[0].id, uid: 'summary', link: '' },
      });
    }

    const results = await Promise.allSettled(
      requests.map((content) => Notifications!.scheduleNotificationAsync({ content, trigger }))
    );
    return results.filter((r) => r.status === 'fulfilled').length;
  } catch (e) {
    console.warn('Failed to notify new assignments:', e);
    return 0;
  }
}

export async function sendTestNotification(): Promise<boolean> {
  if (Platform.OS === 'web' || !Notifications) return false;
  try {
    if (!(await requestNotificationPermissions())) return false;
    await ensureNotificationChannel();
    const isHe = resolveNotificationLanguage() === 'he';
    await Notifications.scheduleNotificationAsync({
      content: {
        title: isHe ? 'התראות Noodle פעילות' : 'Noodle Notifications Active',
        body: isHe
          ? 'תקבלו התראה על מטלות חדשות ותזכורות למועדי הגשה.'
          : 'You will receive alerts for new assignments and upcoming deadlines.',
        data: { kind: 'test' },
      },
      trigger: getImmediateTrigger(UPDATES_CHANNEL_ID),
    });
    return true;
  } catch (e) {
    console.warn('Failed to send test notification:', e);
    return false;
  }
}

export async function requestNotificationPermissions(): Promise<boolean> {
  if (Platform.OS === 'web' || !Notifications) return false;
  if (typeof Notifications.getPermissionsAsync !== 'function') return true;

  try {
    await ensureNotificationChannel();
    const existingStatus = (await Notifications.getPermissionsAsync())?.status;
    let finalStatus = existingStatus;
    if (existingStatus !== 'granted' && typeof Notifications.requestPermissionsAsync === 'function') {
      finalStatus = (await Notifications.requestPermissionsAsync())?.status;
    }
    return finalStatus === 'granted';
  } catch (e) {
    console.error('Failed to request notification permissions:', e);
    return false;
  }
}
