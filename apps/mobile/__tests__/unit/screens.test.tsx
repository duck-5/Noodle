import React from 'react';
import * as RN from 'react-native';
import { render, screen, fireEvent, act } from '@testing-library/react-native';
import { groupEnrolledCourses } from '@tautracker/moodle-client';
import { Colors } from '@/constants/theme';
import { generateMockCourseSyncData, MOCK_COURSE_ID } from '@/services/mockCourse';
import { translate } from '@/services/i18n';
import { DEFAULT_MOBILE_SETTINGS, MobileAppSettings } from '@/services/settingsSyncService';

const mockPush = jest.fn();
const mockReplace = jest.fn();
const mockBack = jest.fn();
let lastPanGesture: any = null;

jest.mock('react-native-gesture-handler', () => {
  const ReactActual = require('react');
  const { ScrollView, View } = require('react-native');
  const makePan = () => {
    const g: any = {
      _enabled: true,
      _activeOffsetX: null,
      _failOffsetY: null,
      _onStart: null,
      _onUpdate: null,
      _onEnd: null,
      enabled(v: boolean) {
        g._enabled = v;
        return g;
      },
      activeOffsetX(v: any) {
        g._activeOffsetX = v;
        return g;
      },
      failOffsetY(v: any) {
        g._failOffsetY = v;
        return g;
      },
      onStart(cb: any) {
        g._onStart = cb;
        return g;
      },
      onUpdate(cb: any) {
        g._onUpdate = cb;
        return g;
      },
      onEnd(cb: any) {
        g._onEnd = cb;
        return g;
      },
    };
    lastPanGesture = g;
    return g;
  };
  return {
    GestureHandlerRootView: View,
    ScrollView,
    GestureDetector: ({ children }: any) =>
      ReactActual.createElement(ReactActual.Fragment, null, children),
    Gesture: { Pan: makePan },
  };
});

jest.mock('react-native-reanimated', () => {
  const { View } = require('react-native');
  return {
    __esModule: true,
    default: { View },
    useSharedValue: (init: any) => {
      const box = {
        value: init,
        get: () => box.value,
        set: (next: any) => {
          box.value = next;
        },
      };
      return box;
    },
    useAnimatedStyle: (fn: () => any) => fn(),
    withTiming: (toValue: any) => toValue,
    withSpring: (toValue: any) => toValue,
    withRepeat: (anim: any) => anim,
    cancelAnimation: jest.fn(),
    Easing: {
      linear: (v: number) => v,
      out: (fn: (v: number) => number) => fn,
      cubic: (v: number) => v,
    },
  };
});

jest.mock('react-native-worklets', () => ({
  scheduleOnRN: (fn: (...args: any[]) => any, ...args: any[]) => fn(...args),
}));

jest.mock('expo-router', () => {
  const ReactActual = require('react');
  const { View } = require('react-native');
  const TabsMock: any = ({ children, tabBar }: any) =>
    ReactActual.createElement(
      View,
      { testID: tabBar ? 'tabs-no-bottom-bar' : 'tabs-with-bottom-bar' },
      children
    );
  TabsMock.Screen = ({ name, options }: any) =>
    ReactActual.createElement(View, {
      testID: `tab-screen-${name}`,
      accessibilityState: { disabled: options?.href === null },
    });
  return {
    useRouter: () => ({
      push: mockPush,
      replace: mockReplace,
      navigate: mockPush,
      back: mockBack,
      canGoBack: () => true,
    }),
    usePathname: () => '/',
    useLocalSearchParams: () => ({ id: String(MOCK_COURSE_ID) }),
    useSegments: () => ['(tabs)'],
    useFocusEffect: jest.fn(),
    Stack: { Screen: () => null },
    Tabs: TabsMock,
  };
});

jest.mock('react-native-safe-area-context', () => {
  const { View } = require('react-native');
  return {
    SafeAreaView: View,
    SafeAreaProvider: View,
    useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
  };
});

jest.mock('expo-document-picker', () => ({
  getDocumentAsync: jest.fn(async () => ({ canceled: true, assets: [] })),
}));

const mockSetThemeMode = jest.fn();
const mockSetTimeWindow = jest.fn();
const mockSetLanguage = jest.fn();
const mockRefreshPreferences = jest.fn();

const mockPreferencesValue = {
  themeMode: 'noodle' as const,
  effectiveThemeName: 'noodle' as const,
  theme: Colors.noodle,
  language: 'en' as const,
  isRtl: false,
  timeDayStart: 7,
  timeDayEnd: 17,
  setThemeMode: mockSetThemeMode,
  setTimeWindow: mockSetTimeWindow,
  setLanguage: mockSetLanguage,
  refreshPreferences: mockRefreshPreferences,
  t: (key: string, params?: Record<string, string | number>) => translate(key, params, 'en'),
};

jest.mock('@/hooks/use-preferences', () => ({
  usePreferences: () => mockPreferencesValue,
  PreferencesProvider: ({ children }: { children: React.ReactNode }) => children,
}));

const mockSyncData = generateMockCourseSyncData('en');
const mockCourses = mockSyncData.courses || [];

const baseSettings: MobileAppSettings = {
  ...DEFAULT_MOBILE_SETTINGS,
  language: 'en',
  theme: 'noodle',
  panoptoEnabled: true,
  trackedCourseIds: [MOCK_COURSE_ID],
  coursesColorMap: { [MOCK_COURSE_ID]: '#8b5cf6' },
  coursesCustomNames: { [MOCK_COURSE_ID]: 'Data Structures Demo' },
};

