import React, { useMemo } from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import {
  CoursePanoptoStaffEntry,
  aggregateUnifiedCourseItems,
  expandTrackedCourseIds,
  filterPanoptoRecordingsByStartDate,
  groupEnrolledCourses,
  isActivityCompleted,
  isActivityHidden,
  partitionPanoptoRecordingsByTrackedHosts,
} from '@tautracker/moodle-client';
import { useAppState } from '@/hooks/use-app-state';
import { usePreferences } from '@/hooks/use-preferences';
import { formatShortDate } from '@/services/dateUtils';
import {
  AssignmentsIcon,
  CalendarIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  CloseIcon,
  CourseIcon,
  GradesIcon,
  SearchIcon,
  SettingsIcon,
  VideoIcon,
} from '@/components/icons/NoodleIcons';
import { NoodleGradientButton } from '@/components/ui/NoodleAnimations';

interface TourStepItem {
  id: string;
  tagHe: string;
  tagEn: string;
  titleHe: string;
  titleEn: string;
  descHe: string;
  descEn: string;
  chipsHe: string[];
  chipsEn: string[];
  renderIcon: (color: string) => React.ReactNode;
}

export function TourOverlay() {
  const {
    tourActive,
    tourStep,
    setTourStep,
    stopTour,
    syncResult,
    enrolledCourses,
    trackedCourseIds,
    hiddenAssignments,
    completedAssignments,
    uncompletedAssignments,
    watchedRecordings,
    hiddenRecordings,
    coursesPanoptoStaff,
    trackedPanoptoHosts,
    settings,
    getCourseDisplayName,
  } = useAppState();
  const { theme, language, isRtl, t } = usePreferences();

  const steps = useMemo<TourStepItem[]>(() => {
    const nowMs = Date.now();
    const grouped = groupEnrolledCourses(enrolledCourses || []);
    const expanded = expandTrackedCourseIds(trackedCourseIds || [], grouped);
    const expandedSet = new Set(expanded);
    const hasTrackedFilter = (trackedCourseIds || []).length > 0;

    // Deduplicate multi-portal courses via aggregateUnifiedCourseItems so counts match Dashboard
    const unifiedCourses = [
      ...grouped.academicCourses,
      ...(grouped.administrativeUmbrella ? [grouped.administrativeUmbrella] : []),
    ];
    const trackedUnified = hasTrackedFilter
      ? unifiedCourses.filter(
          (u) => expandedSet.has(u.id) || u.subCourses.some((s) => expandedSet.has(s.courseId))
        )
      : unifiedCourses;

    const coveredCourseIds = new Set<number>();
    const effectiveStaff: Record<number, CoursePanoptoStaffEntry[]> = { ...(coursesPanoptoStaff || {}) };
    for (const [cidKey, hosts] of Object.entries(trackedPanoptoHosts || {})) {
      const cid = Number(cidKey);
      if (Number.isFinite(cid) && (!effectiveStaff[cid] || effectiveStaff[cid].length === 0)) {
        effectiveStaff[cid] = (hosts || []).map((h) => ({ panoptoName: h, role: 'Lecture' }));
      }
    }

    const dedupAssignments: NonNullable<typeof syncResult.assignments> = [];
    const seenAssignIds = new Set<string>();
    const watchedSet = new Set(watchedRecordings || []);
    const panoptoEnabled = settings?.panoptoEnabled !== false;
    let unwatchedCount = 0;

    const resolveUnifiedStaff = (primaryId: number, subIds: number[]): CoursePanoptoStaffEntry[] => {
      if (effectiveStaff[primaryId]?.length) return effectiveStaff[primaryId];
      for (const sid of subIds) {
        if (effectiveStaff[sid]?.length) return effectiveStaff[sid];
      }
      return [];
    };

    for (const u of trackedUnified) {
      coveredCourseIds.add(u.id);
      const subIds = u.subCourses.map((s) => s.courseId);
      for (const sid of subIds) coveredCourseIds.add(sid);

      const agg = aggregateUnifiedCourseItems(u, syncResult);
      for (const a of agg.assignments) {
        const key = a.uid || `${a.activityType || 'assign'}:${a.id}`;
        if (!seenAssignIds.has(key)) {
          seenAssignIds.add(key);
          dedupAssignments.push(a);
        }
      }

      if (panoptoEnabled) {
        const dateFiltered = filterPanoptoRecordingsByStartDate(
          agg.recordings,
          settings?.panoptoSyncFromDate ?? null
        );
        const partitioned = partitionPanoptoRecordingsByTrackedHosts(
          dateFiltered,
          resolveUnifiedStaff(u.id, subIds),
          hiddenRecordings || []
        );
        unwatchedCount += partitioned.visible.filter((r) => !watchedSet.has(r.id)).length;
      }
    }

    // Fallback for any tracked items whose course is not in enrolledCourses yet
    for (const a of syncResult?.assignments || []) {
      if (coveredCourseIds.has(a.courseId)) continue;
      if (hasTrackedFilter && !expandedSet.has(a.courseId)) continue;
      const key = a.uid || `${a.activityType || 'assign'}:${a.id}`;
      if (!seenAssignIds.has(key)) {
        seenAssignIds.add(key);
        dedupAssignments.push(a);
      }
    }

    if (panoptoEnabled) {
      const extraRecsByCourse = new Map<number, NonNullable<typeof syncResult.recordings>>();
      const dateFilteredAll = filterPanoptoRecordingsByStartDate(
        syncResult?.recordings || [],
        settings?.panoptoSyncFromDate ?? null
      );
      for (const r of dateFilteredAll) {
        if (coveredCourseIds.has(r.courseId)) continue;
        if (hasTrackedFilter && !expandedSet.has(r.courseId)) continue;
        const list = extraRecsByCourse.get(r.courseId) || [];
        list.push(r);
        extraRecsByCourse.set(r.courseId, list);
      }
      for (const [cid, list] of extraRecsByCourse.entries()) {
        const partitioned = partitionPanoptoRecordingsByTrackedHosts(
          list,
          effectiveStaff[cid] || [],
          hiddenRecordings || []
        );
        unwatchedCount += partitioned.visible.filter((r) => !watchedSet.has(r.id)).length;
      }
    }

    const pendingUpcoming = dedupAssignments
      .filter((a) => {
        if (!a?.deadline) return false;
        if (isActivityHidden(a, hiddenAssignments || [])) return false;
        if (isActivityCompleted(a, completedAssignments || [], uncompletedAssignments || [])) {
          return false;
        }
        const tMs = new Date(a.deadline).getTime();
        return Number.isFinite(tMs) && tMs > nowMs;
      })
      .sort((a, b) => new Date(a.deadline!).getTime() - new Date(b.deadline!).getTime());

    const nextDeadline = pendingUpcoming[0];
    const nextDeadlineTextHe = nextDeadline
      ? `המשימה הקרובה שלך: "${nextDeadline.name}" (${getCourseDisplayName?.(nextDeadline.courseId, nextDeadline.courseName) || nextDeadline.courseName}, עד ${formatShortDate(nextDeadline.deadline, 'he')}).`
      : 'לוח הבקרה מציג את המטלות והבחנים הפתוחים שלך לפי דחיפות, כולל שעון חסד להגשות באיחור.';
    const nextDeadlineTextEn = nextDeadline
      ? `Your next deadline: "${nextDeadline.name}" (${getCourseDisplayName?.(nextDeadline.courseId, nextDeadline.courseName) || nextDeadline.courseName}, due ${formatShortDate(nextDeadline.deadline, 'en')}).`
      : 'Your Dashboard prioritizes pending assignments and quizzes by urgency, including late-submission grace clocks.';

    const recordingsDescHe = unwatchedCount > 0
      ? `יש לך כרגע ${unwatchedCount} הקלטות שטרם צפית בהן ממתינות להשלמה, מסוננות לפי המרצים והמתרגלים שבמעקב שלך.`
      : 'קישורי Zoom חיים והקלטות Panopto להשלמה מרוכזים במקום אחד, עם מעקב צפייה וסינון לפי מרצה ומתרגל.';
    const recordingsDescEn = unwatchedCount > 0
      ? `You currently have ${unwatchedCount} unwatched recordings waiting, filtered to your followed lecturers and TAs.`
      : 'Live Zoom sessions and Panopto catch-up recordings live here, with watched tracking and lecturer/TA filtering.';

    return [
      {
        id: 'upcoming',
        tagHe: 'שלב 1 מתוך 7',
        tagEn: 'Step 1 of 7',
        titleHe: 'תור משימות קרובות וזמני חסד',
        titleEn: 'Upcoming To-Do Queue & Grace Periods',
        descHe: `${nextDeadlineTextHe} הקש על משימה לצפייה בקבצים מצורפים ובסטטוס ההגשה.`,
        descEn: `${nextDeadlineTextEn} Tap any task to view attachments and real Moodle submission status.`,
        chipsHe: ['סדר עדיפויות חכם', 'חלונות חסד', 'קבצי נושא'],
        chipsEn: ['Smart Priority Queue', 'Grace Period Clocks', 'Subject Files'],
        renderIcon: (color) => <AssignmentsIcon size={22} color={color} />,
      },
      {
        id: 'zoom-panopto',
        tagHe: 'שלב 2 מתוך 7',
        tagEn: 'Step 2 of 7',
        titleHe: 'מפגשי זום חיים והקלטות להשלמה',
        titleEn: 'Live Zoom & Catch-Up Recordings',
        descHe: recordingsDescHe,
        descEn: recordingsDescEn,
        chipsHe: ['מפגשי Zoom חיים', 'השלמות Panopto', 'סינון לפי מנחה'],
        chipsEn: ['Live Zoom Strip', 'Panopto Catch-Up', 'Host Filtering'],
        renderIcon: (color) => <VideoIcon size={22} color={color} />,
      },
      {
        id: 'global-search',
        tagHe: 'שלב 3 מתוך 7',
        tagEn: 'Step 3 of 7',
        titleHe: 'חיפוש מהיר בכל הקורסים',
        titleEn: 'Global Instant Search',
        descHe:
          'הקש על כפתור החיפוש בראש המסך (או בתפריט הטאבלט) כדי למצוא תוך שנייה מטלות, קבצים, תיקיות והקלטות מכל הקורסים שלך — עם זיהוי שם הקורס בכל תוצאה.',
        descEn:
          'Tap Search in the header (or tablet sidebar) to instantly find assignments, files, folders, and recordings across every course — with course badges on every result.',
        chipsHe: ['חיפוש בכל המערכת', 'שם קורס בכל תוצאה', 'קפיצה ישירה'],
        chipsEn: ['Cross-Course Search', 'Course Badge per Result', 'Instant Jump'],
        renderIcon: (color) => <SearchIcon size={22} color={color} />,
      },
      {
        id: 'courses',
        tagHe: 'שלב 4 מתוך 7',
        tagEn: 'Step 4 of 7',
        titleHe: 'קורסים במעקב וקיבוץ חכם',
        titleEn: 'Tracked Courses & Course Grouping',
        descHe:
          'קורסים מרובי-קבוצות (הרצאה + תרגול) מתאחדים אוטומטית לכרטיס קורס אחד נקי. הקש על קורס כדי לגלוש לתכנים, תיקיות ZIP וקישורים.',
        descEn:
          'Multi-group courses (lecture + recitation portals) merge cleanly into unified course cards. Tap any course to browse sections, folders, and links.',
        chipsHe: ['איחוד קבוצות', 'הורדת תיקיות ZIP', 'צבעים וכינויים'],
        chipsEn: ['Unified Grouping', 'Folder ZIP Downloads', 'Colors & Nicknames'],
        renderIcon: (color) => <CourseIcon size={22} color={color} />,
      },
      {
        id: 'assignments-calendar',
        tagHe: 'שלב 5 מתוך 7',
        tagEn: 'Step 5 of 7',
        titleHe: 'מרכז מטלות ולוח שנה אקדמי',
        titleEn: 'Assignments Hub & Calendar',
        descHe:
          'בלשונית המטלות תוכל לסנן לפי לביצוע, עברו, הושלמו ומוסתרים, לרענן מטלות בלבד, ולעבור לתצוגת לוח שנה שבועי או חודשי.',
        descEn:
          'In Assignments, filter across To Do, Past, Completed, and Hidden, run a fast scoped sync, and toggle Week or Month calendar views.',
        chipsHe: ['4 מסנני סטטוס', 'לוח שנה שבועי וחודשי', 'סנכרון ממוקד'],
        chipsEn: ['4 Status Filters', 'Week & Month Calendar', 'Scoped Sync'],
        renderIcon: (color) => <CalendarIcon size={22} color={color} />,
      },
      {
        id: 'grades',
        tagHe: 'שלב 6 מתוך 7',
        tagEn: 'Step 6 of 7',
        titleHe: 'ציונים וחישוב ממוצע שקוף',
        titleEn: 'Grades & Pedagogical Policy',
        descHe:
          'לשונית הציונים מסנכרנת ציונים רשמיים, תגיות בונוס ומשובי בודקים ישירות ממודל. הממוצע מתבסס אך ורק על רכיבים שנבדקו ופורסם עבורם ציון.',
        descEn:
          'The Grades tab syncs official Moodle scores, bonus tags, and grader feedback. Your GPA includes only graded components and excludes admin tutorials.',
        chipsHe: ['פירוט רכיבים', 'משובי בודקים', 'ללא קורסי מנהלה'],
        chipsEn: ['Component Breakdown', 'Grader Feedback', 'Clean GPA'],
        renderIcon: (color) => <GradesIcon size={22} color={color} />,
      },
      {
        id: 'sync-themes',
        tagHe: 'שלב 7 מתוך 7',
        tagEn: 'Step 7 of 7',
        titleHe: 'סנכרון בין מכשירים, ערכות נושא ו-Google Tasks',
        titleEn: 'Cross-Device Sync, Themes & Google Tasks',
        descHe:
          'ההגדרות, הצבעים, הכינויים והמטלות המסומנות מסתנכרנים בין הדפדפן לנייד דרך חשבון המודל שלך. החלף ערכות נושא וחבר את Google Tasks.',
        descEn:
          'Settings, colors, nicknames, and task states sync between extension and mobile via Moodle storage. Switch themes and connect Google Tasks.',
        chipsHe: ['סנכרון בין מכשירים', '6 מצבי ערכות נושא', 'Google Tasks'],
        chipsEn: ['Cross-Device Sync', '6 Theme Modes', 'Google Tasks'],
        renderIcon: (color) => <SettingsIcon size={22} color={color} />,
      },
    ];
  }, [
    tourActive,
    syncResult,
    enrolledCourses,
    trackedCourseIds,
    hiddenAssignments,
    completedAssignments,
    uncompletedAssignments,
    watchedRecordings,
    hiddenRecordings,
    coursesPanoptoStaff,
    trackedPanoptoHosts,
    settings?.panoptoEnabled,
    settings?.panoptoSyncFromDate,
    getCourseDisplayName,
    t,
  ]);

  if (!tourActive) {
    return null;
  }

  const safeIndex = Math.max(0, Math.min(steps.length - 1, tourStep));
  const current = steps[safeIndex];
  const isFirst = safeIndex === 0;
  const isLast = safeIndex === steps.length - 1;
  const rowDir = isRtl ? 'row-reverse' : 'row';
  const textAlign = isRtl ? 'right' : 'left';

  const handlePrev = () => {
    if (!isFirst) {
      setTourStep(safeIndex - 1);
    }
  };

  const handleNext = () => {
    if (isLast) {
      stopTour();
    } else {
      setTourStep(safeIndex + 1);
    }
  };

  const chips = language === 'he' ? current.chipsHe : current.chipsEn;
  const title = language === 'he' ? current.titleHe : current.titleEn;
  const tag = language === 'he' ? current.tagHe : current.tagEn;
  const desc = language === 'he' ? current.descHe : current.descEn;

  return (
    <Modal
      visible={tourActive}
      transparent
      animationType="fade"
      onRequestClose={stopTour}
    >
      <View style={styles.backdrop}>
        <Pressable style={StyleSheet.absoluteFill} onPress={stopTour} />

        <View
          style={[
            styles.card,
            {
              backgroundColor: theme.backgroundElement,
              borderColor: theme.primary,
            },
          ]}
        >
          {/* Segmented Stepper */}
          <View style={[styles.stepperRow, { flexDirection: rowDir }]}>
            {steps.map((item, idx) => {
              const active = idx === safeIndex;
              const completed = idx < safeIndex;
              return (
                <TouchableOpacity
                  key={item.id}
                  onPress={() => setTourStep(idx)}
                  style={[
                    styles.stepBar,
                    {
                      backgroundColor: active
                        ? theme.primary
                        : completed
                          ? theme.secondary
                          : theme.backgroundSelected,
                    },
                  ]}
                  accessibilityLabel={`${idx + 1}`}
                />
              );
            })}
          </View>

          {/* Header */}
          <View style={[styles.headerRow, { flexDirection: rowDir }]}>
            <View style={[styles.headerMeta, { flexDirection: rowDir }]}>
              <View
                style={[
                  styles.iconBadge,
                  { backgroundColor: `${theme.primary}1A`, borderColor: `${theme.primary}40` },
                ]}
              >
                {current.renderIcon(theme.primary)}
              </View>
              <View style={styles.tagWrap}>
                <Text style={[styles.tagText, { color: theme.primary, textAlign }]}>
                  {tag}
                </Text>
              </View>
            </View>

            <TouchableOpacity
              onPress={stopTour}
              style={[styles.closeBtn, { backgroundColor: theme.backgroundSelected }]}
              accessibilityLabel={language === 'he' ? 'דלג' : 'Skip'}
            >
              <CloseIcon size={16} color={theme.text} />
            </TouchableOpacity>
          </View>

          <ScrollView
            style={styles.bodyScroll}
            contentContainerStyle={styles.bodyContent}
            showsVerticalScrollIndicator={false}
          >
            <Text style={[styles.title, { color: theme.text, textAlign }]}>{title}</Text>
            <Text style={[styles.desc, { color: theme.textSecondary, textAlign }]}>{desc}</Text>

            <View style={[styles.chipsRow, { flexDirection: rowDir }]}>
              {chips.map((chip) => (
                <View
                  key={chip}
                  style={[
                    styles.chip,
                    {
                      backgroundColor: `${theme.primary}14`,
                      borderColor: `${theme.primary}38`,
                    },
                  ]}
                >
                  <Text style={[styles.chipText, { color: theme.text }]}>{chip}</Text>
                </View>
              ))}
            </View>
          </ScrollView>

          {/* Footer Navigation */}
          <View
            style={[
              styles.footer,
              {
                borderTopColor: theme.border,
                flexDirection: rowDir,
              },
            ]}
          >
            <TouchableOpacity onPress={stopTour} style={styles.skipBtn}>
              <Text style={[styles.skipText, { color: theme.textSecondary }]}>
                {language === 'he' ? 'דלג' : 'Skip'}
              </Text>
            </TouchableOpacity>

            <View style={[styles.navBtns, { flexDirection: rowDir }]}>
              {!isFirst && (
                <TouchableOpacity
                  onPress={handlePrev}
                  style={[
                    styles.prevBtn,
                    {
                      backgroundColor: theme.backgroundSelected,
                      flexDirection: rowDir,
                    },
                  ]}
                >
                  {isRtl ? (
                    <ChevronRightIcon size={15} color={theme.text} />
                  ) : (
                    <ChevronLeftIcon size={15} color={theme.text} />
                  )}
                  <Text style={[styles.prevBtnText, { color: theme.text }]}>
                    {language === 'he' ? 'הקודם' : 'Previous'}
                  </Text>
                </TouchableOpacity>
              )}

              <NoodleGradientButton
                label={
                  isLast
                    ? language === 'he'
                      ? 'סיום'
                      : 'Finish'
                    : language === 'he'
                      ? 'הבא'
                      : 'Next'
                }
                onPress={handleNext}
                isRtl={isRtl}
                size="sm"
                icon={
                  !isLast ? (
                    isRtl ? (
                      <ChevronLeftIcon size={15} color="#ffffff" />
                    ) : (
                      <ChevronRightIcon size={15} color="#ffffff" />
                    )
                  ) : undefined
                }
              />
            </View>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.55)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 20,
  },
  card: {
    width: '100%',
    maxWidth: 520,
    maxHeight: '85%',
    borderRadius: 20,
    borderWidth: 1.5,
    padding: 20,
    gap: 14,
  },
  stepperRow: {
    gap: 6,
  },
  stepBar: {
    flex: 1,
    height: 5,
    borderRadius: 3,
  },
  headerRow: {
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  headerMeta: {
    flex: 1,
    alignItems: 'center',
    gap: 10,
  },
  iconBadge: {
    width: 42,
    height: 42,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tagWrap: {
    flex: 1,
  },
  tagText: {
    fontSize: 12,
    fontWeight: '700',
    textTransform: 'uppercase',
  },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bodyScroll: {
    flexGrow: 0,
  },
  bodyContent: {
    gap: 12,
  },
  title: {
    fontSize: 20,
    fontWeight: '800',
    lineHeight: 26,
  },
  desc: {
    fontSize: 14,
    lineHeight: 21,
  },
  chipsRow: {
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 4,
  },
  chip: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
  },
  chipText: {
    fontSize: 12,
    fontWeight: '600',
  },
  footer: {
    paddingTop: 12,
    borderTopWidth: 1,
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  skipBtn: {
    paddingVertical: 8,
    paddingHorizontal: 6,
  },
  skipText: {
    fontSize: 13,
    fontWeight: '600',
  },
  navBtns: {
    alignItems: 'center',
    gap: 8,
  },
  prevBtn: {
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 10,
    alignItems: 'center',
    gap: 4,
  },
  prevBtnText: {
    fontSize: 13,
    fontWeight: '700',
  },
  nextBtn: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 10,
    alignItems: 'center',
    gap: 4,
  },
  nextBtnText: {
    color: '#ffffff',
    fontSize: 13,
    fontWeight: '700',
  },
});
