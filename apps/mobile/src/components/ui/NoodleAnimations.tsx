import React, { useEffect, useId, useMemo, useState } from 'react';
import {
  Animated,
  Easing,
  Platform,
  Pressable,
  StyleProp,
  StyleSheet,
  Text,
  View,
  ViewProps,
  ViewStyle,
} from 'react-native';
import Svg, { Defs, LinearGradient, Path, Stop } from 'react-native-svg';

const isJestEnv =
  typeof process !== 'undefined' && Boolean(process.env?.JEST_WORKER_ID);

/**
 * Legacy helper kept for backward compatibility.
 * Layout transitions on Fabric / New Architecture should use `<ReanimatedLayoutBox>`.
 */
export function animateLayout(): void {
  // No-op: deprecated LayoutAnimation replaced by Reanimated LinearTransition in ReanimatedLayoutBox.
}

let reanimatedModule: typeof import('react-native-reanimated') | null = null;
if (!isJestEnv) {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    reanimatedModule = require('react-native-reanimated');
  } catch {
    reanimatedModule = null;
  }
}

export interface ReanimatedLayoutBoxProps extends ViewProps {
  duration?: number;
  children?: React.ReactNode;
}

/**
 * Smooth Fabric-safe layout transition container powered by `react-native-reanimated`
 * `LinearTransition`. Falls back to a plain `<View>` in Jest or unsupported runtimes.
 */
export function ReanimatedLayoutBox({
  duration = 220,
  children,
  style,
  ...rest
}: ReanimatedLayoutBoxProps) {
  const layoutTransition = useMemo(() => {
    if (isJestEnv || !reanimatedModule?.LinearTransition) return undefined;
    try {
      return reanimatedModule.LinearTransition.duration(duration);
    } catch {
      return undefined;
    }
  }, [duration]);

  if (isJestEnv || !reanimatedModule?.default?.View || !layoutTransition) {
    return (
      <View style={style} {...rest}>
        {children}
      </View>
    );
  }

  const ReanimatedView = reanimatedModule.default.View;
  return (
    <ReanimatedView layout={layoutTransition} style={style} {...rest}>
      {children}
    </ReanimatedView>
  );
}

export interface NoodleGradientButtonProps {
  label: string;
  onPress: () => void;
  icon?: React.ReactNode;
  size?: 'xs' | 'sm' | 'md';
  isRtl?: boolean;
  disabled?: boolean;
  fullWidth?: boolean;
  testID?: string;
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
}

function createLinearGradientStyle(cssGradient: string): ViewStyle {
  if (Platform.OS === 'web') {
    return { backgroundImage: cssGradient } as unknown as ViewStyle;
  }
  return { experimental_backgroundImage: cssGradient };
}

const NOODLE_CTA_GRADIENT_STYLE = createLinearGradientStyle(
  'linear-gradient(135deg, #5b48b6 0%, #a04977 48%, #d46337 100%)'
);

/**
 * Signature 135-degree Purple-Magenta-Orange Noodle CTA gradient button
 * matching `.manage-courses-trigger-btn` and `.btn-go-to-course` in the Extension.
 */
export function NoodleGradientButton({
  label,
  onPress,
  icon,
  size = 'sm',
  isRtl = false,
  disabled = false,
  fullWidth = false,
  testID,
  accessibilityLabel,
  style,
}: NoodleGradientButtonProps) {
  const scaleAnim = useState(() => new Animated.Value(1))[0];

  const handlePressIn = () => {
    if (disabled || isJestEnv) return;
    Animated.spring(scaleAnim, {
      toValue: 0.97,
      speed: 35,
      bounciness: 0,
      useNativeDriver: true,
    }).start();
  };

  const handlePressOut = () => {
    if (isJestEnv) return;
    Animated.spring(scaleAnim, {
      toValue: 1,
      speed: 28,
      bounciness: 4,
      useNativeDriver: true,
    }).start();
  };

  const rowDir = isRtl ? 'row-reverse' : 'row';
  const sizePadStyle =
    size === 'xs'
      ? styles.gradBtnXsPad
      : size === 'md'
        ? styles.gradBtnMdPad
        : styles.gradBtnSmPad;
  const textSize = size === 'xs' ? 11.5 : size === 'md' ? 14 : 12.5;

  return (
    <Animated.View
      style={[
        fullWidth && styles.fullWidth,
        { transform: [{ scale: scaleAnim }] },
        style,
      ]}
    >
      <Pressable
        testID={testID}
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel || label}
        disabled={disabled}
        onPress={onPress}
        onPressIn={handlePressIn}
        onPressOut={handlePressOut}
        style={[
          styles.gradBtnOuter,
          NOODLE_CTA_GRADIENT_STYLE,
          size === 'xs' && styles.gradBtnXsRadius,
          fullWidth && styles.fullWidth,
          { opacity: disabled ? 0.6 : 1 },
        ]}
      >
        <View
          style={[
            styles.gradBtnContent,
            sizePadStyle,
            fullWidth && styles.fullWidth,
            { flexDirection: rowDir },
          ]}
        >
          {icon}
          <Text
            style={[styles.gradBtnText, { fontSize: textSize }]}
            numberOfLines={1}
          >
            {label}
          </Text>
        </View>
      </Pressable>
    </Animated.View>
  );
}

