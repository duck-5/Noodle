import React from 'react';
import { fireEvent, render } from '@testing-library/react-native';
import type { DashboardInsight } from '@tautracker/moodle-client';
import {
  clearUserTablesOnLogout,
  getAssignments,
  saveSyncResultToDatabase,
  setPreference,
} from '@/services/database';
import {
  applyLocalSettingsPatch,
  getLocalSettingsSnapshot,
} from '@/services/settingsSyncService';
import { RelativeProgressTrack } from '@/components/RelativeProgressTrack';
import { DashboardInsightsStrip } from '@/components/DashboardInsightsStrip';
import StatisticsScreen from '@/app/(tabs)/statistics';

const mockUpdateSetting = jest.fn();
const mockClearHighlightedStat = jest.fn();

const nowMs = new Date('2026-12-29T12:00:00Z').getTime();
const DAY_MS = 86_400_000;

const mockAppStateValue = {
  syncResult: {
    assignments: [
      {
        id: 1,
        cmid: 11,
        courseId: 101,
        courseName: 'Algorithms',
        name: 'HW1',
        status: 'Submitted',
        deadline: new Date(nowMs - 2 * DAY_MS).toISOString(),
        opened: null,
        submittedAt: new Date(nowMs - 4 * DAY_MS).toISOString(),
        gradedAt: Math.floor((nowMs - DAY_MS) / 1000),
        link: 'https://moodle.tau.ac.il/mod/assign/view.php?id=11',
        grade: 90,
        gradeMax: 100,
        uid: 'assign:1',
        isCompleted: true,
      },
      {
        id: 2,
        cmid: 12,
        courseId: 101,
        courseName: 'Algorithms',
        name: 'HW2',
        status: 'Assigned',
        deadline: new Date(nowMs + 2 * DAY_MS).toISOString(),
        opened: null,
        link: 'https://moodle.tau.ac.il/mod/assign/view.php?id=12',
        grade: null,
        gradeMax: 100,
        uid: 'assign:2',
        isCompleted: false,
      },
    ],
    recordings: [],
    files: [],
    meetings: [],
    errors: [],
    syncedAt: new Date(nowMs).toISOString(),
  },
  enrolledCourses: [],
  trackedCourseIds: [101],
  coursesColorMap: { 101: '#6366f1' },
  coursesCustomNames: { 101: 'Algorithms' },
  safeCourseDisplayNames: { 101: 'Algorithms' },
  getCourseDisplayName: (cid: number) => (cid === 101 ? 'Algorithms' : `Course ${cid}`),
  completedAssignments: [],
  uncompletedAssignments: [],
  hiddenAssignments: [],
  watchedRecordings: [],
  watchedRecordingsAt: {},
  hiddenRecordings: [],
  coursesPanoptoStaff: {},
  settings: {
    panoptoEnabled: true,
    panoptoSyncFromDate: null,
    relativeProgressEnabled: true,
    relativeProgressDays: 7,
    statisticsViewMode: 'cards' as 'cards' | 'list',
  },
  updateSetting: mockUpdateSetting,
  highlightedStatId: 'weekly_momentum' as const,
  highlightStatNonce: 1,
  clearHighlightedStat: mockClearHighlightedStat,
};

jest.mock('@/hooks/use-app-state', () => ({
  useAppState: () => mockAppStateValue,
}));

jest.mock('@/hooks/use-preferences', () => ({
  usePreferences: () => ({
    themeMode: 'dark',
    effectiveThemeName: 'dark',
    theme: {
      text: '#f8fafc',
      background: '#0f111a',
      backgroundElement: '#1a1d2e',
      backgroundSelected: '#242840',
      textSecondary: '#94a3b8',
      primary: '#6366f1',
      onPrimary: '#ffffff',
      secondary: '#10b981',
      onSecondary: '#052e16',
      warning: '#f59e0b',
      onWarning: '#1c1208',
      danger: '#ef4444',
      onDanger: '#ffffff',
      border: 'rgba(255, 255, 255, 0.08)',
      placeholder: '#64748b',
    },
    language: 'en',
    isRtl: false,
    timeDayStart: 7,
    timeDayEnd: 17,
    setThemeMode: jest.fn(),
    setTimeWindow: jest.fn(),
    setLanguage: jest.fn(),
    refreshPreferences: jest.fn(),
    t: (key: string) => key,
  }),
}));

