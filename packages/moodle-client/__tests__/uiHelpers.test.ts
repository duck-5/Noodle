import { describe, it, expect } from '@jest/globals';
import type { PanoptoRecording } from '../src/types.js';
import {
  formatRecordingDuration,
  classifySsoLoginErrorCategory,
  classifySsoLoginError,
  getMultiHostCoursePrompts,
  normalizeVersion,
  compareVersions,
} from '../src/uiHelpers.js';

describe('uiHelpers shared pure utilities', () => {
  describe('formatRecordingDuration', () => {
    it('returns null for missing, zero, negative, or non-finite values', () => {
      expect(formatRecordingDuration(undefined)).toBeNull();
      expect(formatRecordingDuration(null)).toBeNull();
      expect(formatRecordingDuration(0)).toBeNull();
      expect(formatRecordingDuration(0.3)).toBeNull();
      expect(formatRecordingDuration(-10)).toBeNull();
      expect(formatRecordingDuration(Number.NaN)).toBeNull();
    });

    it('formats M:SS and H:MM:SS cleanly', () => {
      expect(formatRecordingDuration(65)).toBe('1:05');
      expect(formatRecordingDuration(2715)).toBe('45:15');
      expect(formatRecordingDuration(3661)).toBe('1:01:01');
    });
  });

  describe('classifySsoLoginError', () => {
    const t = (k: 'sso_error_network_timeout' | 'sso_error_invalid_credentials' | 'sso_error_generic') =>
      `key:${k}`;

    it('detects network / timeout errors', () => {
      expect(classifySsoLoginErrorCategory('Request timed out (504)')).toBe('network_timeout');
      expect(classifySsoLoginError('Failed to fetch', t)).toBe('key:sso_error_network_timeout');
    });

    it('detects invalid credential errors (English & Hebrew)', () => {
      expect(classifySsoLoginErrorCategory('401 Unauthorized')).toBe('invalid_credentials');
      expect(classifySsoLoginError('שם משתמש או סיסמה שגויים', t)).toBe(
        'key:sso_error_invalid_credentials'
      );
    });

    it('falls back to generic message with details and avoids numeric substring false positives', () => {
      expect(classifySsoLoginErrorCategory('Something odd')).toBe('generic');
      expect(classifySsoLoginErrorCategory('Error code 14019 in session 25021')).toBe('generic');
      expect(classifySsoLoginError('Something odd', t)).toBe('key:sso_error_generic (Something odd)');
      expect(classifySsoLoginError('', t)).toBe('key:sso_error_generic');
    });
  });

  describe('getMultiHostCoursePrompts', () => {
    const recordings: PanoptoRecording[] = [
      {
        id: 'r1',
        title: 'Lecture 1',
        recordingUrl: 'https://panopto/1',
        publishedDate: '2026-11-01',
        type: 'Lecture',
        courseId: 101,
        courseName: 'Algorithms',
        host: 'Prof. Dana',
      },
      {
        id: 'r2',
        title: 'Lecture 2',
        recordingUrl: 'https://panopto/2',
        publishedDate: '2026-11-02',
        type: 'Lecture',
        courseId: 101,
        courseName: 'Algorithms',
        host: 'Prof. Dana',
      },
      {
        id: 'r3',
        title: 'Recitation 1',
        recordingUrl: 'https://panopto/3',
        publishedDate: '2026-11-03',
        type: 'Recitation',
        courseId: 101,
        courseName: 'Algorithms',
        host: 'TA Ori',
      },
      {
        id: 'r4',
        title: 'Single host lecture',
        recordingUrl: 'https://panopto/4',
        publishedDate: '2026-11-04',
        type: 'Lecture',
        courseId: 202,
        courseName: 'Algebra',
        host: 'Prof. Ben',
      },
    ];

    it('returns prompts only for multi-host unconfigured courses', () => {
      const prompts = getMultiHostCoursePrompts(recordings, {}, new Set());
      expect(prompts).toHaveLength(1);
      expect(prompts[0].courseId).toBe(101);
      expect(prompts[0].totalRecordings).toBe(3);
      expect(prompts[0].hosts.map((h) => [h.hostName, h.recordingType, h.count])).toEqual([
        ['Prof. Dana', 'Lecture', 2],
        ['TA Ori', 'Recitation', 1],
      ]);
    });

    it('hides configured or dismissed courses unless actively editing', () => {
      const staff = { 101: [{ panoptoName: 'Prof. Dana', role: 'Lecture' as const }] };
      expect(getMultiHostCoursePrompts(recordings, staff, new Set())).toHaveLength(0);
      const editing = getMultiHostCoursePrompts(recordings, staff, new Set(), new Set([101]));
      expect(editing).toHaveLength(1);
      expect(editing[0].selectedCount).toBe(1);
      expect(getMultiHostCoursePrompts(recordings, staff, new Set([101]), new Set([101]))).toHaveLength(0);
    });
  });

  describe('normalizeVersion & compareVersions', () => {
    it('normalizes and compares dotted numeric versions', () => {
      expect(normalizeVersion('v4.2.4')).toBe('4.2.4');
      expect(normalizeVersion('invalid-beta')).toBeNull();
      expect(compareVersions('4.2.5', 'v4.2.4')).toBeGreaterThan(0);
      expect(compareVersions('4.2.4', '4.2.4.0')).toBe(0);
      expect(compareVersions('4.2.3', '4.2.4')).toBeLessThan(0);
    });
  });
});