const canUseReanimatedGlow =
  !isJestEnv &&
  Boolean(reanimatedModule?.default?.View) &&
  typeof reanimatedModule?.useSharedValue === 'function' &&
  typeof reanimatedModule?.useAnimatedStyle === 'function' &&
  typeof reanimatedModule?.withRepeat === 'function' &&
  typeof reanimatedModule?.withTiming === 'function' &&
  typeof reanimatedModule?.cancelAnimation === 'function' &&
  typeof reanimatedModule?.Easing?.linear === 'function';

function GlowBeamSvg({ rotSize, gradId }: { rotSize: number; gradId: string }) {
  const half = rotSize / 2;
  const radius = half;
  // ~144deg (~40% of full 360deg circle) comet-tail sector sweeping smoothly from transparent to #d46337
  const tailRad = (-144 * Math.PI) / 180;
  const tailX = half + radius * Math.cos(tailRad);
  const tailY = half + radius * Math.sin(tailRad);
  const headX = rotSize;
  const headY = half;
  const wedgePath = `M ${half} ${half} L ${tailX.toFixed(2)} ${tailY.toFixed(2)} A ${radius} ${radius} 0 0 1 ${headX.toFixed(2)} ${headY.toFixed(2)} Z`;

  return (
    <Svg width={rotSize} height={rotSize} viewBox={`0 0 ${rotSize} ${rotSize}`}>
      <Defs>
        <LinearGradient id={gradId} x1="10%" y1="20%" x2="100%" y2="52%">
          <Stop offset="0%" stopColor="#5b48b6" stopOpacity={0} />
          <Stop offset="28%" stopColor="#5b48b6" stopOpacity={0.72} />
          <Stop offset="66%" stopColor="#a04977" stopOpacity={0.95} />
          <Stop offset="95%" stopColor="#d46337" stopOpacity={1} />
          <Stop offset="100%" stopColor="#d46337" stopOpacity={0.35} />
        </LinearGradient>
      </Defs>
      <Path d={wedgePath} fill={`url(#${gradId})`} />
    </Svg>
  );
}

function ReanimatedGlowLayer({
  rotSize,
  gradId,
}: {
  rotSize: number;
  gradId: string;
}) {
  const reanimated = reanimatedModule!;
  const ReanimatedView = reanimated.default.View;
  const ReanimatedEasing = reanimated.Easing;
  const angle = reanimated.useSharedValue(0);

  useEffect(() => {
    angle.set(0);
    angle.set(
      reanimated.withRepeat(
        reanimated.withTiming(360, {
          duration: 4000,
          easing: ReanimatedEasing.linear,
        }),
        -1,
        false
      )
    );
    return () => {
      reanimated.cancelAnimation(angle);
    };
  }, [angle, reanimated, ReanimatedEasing]);

  const animatedStyle = reanimated.useAnimatedStyle(() => {
    'worklet';
    return {
      transform: [{ rotate: `${angle.value}deg` }],
    };
  });

  return (
    <ReanimatedView
      pointerEvents="none"
      style={[{ width: rotSize, height: rotSize }, animatedStyle]}
    >
      <GlowBeamSvg rotSize={rotSize} gradId={gradId} />
    </ReanimatedView>
  );
}

