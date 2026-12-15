import React, { useEffect, useMemo, useState } from 'react';
import {
  Pressable,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import {
  CoursePanoptoStaffEntry,
  PanoptoRecording,
  PanoptoRecordingType,
  getMultiHostCoursePrompts,
} from '@tautracker/moodle-client';
import { CheckIcon, CloseIcon, UserIcon } from '@/components/icons/NoodleIcons';
import { getPreference, setPreference } from '@/services/database';
import { usePreferences } from '@/hooks/use-preferences';

const DISMISSED_PROMPTS_PREF = 'dismissed_lecturer_prompts';
const dismissedListeners = new Set<(ids: Set<number>) => void>();

function loadDismissedCourseIds(): Set<number> {
  try {
    const raw = getPreference(DISMISSED_PROMPTS_PREF);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return new Set(parsed.filter((v): v is number => typeof v === 'number'));
    }
  } catch {
    // Ignore parse errors
  }
  return new Set();
}

function saveDismissedCourseIds(ids: Set<number>): void {
  try {
    setPreference(DISMISSED_PROMPTS_PREF, JSON.stringify(Array.from(ids)));
  } catch {
    // Ignore write errors
  }
  for (const listener of dismissedListeners) {
    listener(new Set(ids));
  }
}

interface MultiHostPickerStripProps {
  recordings: PanoptoRecording[];
  coursesPanoptoStaff: Record<number, CoursePanoptoStaffEntry[]> | undefined;
  trackedPanoptoHosts?: Record<number, string[]> | undefined;
  getCourseDisplayName: (courseId: number, fallback?: string) => string;
  getCourseColor: (courseId: number) => string;
  onToggleHost: (courseId: number, hostName: string, role: PanoptoRecordingType) => Promise<void> | void;
  maxCourses?: number;
}

