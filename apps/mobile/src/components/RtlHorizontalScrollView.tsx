import React, { useCallback, useEffect, useRef } from 'react';
import { ScrollView, ScrollViewProps } from 'react-native';
import { ScrollView as GestureScrollView } from 'react-native-gesture-handler';

const isJestEnv =
  typeof process !== 'undefined' && Boolean(process.env?.JEST_WORKER_ID);

export interface RtlHorizontalScrollViewProps extends ScrollViewProps {
  isRtl: boolean;
  children?: React.ReactNode;
}

/**
 * Horizontal ScrollView wrapper that handles RTL chip/tab rows cleanly on Android & iOS:
 * reverses flex direction and scrolls to the right start edge automatically on initial layout
 * and content size changes when `isRtl` is true.
 * Uses react-native-gesture-handler's ScrollView outside Jest so horizontal filter strips
 * natively retain gesture priority over parent horizontal tab pan gestures.
 */
export function RtlHorizontalScrollView({
  isRtl,
  contentContainerStyle,
  onContentSizeChange,
  showsHorizontalScrollIndicator = false,
  nestedScrollEnabled = true,
  children,
  ...rest
}: RtlHorizontalScrollViewProps) {
  const scrollRef = useRef<ScrollView | null>(null);
  const lastContentWidthRef = useRef<number>(0);

  useEffect(() => {
    if (isRtl) {
      scrollRef.current?.scrollToEnd({ animated: false });
    } else {
      scrollRef.current?.scrollTo({ x: 0, animated: false });
    }
  }, [isRtl]);

  const handleContentSizeChange = useCallback(
    (w: number, h: number) => {
      if (isRtl && w !== lastContentWidthRef.current) {
        lastContentWidthRef.current = w;
        scrollRef.current?.scrollToEnd({ animated: false });
      }
      onContentSizeChange?.(w, h);
    },
    [isRtl, onContentSizeChange]
  );

  const ScrollComponent =
    !isJestEnv && Boolean(GestureScrollView) ? GestureScrollView : ScrollView;

  return (
    <ScrollComponent
      ref={scrollRef}
      horizontal
      nestedScrollEnabled={nestedScrollEnabled}
      showsHorizontalScrollIndicator={showsHorizontalScrollIndicator}
      onContentSizeChange={handleContentSizeChange}
      contentContainerStyle={[
        {
          flexGrow: 1,
          flexDirection: isRtl ? 'row-reverse' : 'row',
        },
        contentContainerStyle,
      ]}
      {...rest}
    >
      {children}
    </ScrollComponent>
  );
}