export interface ClosestTaskGlowWrapProps {
  active: boolean;
  borderRadius?: number;
  innerBackgroundColor?: string;
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

/**
 * UI-thread rotating gradient perimeter glow frame for the #1 main pending assignment,
 * matching `.queue-item.closest-task-glow` in the Extension with zero corner fading or layout flash.
 */
export function ClosestTaskGlowWrap({
  active,
  borderRadius = 12,
  innerBackgroundColor = '#ffffff',
  children,
  style,
  testID,
}: ClosestTaskGlowWrapProps) {
  const reactId = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const gradId = `closestGlowGrad_${reactId}`;
  const [boxSize, setBoxSize] = useState<{ w: number; h: number }>({
    w: 320,
    h: 96,
  });

  if (!active) {
    return style ? <View style={style}>{children}</View> : <>{children}</>;
  }

  const rotSize = Math.ceil(Math.hypot(boxSize.w, boxSize.h)) + 24;
  const innerRadius = Math.max(0, borderRadius - 1.5);

  return (
    <View
      testID={testID || 'closest-task-glow'}
      onLayout={(e) => {
        const w = Math.round(e.nativeEvent.layout.width);
        const h = Math.round(e.nativeEvent.layout.height);
        if (
          w > 0 &&
          h > 0 &&
          (Math.abs(boxSize.w - w) > 1 || Math.abs(boxSize.h - h) > 1)
        ) {
          setBoxSize({ w, h });
        }
      }}
      style={[styles.glowOuter, { borderRadius }, style]}
    >
      <View pointerEvents="none" style={styles.glowRotatorCenter}>
        {canUseReanimatedGlow ? (
          <ReanimatedGlowLayer rotSize={rotSize} gradId={gradId} />
        ) : (
          <View
            pointerEvents="none"
            style={{ width: rotSize, height: rotSize }}
          >
            <GlowBeamSvg rotSize={rotSize} gradId={gradId} />
          </View>
        )}
      </View>
      <View
        style={[
          styles.glowInnerMask,
          {
            borderRadius: innerRadius,
            backgroundColor: innerBackgroundColor,
          },
        ]}
      >
        {children}
      </View>
    </View>
  );
}

export interface SpinningIconProps {
  spinning: boolean;
  children: React.ReactNode;
}

/**
 * Continuous smooth 360-degree rotation animation for active Refresh/Sync icons.
 */
export function SpinningIcon({ spinning, children }: SpinningIconProps) {
  const [spinAnim] = useState(() => new Animated.Value(0));

  useEffect(() => {
    if (!spinning || isJestEnv) {
      spinAnim.setValue(0);
      return;
    }
    spinAnim.setValue(0);
    const loop = Animated.loop(
      Animated.timing(spinAnim, {
        toValue: 1,
        duration: 1000,
        easing: Easing.linear,
        useNativeDriver: true,
      })
    );
    loop.start();
    return () => loop.stop();
  }, [spinning, spinAnim]);

  const rotate = spinAnim.interpolate({
    inputRange: [0, 1],
    outputRange: ['0deg', '360deg'],
  });

  return (
    <Animated.View style={{ transform: [{ rotate }] }}>
      {children}
    </Animated.View>
  );
}

export interface AnimatedProgressBarProps {
  percent: number;
  color: string;
  trackColor: string;
  height?: number;
  isRtl?: boolean;
  gradientColors?: [string, string];
}

/**
 * Smoothly animated horizontal progress bar track & fill (animating from 0 on mount).
 */
export function AnimatedProgressBar({
  percent,
  color,
  trackColor,
  height = 8,
  isRtl = false,
  gradientColors,
}: AnimatedProgressBarProps) {
  const clamped = Math.max(0, Math.min(100, Number(percent) || 0));
  const [widthAnim] = useState(() => new Animated.Value(isJestEnv ? clamped : 0));

  useEffect(() => {
    if (isJestEnv) {
      widthAnim.setValue(clamped);
      return;
    }
    Animated.timing(widthAnim, {
      toValue: clamped,
      duration: 420,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: false,
    }).start();
  }, [clamped, widthAnim]);

  const widthInterpolated = widthAnim.interpolate({
    inputRange: [0, 100],
    outputRange: ['0%', '100%'],
  });
  const fillGradientStyle = useMemo(
    () =>
      gradientColors
        ? createLinearGradientStyle(
            `linear-gradient(${isRtl ? '270deg' : '90deg'}, ${gradientColors[0]} 0%, ${gradientColors[1]} 100%)`
          )
        : undefined,
    [gradientColors, isRtl]
  );

  return (
    <View
      style={[
        styles.progressTrack,
        {
          height,
          borderRadius: height / 2,
          backgroundColor: trackColor,
        },
      ]}
    >
      <Animated.View
        style={[
          styles.progressFill,
          {
            width: widthInterpolated,
            backgroundColor: gradientColors ? gradientColors[0] : color,
            borderRadius: height / 2,
            alignSelf: isRtl ? 'flex-end' : 'flex-start',
            overflow: 'hidden',
          },
          fillGradientStyle,
        ]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  fullWidth: {
    width: '100%',
  },
  gradBtnOuter: {
    position: 'relative',
    padding: 0,
    backgroundColor: '#a04977',
    borderRadius: 10,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.22)',
    shadowColor: '#5b48b6',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.28,
    shadowRadius: 6,
    elevation: 3,
  },
  gradBtnXsRadius: {
    borderRadius: 8,
  },
  gradBtnXsPad: {
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  gradBtnSmPad: {
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  gradBtnMdPad: {
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  gradBtnContent: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
  },
  gradBtnText: {
    color: '#ffffff',
    fontWeight: '700',
  },
  glowOuter: {
    position: 'relative',
    padding: 1.5,
    backgroundColor: 'rgba(160, 73, 119, 0.16)',
    overflow: 'hidden',
  },
  glowRotatorCenter: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  glowInnerMask: {
    width: '100%',
    overflow: 'hidden',
  },
  progressTrack: {
    width: '100%',
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
  },
});