export function MultiHostPickerStrip({
  recordings,
  coursesPanoptoStaff,
  trackedPanoptoHosts,
  getCourseDisplayName,
  getCourseColor,
  onToggleHost,
  maxCourses,
}: MultiHostPickerStripProps) {
  const { theme, language, isRtl, t } = usePreferences();
  const [dismissedIds, setDismissedIds] = useState<Set<number>>(() => loadDismissedCourseIds());
  const [editingIds, setEditingIds] = useState<Set<number>>(() => new Set());

  useEffect(() => {
    const listener = (next: Set<number>) => setDismissedIds(next);
    dismissedListeners.add(listener);
    return () => {
      dismissedListeners.delete(listener);
    };
  }, []);

  const mergedStaffMap = useMemo(() => {
    const merged: Record<number, CoursePanoptoStaffEntry[]> = { ...(coursesPanoptoStaff || {}) };
    for (const [cidKey, hosts] of Object.entries(trackedPanoptoHosts || {})) {
      const cid = Number(cidKey);
      if (Number.isFinite(cid) && (!merged[cid] || merged[cid].length === 0) && Array.isArray(hosts) && hosts.length > 0) {
        merged[cid] = hosts.map((hostName) => ({ panoptoName: hostName, role: 'Lecture' as const }));
      }
    }
    return merged;
  }, [coursesPanoptoStaff, trackedPanoptoHosts]);

  const prompts = useMemo(
    () =>
      getMultiHostCoursePrompts(
        recordings,
        mergedStaffMap,
        dismissedIds,
        editingIds,
        maxCourses
      ),
    [recordings, mergedStaffMap, dismissedIds, editingIds, maxCourses]
  );

  if (prompts.length === 0) return null;

  const rowDir = isRtl ? 'row-reverse' : 'row';
  const textAlign = isRtl ? 'right' : 'left';

  const handleDismissCourse = (courseId: number) => {
    const next = loadDismissedCourseIds();
    next.add(courseId);
    saveDismissedCourseIds(next);
    setDismissedIds(next);
    setEditingIds((prev) => {
      if (!prev.has(courseId)) return prev;
      const nextEditing = new Set(prev);
      nextEditing.delete(courseId);
      return nextEditing;
    });
  };

  const handleToggleHostClick = (
    courseId: number,
    hostName: string,
    role: PanoptoRecordingType
  ) => {
    setEditingIds((prev) => {
      if (prev.has(courseId)) return prev;
      const next = new Set(prev);
      next.add(courseId);
      return next;
    });
    void onToggleHost(courseId, hostName, role);
  };

  const handleDoneEditing = (courseId: number) => {
    setEditingIds((prev) => {
      if (!prev.has(courseId)) return prev;
      const next = new Set(prev);
      next.delete(courseId);
      return next;
    });
  };

  return (
    <View testID="multi-host-picker-strip" style={styles.container}>
      {prompts.map((prompt) => {
        const color = getCourseColor(prompt.courseId);
        const courseName = getCourseDisplayName(prompt.courseId, prompt.rawCourseName);
        const isEditing = editingIds.has(prompt.courseId);

        return (
          <View
            key={`host-prompt-${prompt.courseId}`}
            style={[
              styles.card,
              {
                backgroundColor: theme.background,
                borderColor: `${color}55`,
              },
            ]}
          >
            <View style={[styles.headerRow, { flexDirection: rowDir }]}>
              <View style={[styles.titleWrap, { flexDirection: rowDir }]}>
                <UserIcon size={14} color={color} />
                <Text style={[styles.courseTitle, { color, textAlign }]} numberOfLines={1}>
                  {courseName}
                </Text>
                <Text style={[styles.subtitle, { color: theme.textSecondary, textAlign }]} numberOfLines={1}>
                  · {t('lecturer_picker_title')}
                </Text>
              </View>

              <View style={[styles.headerActions, { flexDirection: rowDir }]}>
                {isEditing || prompt.selectedCount > 0 ? (
                  <TouchableOpacity
                    onPress={() => handleDoneEditing(prompt.courseId)}
                    style={[
                      styles.doneBtn,
                      { backgroundColor: theme.secondary },
                    ]}
                  >
                    <Text style={[styles.doneBtnText, { color: theme.onSecondary }]}>
                      {t('lecturer_picker_done')}
                    </Text>
                  </TouchableOpacity>
                ) : null}
                <Pressable
                  onPress={() => handleDismissCourse(prompt.courseId)}
                  hitSlop={8}
                  accessibilityLabel={t('lecturer_picker_dismiss')}
                >
                  <CloseIcon size={14} color={theme.textSecondary} />
                </Pressable>
              </View>
            </View>

            <View style={[styles.chipsWrap, { flexDirection: rowDir }]}>
              {prompt.hosts.map((h) => {
                const roleLabel =
                  h.recordingType === 'Recitation'
                    ? language === 'he'
                      ? 'תרגול'
                      : 'Recitation'
                    : language === 'he'
                      ? 'הרצאה'
                      : 'Lecture';
                return (
                  <Pressable
                    key={h.hostName}
                    onPress={() =>
                      handleToggleHostClick(prompt.courseId, h.hostName, h.recordingType)
                    }
                    style={[
                      styles.hostChip,
                      {
                        backgroundColor: h.isSelected
                          ? `${theme.primary}20`
                          : theme.backgroundElement,
                        borderColor: h.isSelected ? theme.primary : theme.border,
                        flexDirection: rowDir,
                      },
                    ]}
                  >
                    {h.isSelected ? <CheckIcon size={12} color={theme.primary} /> : null}
                    <Text
                      style={[
                        styles.hostChipText,
                        { color: h.isSelected ? theme.primary : theme.text },
                      ]}
                    >
                      {`${h.hostName} (${roleLabel} · ${h.count})`}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: 8,
    marginBottom: 8,
  },
  card: {
    borderWidth: 1,
    borderRadius: 12,
    padding: 10,
    gap: 8,
  },
  headerRow: {
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  titleWrap: {
    flex: 1,
    minWidth: 0,
    alignItems: 'center',
    gap: 6,
  },
  courseTitle: {
    fontSize: 12,
    fontWeight: '800',
    flexShrink: 1,
  },
  subtitle: {
    fontSize: 11,
    flexShrink: 2,
  },
  headerActions: {
    alignItems: 'center',
    gap: 8,
    flexShrink: 0,
  },
  doneBtn: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },
  doneBtnText: {
    color: '#ffffff',
    fontSize: 11,
    fontWeight: '700',
  },
  chipsWrap: {
    flexWrap: 'wrap',
    gap: 6,
  },
  hostChip: {
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 5,
    alignItems: 'center',
    gap: 5,
  },
  hostChipText: {
    fontSize: 12,
    fontWeight: '600',
  },
});