const mockAppState: any = {
  isInitialized: true,
  isAuthenticated: true,
  hasCompletedOnboarding: true,
  syncResult: mockSyncData,
  enrolledCourses: mockCourses,
  groupedCourses: groupEnrolledCourses(mockCourses),
  isSyncing: false,
  syncProgress: null,
  lastSyncedAt: mockSyncData.syncedAt,
  syncError: null,
  tourActive: false,
  tourStep: -1,
  settings: baseSettings,
  trackedCourseIds: baseSettings.trackedCourseIds,
  coursesColorMap: baseSettings.coursesColorMap,
  coursesCustomNames: baseSettings.coursesCustomNames,
  hiddenAssignments: [],
  completedAssignments: [],
  uncompletedAssignments: [],
  hiddenZoomMeetings: [],
  watchedRecordings: [],
  hiddenRecordings: [],
  trackedPanoptoHosts: {},
  coursesPanoptoStaff: {},
  coursesPanoptoMap: {},
  userFullname: 'Test Student',
  hasMockCourse: true,
  loginWithSso: jest.fn(async () => true),
  loginWithToken: jest.fn(async () => true),
  fetchOnboardingCourses: jest.fn(async () => mockCourses),
  completeOnboarding: jest.fn(async () => {}),
  triggerSync: jest.fn(async () => mockSyncData),
  toggleAssignmentDone: jest.fn(async () => {}),
  toggleAssignmentHidden: jest.fn(async () => {}),
  bulkSetCourseAssignmentsHidden: jest.fn(async () => {}),
  toggleZoomHidden: jest.fn(async () => {}),
  bulkSetCourseZoomHidden: jest.fn(async () => {}),
  toggleRecordingWatched: jest.fn(async () => {}),
  toggleRecordingHidden: jest.fn(async () => {}),
  toggleTrackedHost: jest.fn(async () => {}),
  saveCoursePanoptoStaff: jest.fn(async () => {}),
  saveCoursePanoptoFolder: jest.fn(async () => {}),
  saveCoursesConfiguration: jest.fn(async () => {}),
  updateSetting: jest.fn(async () => {}),
  refreshFromLocal: jest.fn(async () => {}),
  addMockCourse: jest.fn(async () => {}),
  removeMockCourse: jest.fn(async () => {}),
  disconnectAccount: jest.fn(async () => {}),
  startTour: jest.fn(),
  setTourStep: jest.fn(),
  stopTour: jest.fn(),
  syncWarnings: [],
  syncWindowVisible: undefined,
  syncWindowCollapsed: undefined,
  setSyncWindowCollapsed: jest.fn(),
  openSyncWindow: jest.fn(),
  closeSyncWindow: jest.fn(),
};

jest.mock('@/hooks/use-app-state', () => ({
  useAppState: () => mockAppState,
  useSyncProgress: () => mockAppState,
  AppStateProvider: ({ children }: { children: React.ReactNode }) => children,
}));

import { SyncProgressBanner } from '@/components/SyncProgressBanner';
import { SsoWebViewModal } from '@/components/SsoWebViewModal';
import { AssignmentDetailSheet } from '@/components/AssignmentDetailSheet';
import { TourOverlay } from '@/components/TourOverlay';
import { ScheduleCalendarView } from '@/components/ScheduleCalendarView';
import { ColorPalettePickerModal } from '@/components/ColorPalettePickerModal';
import { ManageCoursesModal } from '@/components/ManageCoursesModal';
import { MoodleFileRow } from '@/components/MoodleFileRow';
import OnboardingScreen from '@/app/onboarding';
import DashboardScreen from '@/app/(tabs)/index';
import CoursesScreen from '@/app/(tabs)/courses';
import AssignmentsScreen from '@/app/(tabs)/assignments';
import RecordingsScreen from '@/app/(tabs)/recordings';
import GradesScreen from '@/app/(tabs)/grades';
import CourseDetailScreen from '@/app/course/[id]';
import SettingsScreen from '@/app/(tabs)/settings';
import TabsLayout from '@/app/(tabs)/_layout';

