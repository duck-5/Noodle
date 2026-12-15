import { describe, it, expect } from '@jest/globals';
import type { SyncResult } from '../src/types.js';
import { normalizeSearchText, searchNoodleItems } from '../src/globalSearch.js';

describe('globalSearch shared engine', () => {
  it('strips Hebrew niqqud, quotes, and hyphens during normalization', () => {
    expect(normalizeSearchText('תַּרְגִּיל מס\' 4 — עֵצִים')).toBe('תרגיל מס 4 עצים');
  });

  it('finds matching assignments, recordings, files, and courses with course display names', () => {
    const syncResult: SyncResult = {
      courses: [
        { id: 10, courseId: '0368111801', shortname: 'algo', fullname: 'Algorithms', semester: 'SemesterA', year: '2026' },
      ],
      assignments: [
        {
          id: 1,
          cmid: 100,
          courseId: 10,
          courseName: 'Algorithms',
          name: 'Homework 4',
          status: 'Not submitted',
          deadline: '2026-12-20T23:59:00Z',
          opened: null,
          link: 'https://moodle.tau.ac.il/mod/assign/view.php?id=100',
          grade: null,
          gradeMax: 100,
          uid: 'assign:1',
        },
      ],
      files: [],
      meetings: [],
      recordings: [
        {
          id: 'rec-1',
          title: 'Lecture 4 Heaps',
          recordingUrl: 'https://panopto/rec-1',
          publishedDate: '2026-12-01',
          type: 'Lecture',
          courseId: 10,
          courseName: 'Algorithms',
          host: 'Prof. Dana',
        },
      ],
      errors: [],
      syncedAt: '2026-12-12T00:00:00Z',
    };

    const results = searchNoodleItems('4', {
      syncResult,
      trackedCourseIds: [10],
      getCourseDisplayName: () => 'Algo Clean',
      getCourseColor: () => '#e09f5a',
      nowMs: new Date('2026-12-12T00:00:00Z').getTime(),
    });

    expect(results.map((r) => r.type).sort()).toEqual(['assignment', 'recording']);
    expect(results[0].courseName).toBe('Algo Clean');
    expect(results[0].courseColor).toBe('#e09f5a');
  });
});
