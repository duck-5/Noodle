import { describe, it, expect } from '@jest/globals';
import { getSettings, setSettings } from '../src/shared/storage.js';

describe('Extension Storage: Relative Progress & watchedRecordingsAt (#76)', () => {
  it('clamps relativeProgressDays to [1, 15] and prunes watchedRecordingsAt to 90 days & active IDs', async () => {
    const nowSec = Math.floor(Date.now() / 1000);
    await setSettings(
      {
        relativeProgressEnabled: true,
        relativeProgressDays: 30,
        watchedRecordings: ['rec-1', 'rec-stale'],
        watchedRecordingsAt: {
          'rec-1': nowSec - 10 * 86400,
          'rec-stale': nowSec - 120 * 86400,
          'rec-unwatched': nowSec - 2 * 86400,
        },
        statisticsViewMode: 'list',
      },
      true
    );

    const saved = await getSettings();
    expect(saved.relativeProgressEnabled).toBe(true);
    expect(saved.relativeProgressDays).toBe(15);
    expect(saved.statisticsViewMode).toBe('list');
    expect(saved.watchedRecordingsAt).toEqual({
      'rec-1': nowSec - 10 * 86400,
    });

    await setSettings({ relativeProgressDays: 0 }, true);
    const clampedMin = await getSettings();
    expect(clampedMin.relativeProgressDays).toBe(1);
  });
});