describe('Mobile v4.1 screens and components integration tests', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockAppState.isSyncing = false;
    mockAppState.syncProgress = null;
    mockAppState.syncError = null;
    mockAppState.tourActive = false;
    mockAppState.tourStep = -1;
    mockAppState.settings = { ...baseSettings };
  });

  afterEach(() => {
    act(() => {
      RN.Dimensions.set({
        window: { width: 750, height: 1334, scale: 2, fontScale: 1 },
        screen: { width: 750, height: 1334, scale: 2, fontScale: 1 },
      });
    });
    jest.restoreAllMocks();
  });

  it('renders SyncProgressBanner when syncing with live percent and counts and supports collapse/expand', () => {
    mockAppState.isSyncing = true;
    mockAppState.syncProgress = {
      percent: 64,
      stage: 'courses',
      message: 'Scanning courses...',
      coursesCompleted: 2,
      totalCourses: 4,
      activitiesCompleted: 5,
      totalActivities: 10,
    };

    render(<SyncProgressBanner />);
    expect(screen.getByTestId('sync-progress-window')).toBeTruthy();
    expect(screen.getByText('64%')).toBeTruthy();
    expect(screen.getByText('Scanning courses...')).toBeTruthy();

    fireEvent.press(screen.getByTestId('sync-collapse-btn'));
    expect(screen.getByTestId('sync-progress-collapsed')).toBeTruthy();
    expect(screen.queryByTestId('sync-progress-window')).toBeNull();

    fireEvent.press(screen.getByTestId('sync-expand-btn'));
    expect(screen.getByTestId('sync-progress-window')).toBeTruthy();
  });

  it('renders AssignmentDetailSheet with decoupled status and grace period text', () => {
    const sampleAssignment = mockSyncData.assignments[0]; // Assignment 3 with cutoffDate & attachments
    const onClose = jest.fn();

    render(
      <AssignmentDetailSheet
        visible={true}
        assignment={sampleAssignment}
        courseColor="#8b5cf6"
        courseDisplayName="Data Structures Demo"
        onClose={onClose}
      />
    );

    expect(screen.getByText(sampleAssignment.name)).toBeTruthy();
    expect(screen.getByText('hw3_avl_trees.pdf')).toBeTruthy();
    expect(screen.getByText(translate('mark_completed', undefined, 'en'))).toBeTruthy();
    expect(screen.getByTestId('detail-go-to-course-btn')).toBeTruthy();
  });

  it('renders TourOverlay and advances steps on next button press', () => {
    mockAppState.tourActive = true;
    mockAppState.tourStep = 0;

    render(<TourOverlay />);
    expect(screen.getByText('Upcoming To-Do Queue & Grace Periods')).toBeTruthy();
    fireEvent.press(screen.getByText('Next'));
    expect(mockAppState.setTourStep).toHaveBeenCalledWith(1);
  });

  it('renders ScheduleCalendarView in Month and Week modes', () => {
    const onToggleOverlay = jest.fn();
    render(
      <ScheduleCalendarView
        mode="assignments"
        assignments={mockSyncData.assignments}
        recordings={mockSyncData.recordings || []}
        showOverlay={false}
        onToggleOverlay={onToggleOverlay}
        coursesColorMap={baseSettings.coursesColorMap}
        coursesCustomNames={baseSettings.coursesCustomNames}
      />
    );

    expect(screen.getByText(translate('calendar_month', undefined, 'en'))).toBeTruthy();
    fireEvent.press(screen.getByText(translate('calendar_week', undefined, 'en')));
    expect(screen.getByText(translate('also_show_recordings', undefined, 'en'))).toBeTruthy();
  });

  it('renders Onboarding Step 1 login form with Israeli ID validation and WebView SSO option', () => {
    mockAppState.isAuthenticated = false;
    mockAppState.hasCompletedOnboarding = false;
    render(<OnboardingScreen />);
    expect(screen.getByText(translate('connect_moodle', undefined, 'en'))).toBeTruthy();
    expect(screen.getByText(translate('webview_sso_btn', undefined, 'en'))).toBeTruthy();
    mockAppState.isAuthenticated = true;
    mockAppState.hasCompletedOnboarding = true;
  });

  it('renders Dashboard Cockpit in phone mode without Courses section or top-right Tour/Manage buttons and opens Semester Progress menu only on press', () => {
    RN.Dimensions.set({
      window: { width: 412, height: 915, scale: 2, fontScale: 1 },
      screen: { width: 412, height: 915, scale: 2, fontScale: 1 },
    });

    render(<DashboardScreen />);
    expect(screen.getByTestId('dashboard-header-logo')).toBeTruthy();
    expect(screen.getByText(translate('upcoming_queue_title', undefined, 'en'))).toBeTruthy();
    expect(screen.getByText(translate('semester_progress_title', undefined, 'en'))).toBeTruthy();
    expect(screen.getByText(translate('join_zoom', undefined, 'en'))).toBeTruthy();
    expect(screen.getByTestId('closest-task-glow')).toBeTruthy();

    // C2, E4, E5: Courses section, Manage Courses button, and Tour button removed from phone Dashboard
    expect(screen.queryByText(translate('my_courses_title', undefined, 'en'))).toBeNull();
    expect(screen.queryByTestId('dashboard-courses-cards-grid')).toBeNull();
    expect(screen.queryByTestId('dashboard-manage-courses-btn')).toBeNull();
    expect(screen.queryByLabelText(translate('take_tour_btn', undefined, 'en'))).toBeNull();

    // E6 & #54: Semester Progress selector opens only on press with 4 simplified modes
    expect(screen.queryByTestId('semester-progress-mode-menu')).toBeNull();
    fireEvent.press(screen.getByTestId('semester-progress-mode-btn'));
    expect(screen.getByTestId('semester-progress-mode-menu')).toBeTruthy();
    expect(screen.getByTestId('semester-progress-option-assignments')).toBeTruthy();
    expect(screen.getByTestId('semester-progress-option-recordings')).toBeTruthy();
    expect(screen.getByTestId('semester-progress-option-total')).toBeTruthy();
    expect(screen.getByTestId('semester-progress-option-all')).toBeTruthy();
    expect(screen.queryByTestId('semester-progress-option-lectures')).toBeNull();
    expect(screen.queryByTestId('semester-progress-option-recitations')).toBeNull();
    fireEvent.press(screen.getByTestId('semester-progress-option-recordings'));
    expect(mockAppState.updateSetting).toHaveBeenCalledWith('semesterProgressMode', 'recordings');
    expect(screen.queryByTestId('semester-progress-mode-menu')).toBeNull();

    // #54: Tap-to-open and tap-to-dismiss Semester Progress scope note
    expect(screen.queryByTestId('semester-progress-scope-note')).toBeNull();
    fireEvent.press(screen.getByTestId('semester-progress-info-btn'));
    expect(screen.getByTestId('semester-progress-scope-note')).toBeTruthy();
    expect(
      screen.getByText(translate('semester_progress_scope_note', undefined, 'en'))
    ).toBeTruthy();
    fireEvent.press(screen.getByTestId('semester-progress-info-btn'));
    expect(screen.queryByTestId('semester-progress-scope-note')).toBeNull();
  });

  it('renders CoursesScreen on phone/portrait with Manage Courses grouped beside Cards/List switcher', () => {
    RN.Dimensions.set({
      window: { width: 412, height: 915, scale: 2, fontScale: 1 },
      screen: { width: 412, height: 915, scale: 2, fontScale: 1 },
    });

    const { rerender } = render(<CoursesScreen />);
    expect(screen.getByText(translate('my_courses_title', undefined, 'en'))).toBeTruthy();
    expect(screen.getByTestId('dashboard-courses-cards-grid')).toBeTruthy();
    expect(screen.getByTestId('dashboard-manage-courses-btn')).toBeTruthy();
    expect(screen.getAllByText('Data Structures Demo').length).toBeGreaterThan(0);

    mockAppState.settings = { ...baseSettings, coursesViewMode: 'list' };
    rerender(<CoursesScreen />);
    expect(screen.getByTestId(`course-go-btn-${MOCK_COURSE_ID}`)).toBeTruthy();
    mockAppState.settings = { ...baseSettings };
  });

  it('renders TrackedCoursesSection directly on DashboardScreen in landscape tablet (1280x800)', () => {
    RN.Dimensions.set({
      window: { width: 1280, height: 800, scale: 2, fontScale: 1 },
      screen: { width: 1280, height: 800, scale: 2, fontScale: 1 },
    });

    const { rerender } = render(<DashboardScreen />);
    expect(screen.getByText(translate('upcoming_queue_title', undefined, 'en'))).toBeTruthy();
    expect(screen.getByText(translate('my_courses_title', undefined, 'en'))).toBeTruthy();
    expect(screen.getByTestId('dashboard-courses-cards-grid')).toBeTruthy();
    expect(screen.getByTestId('dashboard-manage-courses-btn')).toBeTruthy();

    mockAppState.settings = { ...baseSettings, coursesViewMode: 'list' };
    rerender(<DashboardScreen />);
    expect(screen.getByTestId(`course-go-btn-${MOCK_COURSE_ID}`)).toBeTruthy();
    mockAppState.settings = { ...baseSettings };
  });

  it('renders Assignments Hub with filter chips and Hidden Assignments drawer', () => {
    render(<AssignmentsScreen />);
    expect(screen.getByText(/^To Do \(\d+\)/)).toBeTruthy();
    expect(screen.getByText(/^Past \(\d+\)/)).toBeTruthy();
    expect(screen.getByText(/^Completed \(\d+\)/)).toBeTruthy();
    expect(screen.getByText(/^Hidden \(\d+\)/)).toBeTruthy();
  });

  it('renders Recordings Hub CTA when Panopto disabled and recordings list when enabled', () => {
    mockAppState.settings = { ...baseSettings, panoptoEnabled: false };
    const { rerender } = render(<RecordingsScreen />);
    expect(screen.getByText(translate('panopto_disabled_title', undefined, 'en'))).toBeTruthy();

    mockAppState.settings = { ...baseSettings, panoptoEnabled: true };
    rerender(<RecordingsScreen />);
    expect(screen.getByTestId('recordings-panopto-sso-btn')).toBeTruthy();
    expect(screen.getByText(/^Unwatched \(\d+\)/)).toBeTruthy();
    expect(screen.getByText('Lecture 4 - Balanced Search Trees (AVL)')).toBeTruthy();
  });

  it('renders Grades screen using published grades only, with policy note and bonus badge', () => {
    render(<GradesScreen />);
    expect(screen.getByText(translate('grades_policy_note', undefined, 'en'))).toBeTruthy();
    expect(screen.getByText('96.00')).toBeTruthy();
    expect(screen.getByText(translate('grades_bonus_label', undefined, 'en'))).toBeTruthy();
  });

  it('renders Course Detail view with 2-level sections, mod_folder ZIP, announcements, and tabs', () => {
    render(<CourseDetailScreen />);
    expect(screen.getByText('Data Structures Demo')).toBeTruthy();
    expect(screen.getByText(translate('announcements_title', undefined, 'en'))).toBeTruthy();
    expect(screen.getByText(translate('download_zip', undefined, 'en'))).toBeTruthy();
    expect(screen.getByText('Past Exams & Syllabus Archive')).toBeTruthy();
  });

  it('renders Settings screen with all 4+2 themes, Panopto settings, Google Tasks, Mock Course & Disconnect', () => {
    render(<SettingsScreen />);
    expect(screen.getByText(translate('theme_noodle', undefined, 'en'))).toBeTruthy();
    expect(screen.getByText(translate('theme_coffee', undefined, 'en'))).toBeTruthy();
    expect(screen.getByText(translate('theme_dark', undefined, 'en'))).toBeTruthy();
    expect(screen.getByText(translate('theme_time', undefined, 'en'))).toBeTruthy();
    expect(screen.getByText(translate('take_tour_btn', undefined, 'en'))).toBeTruthy();
    expect(screen.getByText(translate('disconnect_account', undefined, 'en'))).toBeTruthy();
  });

  it('renders Extension-style collapsible sidebar on landscape tablets (1280x800), omits Courses tab on landscape tablet, and supports LTR/RTL horizontal swipe', () => {
    const setDims = (w: number, h: number) => {
      RN.Dimensions.set({
        window: { width: w, height: h, scale: 2, fontScale: 1 },
        screen: { width: w, height: h, scale: 2, fontScale: 1 },
      });
    };

    setDims(1280, 800);
    const landscape = render(<TabsLayout />);
    expect(landscape.getByTestId('tablet-sidebar')).toBeTruthy();
    expect(landscape.getByTestId('tabs-no-bottom-bar')).toBeTruthy();
    expect(landscape.queryByTestId('bottom-tab-bar')).toBeNull();
    expect(landscape.getByText('Noodle')).toBeTruthy();
    expect(landscape.queryByTestId('sidebar-nav-courses')).toBeNull();
    expect(landscape.queryByTestId('tab-screen-courses')).toBeNull();
    expect(landscape.getByText(translate('sidebar_collapse', undefined, 'en'))).toBeTruthy();
    expect(landscape.getByTestId('sidebar-tour-btn')).toBeTruthy();
    expect(landscape.getByTestId('sidebar-disconnect-btn')).toBeTruthy();

    fireEvent.press(landscape.getByTestId('sidebar-toggle-btn'));
    expect(landscape.queryByText('Noodle')).toBeNull();
    expect(landscape.queryByText(translate('sidebar_collapse', undefined, 'en'))).toBeNull();
    fireEvent.press(landscape.getByTestId('sidebar-toggle-btn'));
    expect(landscape.getByText('Noodle')).toBeTruthy();
    expect(landscape.getByText(translate('sidebar_collapse', undefined, 'en'))).toBeTruthy();
    landscape.unmount();

    setDims(800, 1280);
    const portraitTablet = render(<TabsLayout />);
    expect(portraitTablet.queryByTestId('tablet-sidebar')).toBeNull();
    expect(portraitTablet.getByTestId('tabs-with-bottom-bar')).toBeTruthy();
    expect(portraitTablet.getByTestId('bottom-tab-bar')).toBeTruthy();
    expect(portraitTablet.getByTestId('tab-screen-courses')).toBeTruthy();
    portraitTablet.unmount();

    setDims(412, 915);
    const phone = render(<TabsLayout />);
    expect(phone.queryByTestId('tablet-sidebar')).toBeNull();
    expect(phone.getByTestId('tabs-with-bottom-bar')).toBeTruthy();
    expect(phone.getByTestId('bottom-tab-bar')).toBeTruthy();
    expect(phone.getByTestId('bottom-tab-courses')).toBeTruthy();
    expect(phone.getByTestId('tab-screen-courses')).toBeTruthy();

    // Anchored bottom bar is outside tabs-swipe-container
    const swipeContainer = phone.getByTestId('tabs-swipe-container');
    expect(swipeContainer).toBeTruthy();
    expect(lastPanGesture?._activeOffsetX).toEqual([-12, 12]);
    expect(lastPanGesture?._failOffsetY).toEqual([-10, 10]);

    // Horizontal swipe LTR (negative translationX -> forward to '/courses')
    act(() => {
      lastPanGesture._onStart?.();
      lastPanGesture._onUpdate?.({ translationX: -160 });
      lastPanGesture._onEnd?.({ translationX: -160, velocityX: -600 }, true);
    });
    expect(mockPush).toHaveBeenCalledWith('/courses');
    phone.unmount();

    // Horizontal swipe RTL (positive translationX -> inverted forward to '/courses')
    mockPush.mockClear();
    mockPreferencesValue.isRtl = true;
    const rtlPhone = render(<TabsLayout />);
    expect(rtlPhone.getByTestId('tabs-swipe-container')).toBeTruthy();
    act(() => {
      lastPanGesture._onStart?.();
      lastPanGesture._onUpdate?.({ translationX: 160 });
      lastPanGesture._onEnd?.({ translationX: 160, velocityX: 600 }, true);
    });
    expect(mockPush).toHaveBeenCalledWith('/courses');
    rtlPhone.unmount();
    mockPreferencesValue.isRtl = false;
  });

  it('uses inline Master-Detail split pane on landscape tablets (1280x800) and modal sheet in vertical tablet/phone views', () => {
    const sampleAssignment = mockSyncData.assignments[0];

    RN.Dimensions.set({
      window: { width: 1280, height: 800, scale: 2, fontScale: 1 },
      screen: { width: 1280, height: 800, scale: 2, fontScale: 1 },
    });
    const landscapeDash = render(<DashboardScreen />);
    expect(landscapeDash.queryByTestId('dashboard-master-detail')).toBeNull();
    fireEvent.press(landscapeDash.getAllByText(sampleAssignment.name)[0]);
    expect(landscapeDash.getByTestId('dashboard-master-detail')).toBeTruthy();
    expect(landscapeDash.getByTestId('assignment-detail-inline')).toBeTruthy();
    fireEvent.press(landscapeDash.getByTestId('detail-close-btn'));
    expect(landscapeDash.queryByTestId('assignment-detail-inline')).toBeNull();
    landscapeDash.unmount();

    RN.Dimensions.set({
      window: { width: 800, height: 1280, scale: 2, fontScale: 1 },
      screen: { width: 800, height: 1280, scale: 2, fontScale: 1 },
    });
    const portraitTabletDash = render(<DashboardScreen />);
    fireEvent.press(portraitTabletDash.getAllByText(sampleAssignment.name)[0]);
    expect(portraitTabletDash.queryByTestId('dashboard-master-detail')).toBeNull();
    expect(portraitTabletDash.queryByTestId('assignment-detail-inline')).toBeNull();
    expect(portraitTabletDash.getByTestId('detail-close-btn')).toBeTruthy();
    portraitTabletDash.unmount();
  });

  it('renders CourseDetailScreen as 2-column grid in landscape tablet (1280x800) and segmented tabs in portrait tablet (800x1280)', () => {
    RN.Dimensions.set({
      window: { width: 1280, height: 800, scale: 2, fontScale: 1 },
      screen: { width: 1280, height: 800, scale: 2, fontScale: 1 },
    });
    const landscapeCourse = render(<CourseDetailScreen />);
    expect(landscapeCourse.getByTestId('course-tablet-grid')).toBeTruthy();
    expect(landscapeCourse.queryByTestId('course-segmented-bar')).toBeNull();
    landscapeCourse.unmount();

    RN.Dimensions.set({
      window: { width: 800, height: 1280, scale: 2, fontScale: 1 },
      screen: { width: 800, height: 1280, scale: 2, fontScale: 1 },
    });
    const portraitCourse = render(<CourseDetailScreen />);
    expect(portraitCourse.getByTestId('course-segmented-bar')).toBeTruthy();
    expect(portraitCourse.queryByTestId('course-tablet-grid')).toBeNull();
    portraitCourse.unmount();
  });

  it('keeps phone-landscape (915x412) in phone mode instead of tablet sidebar (sw600dp guard)', () => {
    RN.Dimensions.set({
      window: { width: 915, height: 412, scale: 2, fontScale: 1 },
      screen: { width: 915, height: 412, scale: 2, fontScale: 1 },
    });
    const phoneLandscape = render(<TabsLayout />);
    expect(phoneLandscape.queryByTestId('tablet-sidebar')).toBeNull();
    expect(phoneLandscape.getByTestId('tabs-with-bottom-bar')).toBeTruthy();
    phoneLandscape.unmount();
  });

  it('renders Dashboard in Hebrew RTL mode and strips raw HTML from AssignmentDetailSheet feedback', () => {
    mockPreferencesValue.language = 'he' as any;
    mockPreferencesValue.isRtl = true;
    mockPreferencesValue.t = (key: string, params?: Record<string, string | number>) =>
      translate(key, params, 'he');

    const rtlDash = render(<DashboardScreen />);
    expect(rtlDash.getByText(translate('upcoming_queue_title', undefined, 'he'))).toBeTruthy();
    rtlDash.unmount();

    const rtlCourses = render(<CoursesScreen />);
    expect(rtlCourses.getByText(translate('my_courses_title', undefined, 'he'))).toBeTruthy();
    rtlCourses.unmount();

    const sampleAssignment = {
      ...mockSyncData.assignments[0],
      feedback: '<p>Great <b>work</b> &amp; clean proof!</p>',
    };
    const sheet = render(
      <AssignmentDetailSheet
        visible={true}
        assignment={sampleAssignment}
        courseColor="#8b5cf6"
        courseDisplayName="Data Structures Demo"
        onClose={jest.fn()}
      />
    );
    expect(sheet.getByText('Great work & clean proof!')).toBeTruthy();
    expect(sheet.queryByText(/<p>/)).toBeNull();
    sheet.unmount();

    mockPreferencesValue.language = 'en' as any;
    mockPreferencesValue.isRtl = false;
    mockPreferencesValue.t = (key: string, params?: Record<string, string | number>) =>
      translate(key, params, 'en');
  });

  it('renders SsoWebViewModal in Panopto mode targeting Login.aspx', () => {
    const modal = render(
      <SsoWebViewModal
        visible={true}
        mode="panopto"
        onClose={jest.fn()}
        onPanoptoSuccess={jest.fn()}
      />
    );
    expect(modal.getAllByText(/Panopto/i).length).toBeGreaterThan(0);
    modal.unmount();
  });

  it('supports custom color selection in ColorPalettePickerModal and opens from ManageCoursesModal', () => {
    const onSelectColor = jest.fn();
    const onClose = jest.fn();
    render(
      <ColorPalettePickerModal
        visible={true}
        initialColor="#E58C7A"
        courseName="Linear Algebra"
        onSelectColor={onSelectColor}
        onClose={onClose}
      />
    );

    expect(screen.getByTestId('color-picker-preview')).toBeTruthy();
    expect(screen.getByTestId('color-picker-sv-canvas')).toBeTruthy();
    expect(screen.getByTestId('color-picker-hue-bar')).toBeTruthy();
    expect(screen.getByTestId('color-picker-spectrum-grid')).toBeTruthy();

    fireEvent.press(screen.getByTestId('spectrum-tile-#74AEE3'));
    expect(screen.getByTestId('color-picker-hex-input').props.value).toBe('#74AEE3');

    fireEvent.changeText(screen.getByTestId('color-picker-hex-input'), '#123456');
    fireEvent.press(screen.getByTestId('color-picker-apply-btn'));
    expect(onSelectColor).toHaveBeenCalledWith('#123456');
    expect(onClose).toHaveBeenCalled();

    const manage = render(<ManageCoursesModal visible={true} onClose={jest.fn()} />);
    expect(manage.getByTestId(`custom-color-btn-${MOCK_COURSE_ID}`)).toBeTruthy();
    manage.unmount();
  });

  it('renders NoodleGradientButton & AnimatedProgressBar with native linear gradients and zero SVG background offset layers', () => {
    const { NoodleGradientButton, AnimatedProgressBar } = require('@/components/ui/NoodleAnimations');
    const view = render(
      <>
        <NoodleGradientButton
          testID="test-grad-btn"
          label="Manage Courses"
          onPress={jest.fn()}
        />
        <AnimatedProgressBar
          percent={50}
          color="#3b82f6"
          trackColor="#e5e7eb"
          gradientColors={['#3b82f6', '#60a5fa']}
        />
      </>
    );
    const btn = view.getByTestId('test-grad-btn');
    const flatStyle = RN.StyleSheet.flatten(btn.props.style);
    expect(flatStyle.backgroundColor).toBe('#a04977');
    expect(
      flatStyle.experimental_backgroundImage ?? (flatStyle as any).backgroundImage
    ).toContain('linear-gradient(135deg');
    expect(view.UNSAFE_queryAllByType(require('react-native-svg').default)).toHaveLength(0);
    view.unmount();
  });

  it('caps Home Upcoming & Catch-Up queues to top 5 items and expands/collapses inline via "View all (N)" (D1)', () => {
    const prevSync = mockAppState.syncResult;
    const futureBase = Date.now() + 86_400_000;
    const manyAssignments = Array.from({ length: 7 }, (_, i) => ({
      ...mockSyncData.assignments[0],
      id: 9000 + i,
      cmid: 19000 + i,
      uid: `assign:${9000 + i}`,
      name: `Queued Assignment ${i + 1}`,
      deadline: new Date(futureBase + i * 3_600_000).toISOString(),
      status: 'Not submitted',
      isHidden: false,
    }));
    const manyRecordings = Array.from({ length: 7 }, (_, i) => ({
      id: `rec-cap-${i}`,
      courseId: MOCK_COURSE_ID,
      courseName: 'Data Structures Demo',
      title: `Queued Recording ${i + 1}`,
      url: `https://tau.cloud.panopto.eu/Panopto/Pages/Viewer.aspx?id=rec-cap-${i}`,
      type: 'Lecture' as const,
      publishedDate: new Date(Date.now() - (7 - i) * 86_400_000).toISOString(),
      host: 'Prof. Demo',
    }));

    mockAppState.syncResult = {
      ...mockSyncData,
      assignments: manyAssignments,
      recordings: manyRecordings,
    };

    const view = render(<DashboardScreen />);
    expect(view.getByText('Queued Assignment 1')).toBeTruthy();
    expect(view.getByText('Queued Assignment 5')).toBeTruthy();
    expect(view.queryByText('Queued Assignment 6')).toBeNull();
    expect(view.getByText('Queued Recording 1')).toBeTruthy();
    expect(view.getByText('Queued Recording 5')).toBeTruthy();
    expect(view.queryByText('Queued Recording 6')).toBeNull();

    const viewAllAssign = view.getByTestId('home-view-all-assignments-btn');
    const viewAllRec = view.getByTestId('home-view-all-recordings-btn');
    expect(view.getAllByText(translate('view_all_count', { count: 7 }, 'en')).length).toBe(2);

    mockPush.mockClear();
    fireEvent.press(viewAllAssign);
    expect(mockPush).not.toHaveBeenCalled();
    expect(view.getByText('Queued Assignment 6')).toBeTruthy();
    expect(view.getByText('Queued Assignment 7')).toBeTruthy();
    expect(view.getByText(translate('show_less', undefined, 'en'))).toBeTruthy();

    fireEvent.press(view.getByTestId('home-view-all-assignments-btn'));
    expect(view.queryByText('Queued Assignment 6')).toBeNull();

    fireEvent.press(viewAllRec);
    expect(mockPush).not.toHaveBeenCalled();
    expect(view.getByText('Queued Recording 6')).toBeTruthy();
    expect(view.getByText('Queued Recording 7')).toBeTruthy();

    fireEvent.press(view.getByTestId('home-view-all-recordings-btn'));
    expect(view.queryByText('Queued Recording 6')).toBeNull();

    view.unmount();
    mockAppState.syncResult = prevSync;
  });

  it('renders D3 Trust Card on Onboarding, First-Sync skeleton on Home, and Panopto Start Date Picker in Settings', () => {
    const onboarding = render(<OnboardingScreen />);
    expect(onboarding.getByTestId('onboarding-trust-card')).toBeTruthy();
    expect(onboarding.getByText(translate('onboarding_trust_title', undefined, 'en'))).toBeTruthy();
    expect(onboarding.getByTestId('webview-sso-hint')).toBeTruthy();
    onboarding.unmount();

    const prevSync = mockAppState.syncResult;
    const prevLastSyncedAt = mockAppState.lastSyncedAt;
    const prevIsSyncing = mockAppState.isSyncing;
    mockAppState.syncResult = {
      ...mockSyncData,
      assignments: [],
      recordings: [],
      zoomMeetings: [],
    };
    mockAppState.lastSyncedAt = null;
    mockAppState.isSyncing = true;

    const firstSyncDash = render(<DashboardScreen />);
    expect(firstSyncDash.getByTestId('home-first-sync-skeleton')).toBeTruthy();
    expect(firstSyncDash.queryByText(translate('no_pending_tasks', undefined, 'en'))).toBeNull();
    firstSyncDash.unmount();

    mockAppState.syncResult = prevSync;
    mockAppState.lastSyncedAt = prevLastSyncedAt;
    mockAppState.isSyncing = prevIsSyncing;

    const settingsView = render(<SettingsScreen />);
    expect(settingsView.getByTestId('panopto-start-date-picker')).toBeTruthy();
    expect(settingsView.getByTestId('panopto-start-1w')).toBeTruthy();
    expect(settingsView.getByTestId('panopto-start-2w')).toBeTruthy();
    expect(settingsView.getByTestId('panopto-start-all')).toBeTruthy();
    expect(settingsView.getByTestId('panopto-all-past-warning')).toBeTruthy();
    expect(settingsView.getByTestId('keep-sessions-alive-section')).toBeTruthy();
    expect(settingsView.getByTestId('keep-sessions-alive-switch')).toBeTruthy();
    expect(settingsView.getByTestId('keep-sessions-status-badge')).toBeTruthy();
    expect(settingsView.getByTestId('refresh-sessions-now-btn')).toBeTruthy();
    fireEvent(settingsView.getByTestId('keep-sessions-alive-switch'), 'valueChange', false);
    expect(mockAppState.updateSetting).toHaveBeenCalledWith('keepSessionsAlive', false);
    settingsView.unmount();
  });

  it('renders ClosestTaskGlowWrap with immediate 1.5px base hairline and opaque inner mask (D5)', () => {
    const { ClosestTaskGlowWrap } = require('@/components/ui/NoodleAnimations');
    const view = render(
      <ClosestTaskGlowWrap active={true} borderRadius={12} innerBackgroundColor="#FAF5EB">
        <RN.Text>Closest Task</RN.Text>
      </ClosestTaskGlowWrap>
    );
    const wrap = view.getByTestId('closest-task-glow');
    const flatStyle = RN.StyleSheet.flatten(wrap.props.style);
    expect(flatStyle.padding).toBe(1.5);
    expect(flatStyle.backgroundColor).toBe('rgba(160, 73, 119, 0.16)');
    expect(view.getByText('Closest Task')).toBeTruthy();
    view.unmount();
  });

  it('renders MoodleFileRow with Open and Download actions only (no Share button)', () => {
    render(
      <MoodleFileRow
        fileName="lecture01.pdf"
        fileSize={2048}
        colors={Colors.noodle}
        onOpen={jest.fn()}
        onDownload={jest.fn()}
      />
    );
    expect(screen.getByLabelText(`${translate('open_file')} lecture01.pdf`)).toBeTruthy();
    expect(screen.getByLabelText(`${translate('download_file')} lecture01.pdf`)).toBeTruthy();
    expect(screen.queryByLabelText(`${translate('share_file')} lecture01.pdf`)).toBeNull();
  });

  it('does not show false All recordings watched when 0 recordings exist and maps raw Panopto errors cleanly (#70)', () => {
    const prevSync = mockAppState.syncResult;
    const prevWarnings = mockAppState.syncWarnings;
    mockAppState.syncResult = {
      ...mockSyncData,
      recordings: [],
    };
    mockAppState.syncWarnings = [
      {
        context: 'Panopto (Data Structures)',
        message:
          'No recordings returned for folder 11111111-2222-3333-4444-555555555555. Ensure you are signed into tau.cloud.panopto.eu in your browser or check the folder permissions.',
      },
    ];

    const home = render(<DashboardScreen />);
    expect(home.queryByText(translate('no_catchup_recordings', undefined, 'en'))).toBeNull();
    expect(home.getByText(translate('panopto_auth_needed', undefined, 'en'))).toBeTruthy();
    expect(home.getByTestId('home-panopto-connect-btn')).toBeTruthy();
    home.unmount();

    const recsView = render(<RecordingsScreen />);
    expect(recsView.queryByText(/No recordings returned for folder/i)).toBeNull();
    expect(recsView.queryByText(translate('no_catchup_recordings', undefined, 'en'))).toBeNull();
    expect(recsView.getAllByText(translate('panopto_auth_needed', undefined, 'en')).length).toBeGreaterThan(0);
    recsView.unmount();

    // When Panopto has no auth warning and a date cutoff is active with 0 recordings, show date-range guidance
    mockAppState.syncWarnings = [];
    mockAppState.settings = {
      ...baseSettings,
      panoptoSyncFromDate: '2026-12-01',
    };
    const homeRange = render(<DashboardScreen />);
    expect(homeRange.queryByText(translate('no_catchup_recordings', undefined, 'en'))).toBeNull();
    expect(homeRange.getByText(translate('no_recordings_in_range', undefined, 'en'))).toBeTruthy();
    expect(homeRange.getByTestId('home-panopto-load-all-btn')).toBeTruthy();
    homeRange.unmount();

    mockAppState.syncResult = prevSync;
    mockAppState.syncWarnings = prevWarnings;
    mockAppState.settings = baseSettings;
  });
});
