import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Href, useRouter } from 'expo-router';
import {
  Assignment,
  CourseFile,
  PanoptoRecording,
  SearchResultItem,
  expandTrackedCourseIds,
  filterPanoptoRecordingsByStartDate,
  searchNoodleItems,
} from '@tautracker/moodle-client';
import { AssignmentDetailSheet } from '@/components/AssignmentDetailSheet';
import {
  AssignmentsIcon,
  CloseIcon,
  CourseIcon,
  FileIcon,
  FolderIcon,
  QuizIcon,
  SearchIcon,
  VideoIcon,
} from '@/components/icons/NoodleIcons';
import { useAppState } from '@/hooks/use-app-state';
import { usePreferences } from '@/hooks/use-preferences';
import { formatShortDate } from '@/services/dateUtils';
import { downloadMoodleFile, openMoodleFile } from '@/services/fileDownloadService';
import { openMoodleUrl } from '@/services/moodleLink';

interface GlobalSearchModalProps {
  visible: boolean;
  onClose: () => void;
  initialQuery?: string;
}

export function GlobalSearchModal({
  visible,
  onClose,
  initialQuery = '',
}: GlobalSearchModalProps) {
  const router = useRouter();
  const { theme, language, isRtl, t } = usePreferences();
  const {
    syncResult,
    enrolledCourses,
    groupedCourses,
    trackedCourseIds,
    coursesColorMap,
    hiddenAssignments,
    hiddenRecordings,
    settings,
    getCourseDisplayName,
  } = useAppState();

  const [query, setQuery] = useState(initialQuery);
  const [prevVisible, setPrevVisible] = useState(false);
  const [selectedAssignment, setSelectedAssignment] = useState<Assignment | null>(null);
  const inputRef = useRef<TextInput | null>(null);
  const pendingAssignmentRef = useRef<Assignment | null>(null);
  const openSheetTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  if (visible !== prevVisible) {
    setPrevVisible(visible);
    if (visible) {
      setQuery(initialQuery);
    }
  }

  const flushPendingAssignment = useCallback(() => {
    if (openSheetTimerRef.current !== null) {
      clearTimeout(openSheetTimerRef.current);
      openSheetTimerRef.current = null;
    }
    const next = pendingAssignmentRef.current;
    if (next) {
      pendingAssignmentRef.current = null;
      setSelectedAssignment(next);
    }
  }, []);

  useEffect(() => {
    return () => {
      if (openSheetTimerRef.current !== null) {
        clearTimeout(openSheetTimerRef.current);
        openSheetTimerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (!visible) return;
    pendingAssignmentRef.current = null;
    if (openSheetTimerRef.current !== null) {
      clearTimeout(openSheetTimerRef.current);
      openSheetTimerRef.current = null;
    }
    const focusTimer = setTimeout(() => {
      inputRef.current?.focus();
    }, 60);
    return () => clearTimeout(focusTimer);
  }, [visible]);

  const rowDir = isRtl ? 'row-reverse' : 'row';
  const textAlign = isRtl ? 'right' : 'left';

  const getCourseColor = (courseId: number): string => {
    return coursesColorMap[courseId] || theme.primary;
  };

  const effectiveTrackedIds = useMemo(
    () =>
      groupedCourses
        ? expandTrackedCourseIds(trackedCourseIds || [], groupedCourses)
        : trackedCourseIds || [],
    [trackedCourseIds, groupedCourses]
  );

  const filteredSyncResult = useMemo(() => {
    if (!syncResult) return syncResult;
    const filteredRecordings = settings?.panoptoEnabled
      ? filterPanoptoRecordingsByStartDate(
          syncResult.recordings || [],
          settings?.panoptoSyncFromDate ?? null
        )
      : [];
    return {
      ...syncResult,
      recordings: filteredRecordings,
    };
  }, [syncResult, settings?.panoptoEnabled, settings?.panoptoSyncFromDate]);

  const results = useMemo(() => {
    if (!query.trim()) return [];
    return searchNoodleItems(
      query,
      {
        syncResult: filteredSyncResult,
        courses: enrolledCourses,
        trackedCourseIds: effectiveTrackedIds,
        getCourseDisplayName,
        getCourseColor,
        hiddenAssignments,
        hiddenRecordings,
      },
      25
    );
  }, [
    query,
    filteredSyncResult,
    enrolledCourses,
    effectiveTrackedIds,
    getCourseDisplayName,
    coursesColorMap,
    theme.primary,
    hiddenAssignments,
    hiddenRecordings,
  ]);

  const renderTypeIcon = (type: SearchResultItem['type'], color: string) => {
    switch (type) {
      case 'assignment':
        return <AssignmentsIcon size={16} color={color} />;
      case 'quiz':
        return <QuizIcon size={16} color={color} />;
      case 'file':
        return <FileIcon size={16} color={color} />;
      case 'folder':
        return <FolderIcon size={16} color={color} />;
      case 'recording':
        return <VideoIcon size={16} color={color} />;
      case 'course':
      default:
        return <CourseIcon size={16} color={color} />;
    }
  };

  const handleClose = () => {
    setQuery('');
    onClose();
  };

  const handleSelectItem = (item: SearchResultItem) => {
    if (item.type === 'course') {
      handleClose();
      router.push(`/course/${item.courseId}` as Href);
      return;
    }
    if (item.type === 'assignment' || item.type === 'quiz') {
      const assign = item.itemRef as Assignment | undefined;
      if (assign) {
        // Close search modal first so AssignmentDetailSheet opens cleanly as a single top-level Modal
        handleClose();
        if (Platform.OS === 'ios') {
          pendingAssignmentRef.current = assign;
          if (openSheetTimerRef.current !== null) {
            clearTimeout(openSheetTimerRef.current);
          }
          openSheetTimerRef.current = setTimeout(flushPendingAssignment, 250);
        } else {
          setSelectedAssignment(assign);
        }
        return;
      }
      handleClose();
      router.push(`/assignments?courseId=${item.courseId}` as Href);
      return;
    }
    if (item.type === 'recording') {
      const rec = item.itemRef as PanoptoRecording | undefined;
      handleClose();
      if (rec?.recordingUrl || item.url) {
        void openMoodleUrl((rec?.recordingUrl || item.url)!);
      } else {
        router.push('/(tabs)/recordings' as Href);
      }
      return;
    }
    if (item.type === 'file') {
      const f = item.itemRef as CourseFile | undefined;
      const targetUrl = f?.downloadUrl || f?.fileUrl || item.url;
      handleClose();
      if (targetUrl) {
        void openMoodleFile({
          file_name: f?.fileName || item.title,
          file_url: targetUrl,
          mime_type: f?.mimeType,
          file_size: f?.fileSize,
        }).then((res) => {
          if (!res.success && f) {
            void downloadMoodleFile({
              file_name: f.fileName,
              file_url: targetUrl,
              mime_type: f.mimeType,
              file_size: f.fileSize,
            });
          }
        });
      }
      return;
    }
    handleClose();
    router.push(`/course/${item.courseId}` as Href);
  };

  const liveSelectedAssignment = useMemo(() => {
    if (!selectedAssignment) return null;
    const list = syncResult?.assignments || [];
    return (
      list.find((a) => {
        if (selectedAssignment.uid && a.uid) {
          return a.uid === selectedAssignment.uid;
        }
        return (
          a.id === selectedAssignment.id &&
          a.courseId === selectedAssignment.courseId &&
          (a.activityType || 'assign') === (selectedAssignment.activityType || 'assign')
        );
      }) ?? selectedAssignment
    );
  }, [selectedAssignment, syncResult?.assignments]);

  return (
    <>
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={handleClose}
      onDismiss={flushPendingAssignment}
    >
      <KeyboardAvoidingView
        style={styles.backdrop}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <Pressable style={StyleSheet.absoluteFill} onPress={handleClose} />

        <View
          testID="global-search-modal"
          style={[
            styles.card,
            {
              backgroundColor: theme.backgroundElement,
              borderColor: theme.border,
            },
          ]}
        >
          {/* Header */}
          <View style={[styles.headerRow, { flexDirection: rowDir }]}>
            <View style={[styles.headerTitleWrap, { flexDirection: rowDir }]}>
              <SearchIcon size={18} color={theme.primary} />
              <Text style={[styles.headerTitle, { color: theme.text }]}>
                {t('global_search_title')}
              </Text>
            </View>
            <TouchableOpacity
              testID="global-search-close-btn"
              onPress={handleClose}
              style={[styles.closeBtn, { backgroundColor: theme.backgroundSelected }]}
              accessibilityLabel={t('close')}
            >
              <CloseIcon size={16} color={theme.text} />
            </TouchableOpacity>
          </View>

          {/* Search Input */}
          <View
            style={[
              styles.searchInputRow,
              {
                backgroundColor: theme.background,
                borderColor: theme.primary,
                flexDirection: rowDir,
              },
            ]}
          >
            <SearchIcon size={16} color={theme.textSecondary} />
            <TextInput
              ref={inputRef}
              testID="global-search-input"
              value={query}
              onChangeText={setQuery}
              placeholder={t('global_search_placeholder')}
              placeholderTextColor={theme.placeholder}
              autoFocus
              style={[styles.searchInput, { color: theme.text, textAlign }]}
              returnKeyType="search"
            />
            {query.length > 0 ? (
              <TouchableOpacity onPress={() => setQuery('')} hitSlop={8}>
                <CloseIcon size={14} color={theme.textSecondary} />
              </TouchableOpacity>
            ) : null}
          </View>

          {/* Results */}
          <ScrollView
            style={styles.resultsScroll}
            contentContainerStyle={styles.resultsContent}
            keyboardShouldPersistTaps="handled"
          >
            {!query.trim() ? (
              <Text style={[styles.hintText, { color: theme.textSecondary, textAlign: 'center' }]}>
                {t('global_search_hint')}
              </Text>
            ) : results.length === 0 ? (
              <Text style={[styles.hintText, { color: theme.textSecondary, textAlign: 'center' }]}>
                {t('global_search_empty')}
              </Text>
            ) : (
              results.map((item) => {
                const subMeta = [
                  item.sectionName,
                  item.dueDate ? formatShortDate(item.dueDate, language) : undefined,
                  item.recordingDate,
                  item.hostName,
                ]
                  .filter(Boolean)
                  .join(' · ');

                return (
                  <TouchableOpacity
                    key={item.id}
                    testID={`global-search-result-${item.id}`}
                    onPress={() => handleSelectItem(item)}
                    activeOpacity={0.75}
                    style={[
                      styles.resultRow,
                      {
                        backgroundColor: theme.background,
                        borderColor: theme.border,
                        flexDirection: rowDir,
                      },
                    ]}
                  >
                    <View
                      style={[
                        styles.typeIconBadge,
                        { backgroundColor: `${item.courseColor}1E` },
                      ]}
                    >
                      {renderTypeIcon(item.type, item.courseColor)}
                    </View>

                    <View style={styles.resultBody}>
                      <View style={[styles.resultTopRow, { flexDirection: rowDir }]}>
                        <View
                          style={[
                            styles.courseChip,
                            {
                              backgroundColor: `${item.courseColor}1A`,
                              flexDirection: rowDir,
                            },
                          ]}
                        >
                          <View
                            style={[styles.courseDot, { backgroundColor: item.courseColor }]}
                          />
                          <Text
                            style={[styles.courseChipText, { color: item.courseColor }]}
                            numberOfLines={1}
                          >
                            {item.courseName}
                          </Text>
                        </View>
                      </View>

                      <Text
                        style={[styles.resultTitle, { color: theme.text, textAlign }]}
                        numberOfLines={2}
                      >
                        {item.title}
                      </Text>

                      {subMeta ? (
                        <Text
                          style={[styles.resultMeta, { color: theme.textSecondary, textAlign }]}
                          numberOfLines={1}
                        >
                          {subMeta}
                        </Text>
                      ) : null}
                    </View>
                  </TouchableOpacity>
                );
              })
            )}
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>

      <AssignmentDetailSheet
        visible={liveSelectedAssignment !== null}
        assignment={liveSelectedAssignment}
        courseColor={
          liveSelectedAssignment ? getCourseColor(liveSelectedAssignment.courseId) : undefined
        }
        courseDisplayName={
          liveSelectedAssignment
            ? getCourseDisplayName(
                liveSelectedAssignment.courseId,
                liveSelectedAssignment.courseName
              )
            : undefined
        }
        onClose={() => setSelectedAssignment(null)}
        onNavigateToCourse={(cid) => {
          setSelectedAssignment(null);
          router.push(`/course/${cid}` as Href);
        }}
      />
    </>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.55)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 16,
  },
  card: {
    width: '100%',
    maxWidth: 620,
    maxHeight: '84%',
    borderRadius: 18,
    borderWidth: 1,
    padding: 16,
    gap: 12,
  },
  headerRow: {
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  headerTitleWrap: {
    alignItems: 'center',
    gap: 8,
  },
  headerTitle: {
    fontSize: 17,
    fontWeight: '800',
  },
  closeBtn: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
  },
  searchInputRow: {
    borderWidth: 1.5,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 8,
    alignItems: 'center',
    gap: 8,
  },
  searchInput: {
    flex: 1,
    fontSize: 14,
    paddingVertical: 2,
  },
  resultsScroll: {
    maxHeight: 420,
  },
  resultsContent: {
    gap: 8,
    paddingBottom: 6,
  },
  hintText: {
    fontSize: 13,
    paddingVertical: 28,
    paddingHorizontal: 12,
    lineHeight: 20,
  },
  resultRow: {
    borderWidth: 1,
    borderRadius: 12,
    padding: 10,
    alignItems: 'center',
    gap: 10,
  },
  typeIconBadge: {
    width: 34,
    height: 34,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  resultBody: {
    flex: 1,
    minWidth: 0,
    gap: 3,
  },
  resultTopRow: {
    alignItems: 'center',
    gap: 6,
  },
  courseChip: {
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 999,
    maxWidth: '100%',
  },
  courseDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    flexShrink: 0,
  },
  courseChipText: {
    fontSize: 11,
    fontWeight: '700',
    flexShrink: 1,
  },
  resultTitle: {
    fontSize: 14,
    fontWeight: '700',
  },
  resultMeta: {
    fontSize: 11,
  },
});
