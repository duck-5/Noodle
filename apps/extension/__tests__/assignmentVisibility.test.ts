import { jest, describe, it, expect, beforeEach } from '@jest/globals';
import browser from 'webextension-polyfill';
import { getActivityUid, isActivityHidden, matchesActivityIdentifier } from '@tautracker/moodle-client';
import { getSettings, setSettings } from '../src/shared/storage.js';
import {
  isAssignmentPastDeadline,
  parseActivityUidFallback,
  computeLabHiddenAssignments,
} from '../src/shared/assignmentVisibility.js';
import { resetAllExtensionMocks } from './__mocks__/webextensionPolyfill.js';
import { getDueTextAndClass } from '../src/shared/dateUtils.js';

describe('Extension Assignment Visibility Safety', () => {
  beforeEach(() => {
    resetAllExtensionMocks();
    jest.restoreAllMocks();
  });

  it('setSettings preserves hiddenAssignments in storage.local and still schedules sync when storage.sync throws quota error on timestamps', async () => {
    const syncSetSpy = jest.spyOn(browser.storage.sync, 'set').mockRejectedValue(new Error('QUOTA_BYTES_PER_ITEM quota exceeded'));
    const sendMessageSpy = jest.spyOn(browser.runtime, 'sendMessage');

    await setSettings({ hiddenAssignments: ['assign:101'] });
    await new Promise((r) => setTimeout(r, 700));

    const loaded = await getSettings();
    expect(loaded.hiddenAssignments).toEqual(['assign:101']);
    expect(syncSetSpy).toHaveBeenCalled();
    expect(sendMessageSpy).toHaveBeenCalledWith({ type: 'SYNC_SETTINGS' });
  });

  it('isAssignmentPastDeadline keeps grace-period assignments (cutoffDate in future) pending', () => {
    const now = new Date('2026-12-01T12:00:00Z');
    const inGracePeriod = {
      deadline: '2026-11-30T23:59:00Z',
      cutoffDate: '2026-12-03T23:59:00Z',
    };
    const fullyExpired = {
      deadline: '2026-11-29T23:59:00Z',
      cutoffDate: '2026-11-30T23:59:00Z',
    };
    const noCutoffExpired = {
      deadline: '2026-11-30T23:59:00Z',
      cutoffDate: null,
    };

    expect(isAssignmentPastDeadline(inGracePeriod, now)).toBe(false);
    expect(isAssignmentPastDeadline(fullyExpired, now)).toBe(true);
    expect(isAssignmentPastDeadline(noCutoffExpired, now)).toBe(true);
  });

  it('parseActivityUidFallback resolves quiz:ID and assign:ID without NaN or type collision', () => {
    const parsedAssign = parseActivityUidFallback('assign:123');
    expect(parsedAssign).toEqual({ id: 123, activityType: 'assign', uid: 'assign:123' });
    expect(matchesActivityIdentifier('assign:123', parsedAssign)).toBe(true);

    const parsedQuiz = parseActivityUidFallback('quiz:45');
    expect(parsedQuiz).toEqual({ id: 45, activityType: 'quiz', uid: 'quiz:45' });
    expect(matchesActivityIdentifier(45, parsedQuiz)).toBe(false);
    expect(matchesActivityIdentifier('quiz:45', parsedQuiz)).toBe(true);
  });

  it('computeLabHiddenAssignments stores canonical UIDs (never bare numeric IDs) and does not collide with quizzes', () => {
    const labAssign = { id: 42, activityType: 'assign' as const, uid: 'assign:42', courseId: 200 };
    const nonLabQuiz = { id: 42, activityType: 'quiz' as const, uid: 'quiz:42', courseId: 101 };

    const updatedHidden = computeLabHiddenAssignments(
      [labAssign, nonLabQuiz],
      [200],
      ['unhidden:assign:42', 'assign:99']
    );

    expect(updatedHidden).toContain(getActivityUid(labAssign));
    expect(updatedHidden).not.toContain(42);
    expect(updatedHidden).not.toContain('unhidden:assign:42');
    expect(isActivityHidden(labAssign, updatedHidden)).toBe(true);
    expect(isActivityHidden(nonLabQuiz, updatedHidden)).toBe(false);
  });

  it('serializes concurrent setSettings calls without losing updates and guards invalid dates in dateUtils', async () => {
    await Promise.all([
      setSettings({ watchedRecordings: ['rec-1'] }),
      setSettings({ completedAssignments: ['assign:77'] }),
    ]);

    const loaded = await getSettings();
    expect(loaded.watchedRecordings).toEqual(['rec-1']);
    expect(loaded.completedAssignments).toEqual(['assign:77']);

    const invalidDue = getDueTextAndClass('not-a-valid-date', 'en');
    expect(invalidDue.badgeClass).toBe('badge-muted');
    expect(invalidDue.deadlineText).toBe('No deadline');
  });
});