jest.mock('@/hooks/use-responsive-layout', () => ({
  useResponsiveLayout: () => ({ width: 800, height: 1000, isLandscapeTablet: false }),
}));

describe('Mobile Relative Progress & Statistics (#76)', () => {
  beforeEach(() => {
    clearUserTablesOnLogout();
    jest.clearAllMocks();
  });

  it('persists and hydrates submittedAt and gradedAt in database.ts', () => {
    const subIso = '2026-12-25T10:00:00.000Z';
    const gradedSec = 1766656800;

    saveSyncResultToDatabase(
      {
        assignments: [
          {
            id: 10,
            cmid: 100,
            courseId: 101,
            courseName: 'Algorithms',
            name: 'HW10',
            status: 'Submitted',
            deadline: '2026-12-27T23:59:00.000Z',
            opened: null,
            submittedAt: subIso,
            gradedAt: gradedSec,
            link: 'https://moodle.tau.ac.il/mod/assign/view.php?id=100',
            grade: 95,
            gradeMax: 100,
            uid: 'assign:10',
            isCompleted: true,
          },
        ],
        files: [],
        meetings: [],
        recordings: [],
        errors: [],
        syncedAt: '2026-12-28T00:00:00.000Z',
      },
      { scope: 'assignments', activeCourseIds: [101] }
    );

    const rows = getAssignments(101);
    expect(rows).toHaveLength(1);
    expect(rows[0].submittedAt).toBe(subIso);
    expect(rows[0].gradedAt).toBe(gradedSec);
  });

  it('clamps relativeProgressDays (1..15) and prunes watchedRecordingsAt in settingsSyncService', () => {
    const nowSec = Math.floor(Date.now() / 1000);
    setPreference('language', 'en');
    applyLocalSettingsPatch(
      {
        relativeProgressEnabled: true,
        relativeProgressDays: 30,
        statisticsViewMode: 'list',
        watchedRecordings: ['rec-fresh', 'rec-old'],
        watchedRecordingsAt: {
          'rec-fresh': nowSec - 5 * 86400,
          'rec-old': nowSec - 100 * 86400,
          'rec-unwatched': nowSec - 86400,
        },
      },
      false
    );

    const snap = getLocalSettingsSnapshot();
    expect(snap.relativeProgressEnabled).toBe(true);
    expect(snap.relativeProgressDays).toBe(15);
    expect(snap.statisticsViewMode).toBe('list');
    expect(snap.watchedRecordingsAt).toEqual({
      'rec-fresh': nowSec - 5 * 86400,
    });
  });

  it('renders RelativeProgressTrack with stacked dual micro-ribbons when enabled', () => {
    const view = render(
      <RelativeProgressTrack
        semesterPercent={80}
        relativePercent={60}
        relativeEnabled={true}
        pace="behind"
        semesterColor="#6366f1"
        trackColor="#242840"
      />
    );
    expect(view.getByTestId('relative-progress-track-stacked')).toBeTruthy();
    expect(view.getByTestId('relative-progress-bottom-ribbon')).toBeTruthy();
  });

  it('navigates insights in DashboardInsightsStrip with bounded arrows and triggers stat focus', () => {
    const insights: DashboardInsight[] = [
      { id: 'weekly_momentum', tone: 'positive', key: 'insight_momentum_up', params: { thisWeek: 4, lastWeek: 2 } },
      { id: 'upcoming_workload', tone: 'attention', key: 'insight_upcoming_normal', params: { count: 2, typical: 2 } },
    ];
    const onSelect = jest.fn();
    const view = render(<DashboardInsightsStrip insights={insights} onSelectInsight={onSelect} />);

    const prevBtn = view.getByTestId('insight-prev-btn');
    const nextBtn = view.getByTestId('insight-next-btn');
    expect(prevBtn.props.accessibilityState?.disabled ?? prevBtn.props.disabled).toBeTruthy();

    fireEvent.press(nextBtn);
    fireEvent.press(view.getByTestId('dashboard-insight-card'));
    expect(onSelect).toHaveBeenCalledWith('upcoming_workload');
  });

  it('toggles Grid/List view mode in StatisticsScreen', () => {
    const view = render(<StatisticsScreen />);
    expect(view.getByTestId('stat-card-weekly_momentum')).toBeTruthy();
    fireEvent.press(view.getByTestId('stats-view-list-btn'));
    expect(mockUpdateSetting).toHaveBeenCalledWith('statisticsViewMode', 'list');
  });
});
