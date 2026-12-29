import React from 'react';
import { StyleSheet, View } from 'react-native';
import type { RelativePaceStatus } from '@tautracker/moodle-client';
import { usePreferences } from '@/hooks/use-preferences';
import { AnimatedProgressBar } from '@/components/ui/NoodleAnimations';

interface RelativeProgressTrackProps {
  semesterPercent: number;
  relativePercent?: number;
  relativeEnabled?: boolean;
  pace?: RelativePaceStatus;
  semesterColor: string;
  gradientColors?: [string, string];
  trackColor: string;
  height?: number;
  isRtl?: boolean;
  testID?: string;
}

export function RelativeProgressTrack({
  semesterPercent,
  relativePercent = 0,
  relativeEnabled = false,
  pace = 'empty',
  semesterColor,
  gradientColors,
  trackColor,
  height = 8,
  isRtl = false,
  testID,
}: RelativeProgressTrackProps) {
  const { theme } = usePreferences();

  if (!relativeEnabled) {
    return (
      <AnimatedProgressBar
        percent={semesterPercent}
        color={semesterColor}
        gradientColors={gradientColors}
        trackColor={trackColor}
        height={height}
        isRtl={isRtl}
      />
    );
  }

  const semWidth = Math.max(0, Math.min(100, semesterPercent));
  const relWidth = Math.max(0, Math.min(100, relativePercent));

  const relativeColor =
    pace === 'ahead'
      ? theme.secondary
      : pace === 'behind'
        ? theme.warning
        : pace === 'on_pace'
          ? theme.primary
          : theme.placeholder;

  const ribbonAlign = isRtl ? 'flex-end' : 'flex-start';

  return (
    <View
      testID={testID ?? 'relative-progress-track-stacked'}
      style={[styles.trackContainer, { backgroundColor: trackColor }]}
    >
      <View style={[styles.ribbonRow, { alignItems: ribbonAlign }]}>
        <View
          style={[
            styles.ribbonFill,
            {
              width: `${semWidth}%`,
              backgroundColor: semesterColor,
            },
          ]}
        />
      </View>
      <View style={[styles.ribbonGap, { backgroundColor: theme.background }]} />
      <View style={[styles.ribbonRow, { alignItems: ribbonAlign }]}>
        <View
          testID="relative-progress-bottom-ribbon"
          style={[
            styles.ribbonFill,
            {
              width: `${relWidth}%`,
              backgroundColor: relativeColor,
              opacity: pace === 'empty' ? 0.45 : 1,
            },
          ]}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  trackContainer: {
    width: '100%',
    height: 9,
    borderRadius: 999,
    overflow: 'hidden',
    flexDirection: 'column',
  },
  ribbonRow: {
    width: '100%',
    height: 4,
    overflow: 'hidden',
  },
  ribbonGap: {
    width: '100%',
    height: 1,
    opacity: 0.7,
  },
  ribbonFill: {
    height: '100%',
    borderRadius: 999,
  },
});
