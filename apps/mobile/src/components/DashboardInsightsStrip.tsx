import React, { useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import type { DashboardInsight, StatisticId } from '@tautracker/moodle-client';
import { usePreferences } from '@/hooks/use-preferences';
import { ChevronDownIcon, ChevronUpIcon, StatsIcon } from '@/components/icons/NoodleIcons';

interface DashboardInsightsStripProps {
  insights: DashboardInsight[];
  onSelectInsight: (statId: StatisticId) => void;
}

export function DashboardInsightsStrip({
  insights,
  onSelectInsight,
}: DashboardInsightsStripProps) {
  const { theme, isRtl, t } = usePreferences();
  const [activeIndex, setActiveIndex] = useState(0);

  if (!insights || insights.length === 0) {
    return null;
  }

  const safeIndex = Math.min(activeIndex, insights.length - 1);
  const current = insights[safeIndex];
  const canGoUp = safeIndex > 0;
  const canGoDown = safeIndex < insights.length - 1;
  const rowDir = isRtl ? 'row-reverse' : 'row';
  const textAlign = isRtl ? 'right' : 'left';

  const toneColor =
    current.tone === 'positive'
      ? theme.secondary
      : current.tone === 'attention'
        ? theme.warning
        : theme.primary;

  return (
    <View
      testID="dashboard-insights-strip"
      style={[
        styles.container,
        {
          backgroundColor: theme.backgroundElement,
          borderColor: theme.border,
          flexDirection: rowDir,
        },
      ]}
    >
      <TouchableOpacity
        testID="dashboard-insight-card"
        activeOpacity={0.75}
        onPress={() => onSelectInsight(current.id)}
        style={[styles.cardTouch, { flexDirection: rowDir }]}
      >
        <View style={[styles.iconWrap, { backgroundColor: `${toneColor}1E` }]}>
          <StatsIcon size={16} color={toneColor} />
        </View>
        <View style={styles.textCol}>
          <Text style={[styles.kicker, { color: theme.textSecondary, textAlign }]}>
            {t('insights_strip_label')}
          </Text>
          <Text style={[styles.message, { color: theme.text, textAlign }]} numberOfLines={3}>
            {t(current.key as any, current.params)}
          </Text>
        </View>
        <Text style={[styles.ctaText, { color: theme.primary }]}>
          {t('insights_view_details')}
        </Text>
      </TouchableOpacity>

      {insights.length > 1 && (
        <View style={styles.navCol}>
          <TouchableOpacity
            testID="insight-prev-btn"
            disabled={!canGoUp}
            onPress={() => setActiveIndex((prev) => Math.max(0, Math.min(prev, insights.length - 1) - 1))}
            accessibilityRole="button"
            accessibilityLabel={t('insights_prev')}
            style={[
              styles.arrowBtn,
              {
                borderColor: theme.border,
                opacity: canGoUp ? 1 : 0.3,
              },
            ]}
          >
            <ChevronUpIcon size={12} color={theme.textSecondary} />
          </TouchableOpacity>

          <View style={styles.dotsCol}>
            {insights.map((ins, idx) => (
              <TouchableOpacity
                key={`${ins.id}-${idx}`}
                onPress={() => setActiveIndex(idx)}
                hitSlop={{ top: 4, bottom: 4, left: 6, right: 6 }}
                accessibilityRole="tab"
                accessibilityState={{ selected: idx === safeIndex }}
                style={[
                  styles.dot,
                  {
                    backgroundColor: idx === safeIndex ? theme.primary : theme.placeholder,
                    opacity: idx === safeIndex ? 1 : 0.45,
                    transform: [{ scale: idx === safeIndex ? 1.25 : 1 }],
                  },
                ]}
              />
            ))}
          </View>

          <TouchableOpacity
            testID="insight-next-btn"
            disabled={!canGoDown}
            onPress={() =>
              setActiveIndex((prev) =>
                Math.min(insights.length - 1, Math.min(prev, insights.length - 1) + 1)
              )
            }
            accessibilityRole="button"
            accessibilityLabel={t('insights_next')}
            style={[
              styles.arrowBtn,
              {
                borderColor: theme.border,
                opacity: canGoDown ? 1 : 0.3,
              },
            ]}
          >
            <ChevronDownIcon size={12} color={theme.textSecondary} />
          </TouchableOpacity>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 10,
    alignItems: 'center',
    gap: 10,
  },
  cardTouch: {
    flex: 1,
    minWidth: 0,
    alignItems: 'center',
    gap: 10,
  },
  iconWrap: {
    width: 32,
    height: 32,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  textCol: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  kicker: {
    fontSize: 10.5,
    fontWeight: '700',
    textTransform: 'uppercase',
  },
  message: {
    fontSize: 13,
    fontWeight: '500',
    lineHeight: 18,
  },
  ctaText: {
    fontSize: 12,
    fontWeight: '700',
    alignSelf: 'flex-end',
    lineHeight: 18,
  },
  navCol: {
    alignItems: 'center',
    gap: 4,
  },
  arrowBtn: {
    width: 24,
    height: 20,
    borderRadius: 6,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dotsCol: {
    alignItems: 'center',
    gap: 3,
    paddingVertical: 2,
  },
  dot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
});
