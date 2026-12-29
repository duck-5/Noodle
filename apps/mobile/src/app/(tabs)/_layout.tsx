import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  Image,
  LayoutChangeEvent,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from 'react-native';
import { Href, usePathname, useRouter, withLayoutContext } from 'expo-router';
import {
  DefaultNavigatorOptions,
  NavigationAction,
  NavigationProp,
  ParamListBase,
  TabActionHelpers,
  TabActions,
  TabNavigationState,
  TabRouter,
  TabRouterOptions,
  useNavigationBuilder,
} from 'expo-router/react-navigation';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Reanimated, {
  cancelAnimation,
  Easing as ReanimatedEasing,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAppState } from '@/hooks/use-app-state';
import { usePreferences } from '@/hooks/use-preferences';
import { useResponsiveLayout } from '@/hooks/use-responsive-layout';
import { getPreference, setPreference } from '@/services/database';
import { GlobalSearchModal } from '@/components/GlobalSearchModal';
import {
  AssignmentsIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  CourseIcon,
  DashboardIcon,
  GradesIcon,
  LogoutIcon,
  RecordingsIcon,
  SearchIcon,
  SettingsIcon,
  StatsIcon,
  TourIcon,
} from '@/components/icons/NoodleIcons';
import { animateLayout } from '@/components/ui/NoodleAnimations';

const isJestEnv =
  typeof process !== 'undefined' && Boolean(process.env?.JEST_WORKER_ID);

type NavKey =
  | 'index'
  | 'courses'
  | 'assignments'
  | 'recordings'
  | 'grades'
  | 'statistics'
  | 'settings';
type NavHref =
  | '/'
  | '/courses'
  | '/assignments'
  | '/recordings'
  | '/grades'
  | '/statistics'
  | '/settings';
type NavLabelKey =
  | 'home'
  | 'courses'
  | 'assignments'
  | 'recordings'
  | 'grades'
  | 'statistics'
  | 'settings';

const ALL_NAV_ITEMS: {
  key: NavKey;
  href: NavHref;
  labelKey: NavLabelKey;
}[] = [
  { key: 'index', href: '/', labelKey: 'home' },
  { key: 'courses', href: '/courses', labelKey: 'courses' },
  { key: 'assignments', href: '/assignments', labelKey: 'assignments' },
  { key: 'recordings', href: '/recordings', labelKey: 'recordings' },
  { key: 'grades', href: '/grades', labelKey: 'grades' },
  { key: 'statistics', href: '/statistics', labelKey: 'statistics' },
  { key: 'settings', href: '/settings', labelKey: 'settings' },
];

const CANONICAL_ROUTE_ORDER: readonly string[] = ALL_NAV_ITEMS.map((item) => item.key);
const TAP_TRANSITION_MS = 240;
const EDGE_RUBBER_BAND_FACTOR = 0.25;
const SWIPE_DISTANCE_RATIO = 0.25;
const SWIPE_VELOCITY_THRESHOLD = 450;
const SWIPE_VELOCITY_MIN_DX = 12;

type SwipeableTabNavigationOptions = {
  title?: string;
  href?: Href | null;
};

type SwipeableTabNavigationEventMap = {
  tabPress: {
    data: undefined;
    canPreventDefault: true;
  };
};

interface MinimalTabRoute {
  key: string;
  name: string;
  params?: object;
}

interface MinimalTabState {
  key?: string;
  index: number;
  routes: readonly MinimalTabRoute[];
}

interface MinimalTabDescriptor {
  render: () => React.ReactNode;
}

interface MinimalTabNavigation {
  dispatch: (action: NavigationAction) => void;
  emit: (event: {
    type: 'tabPress';
    target?: string;
    canPreventDefault: true;
  }) => { defaultPrevented: boolean };
}

interface SwipeableTabsViewProps {
  state: MinimalTabState;
  descriptors: Record<string, MinimalTabDescriptor | undefined>;
  navigation?: MinimalTabNavigation;
}

function renderNavIcon(key: NavKey, color: string, size: number) {
  switch (key) {
    case 'index':
      return <DashboardIcon color={color} size={size} />;
    case 'courses':
      return <CourseIcon color={color} size={size} />;
    case 'assignments':
      return <AssignmentsIcon color={color} size={size} />;
    case 'recordings':
      return <RecordingsIcon color={color} size={size} />;
    case 'grades':
      return <GradesIcon color={color} size={size} />;
    case 'statistics':
      return <StatsIcon color={color} size={size} />;
    case 'settings':
      return <SettingsIcon color={color} size={size} />;
  }
}

function resolveRouteKeyFromPathname(pathname: string): NavKey {
  if (
    pathname === '/' ||
    pathname === '/index' ||
    pathname === '/(tabs)' ||
    pathname === '/(tabs)/index'
  ) {
    return 'index';
  }
  for (const item of ALL_NAV_ITEMS) {
    if (item.key === 'index') continue;
    if (
      pathname === `/${item.key}` ||
      pathname.startsWith(`/${item.key}/`) ||
      pathname === `/(tabs)/${item.key}`
    ) {
      return item.key;
    }
  }
  return 'index';
}

function SwipeableTabsView({
  state,
  descriptors,
  navigation,
}: SwipeableTabsViewProps) {
  const insets = useSafeAreaInsets();
  const { width: windowWidth } = useWindowDimensions();
  const router = useRouter();
  const { isLandscapeTablet } = useResponsiveLayout();
  const { theme, isRtl, t } = usePreferences();
  const { disconnectAccount, startTour, tourActive } = useAppState();
  const [globalSearchVisible, setGlobalSearchVisible] = useState(false);

  const navItems = useMemo(
    () =>
      isLandscapeTablet
        ? ALL_NAV_ITEMS.filter((item) => item.key !== 'courses')
        : ALL_NAV_ITEMS,
    [isLandscapeTablet]
  );

  const visibleRoutes = useMemo(() => {
    const filtered = state.routes.filter(
      (route) => !(isLandscapeTablet && route.name === 'courses')
    );
    return [...filtered].sort((a, b) => {
      const ia = CANONICAL_ROUTE_ORDER.indexOf(a.name);
      const ib = CANONICAL_ROUTE_ORDER.indexOf(b.name);
      return (ia === -1 ? 999 : ia) - (ib === -1 ? 999 : ib);
    });
  }, [state.routes, isLandscapeTablet]);

  // Visual left-to-right page order: reversed in RTL so visualIndex * viewportWidth
  // maps deterministically to flexDirection: 'row' in both LTR and RTL.
  const orderedRoutes = useMemo(
    () => (isRtl ? [...visibleRoutes].reverse() : visibleRoutes),
    [visibleRoutes, isRtl]
  );

  const focusedRoute = state.routes[state.index];
  const activeRouteName = (focusedRoute?.name as NavKey | undefined) ?? 'index';

  const activeVisualIndex = useMemo(() => {
    const idx = orderedRoutes.findIndex((route) => route.name === activeRouteName);
    if (idx >= 0) return idx;
    const homeIdx = orderedRoutes.findIndex((route) => route.name === 'index');
    return homeIdx >= 0 ? homeIdx : 0;
  }, [orderedRoutes, activeRouteName]);

  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
    try {
      return getPreference('sidebar_collapsed') === 'true';
    } catch {
      return false;
    }
  });
  const [disconnecting, setDisconnecting] = useState<boolean>(false);
  const [containerWidth, setContainerWidth] = useState<number>(0);

  const toggleSidebar = useCallback(() => {
    animateLayout();
    setSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        setPreference('sidebar_collapsed', next ? 'true' : 'false');
      } catch {
        // Ignore persistence errors in restricted environments
      }
      return next;
    });
  }, []);

  const navigateByRouter = useCallback(
    (href: NavHref) => {
      const navRouter = router as {
        navigate?: (target: string) => void;
        replace: (target: string) => void;
      };
      if (typeof navRouter.navigate === 'function') {
        navRouter.navigate(href);
      } else {
        navRouter.replace(href);
      }
    },
    [router]
  );

  const handleSelectTab = useCallback(
    (key: NavKey, href: NavHref) => {
      if (navigation) {
        const targetRoute = state.routes.find((route) => route.name === key);
        if (targetRoute) {
          const event = navigation.emit({
            type: 'tabPress',
            target: targetRoute.key,
            canPreventDefault: true,
          });
          if (!event.defaultPrevented && focusedRoute?.key !== targetRoute.key) {
            navigation.dispatch({
              ...TabActions.jumpTo(targetRoute.name, targetRoute.params),
              target: state.key,
            });
          }
          return;
        }
      }
      navigateByRouter(href);
    },
    [navigation, state.routes, state.key, focusedRoute?.key, navigateByRouter]
  );

  // Redirect away from Courses when rotating into landscape tablet (where Courses is embedded on Home)
  useEffect(() => {
    if (isLandscapeTablet && activeRouteName === 'courses') {
      handleSelectTab('index', '/');
    }
  }, [isLandscapeTablet, activeRouteName, handleSelectTab]);

  const bottomPadding = Math.max(8, insets.bottom);
  const sidebarWidth =
    (sidebarCollapsed ? 68 : 220) + (isRtl ? insets.right : insets.left);
  const rowDir = isRtl ? 'row-reverse' : 'row';
  const showChevronRight = isRtl ? !sidebarCollapsed : sidebarCollapsed;

  const fallbackViewportWidth = Math.max(
    240,
    Math.round(windowWidth - (isLandscapeTablet ? sidebarWidth : 0))
  );
  const viewportWidth =
    containerWidth > 0 ? containerWidth : fallbackViewportWidth;

  const handleViewportLayout = useCallback((e: LayoutChangeEvent) => {
    const measured = Math.round(e.nativeEvent.layout.width);
    if (measured > 0) {
      setContainerWidth((prev) =>
        Math.abs(prev - measured) > 1 ? measured : prev
      );
    }
  }, []);

  // Reanimated UI-thread shared state for 1:1 finger tracking
  // (uses .get()/.set() for full React Compiler compatibility)
  const translateX = useSharedValue(-activeVisualIndex * viewportWidth);
  const dragStartX = useSharedValue(-activeVisualIndex * viewportWidth);
  const viewportWidthSV = useSharedValue(viewportWidth);
  const activeVisualIndexSV = useSharedValue(activeVisualIndex);
  const routeCountSV = useSharedValue(orderedRoutes.length);
  const orderedRouteNamesSV = useSharedValue<string[]>(
    orderedRoutes.map((route) => route.name)
  );
  const swipeCommittedRouteSV = useSharedValue<string | null>(null);

  const prevLayoutRef = useRef({
    viewportWidth,
    isRtl,
    routeCount: orderedRoutes.length,
    mounted: false,
  });

  useEffect(() => {
    viewportWidthSV.set(viewportWidth);
    activeVisualIndexSV.set(activeVisualIndex);
    routeCountSV.set(orderedRoutes.length);
    orderedRouteNamesSV.set(orderedRoutes.map((route) => route.name));

    const targetX = -activeVisualIndex * viewportWidth;
    const prev = prevLayoutRef.current;
    const geometryChanged =
      !prev.mounted ||
      prev.viewportWidth !== viewportWidth ||
      prev.isRtl !== isRtl ||
      prev.routeCount !== orderedRoutes.length;

    prevLayoutRef.current = {
      viewportWidth,
      isRtl,
      routeCount: orderedRoutes.length,
      mounted: true,
    };

    if (geometryChanged) {
      swipeCommittedRouteSV.set(null);
      cancelAnimation(translateX);
      translateX.set(targetX);
      return;
    }

    // If this tab change came from an interactive swipe, let the velocity-inherited
    // spring animation finish undisturbed instead of replacing it with withTiming.
    if (swipeCommittedRouteSV.get() === activeRouteName) {
      swipeCommittedRouteSV.set(null);
      return;
    }
    swipeCommittedRouteSV.set(null);

    if (isJestEnv) {
      translateX.set(targetX);
    } else {
      translateX.set(
        withTiming(targetX, {
          duration: TAP_TRANSITION_MS,
          easing: ReanimatedEasing.out(ReanimatedEasing.cubic),
        })
      );
    }
  }, [
    activeRouteName,
    activeVisualIndex,
    activeVisualIndexSV,
    isRtl,
    orderedRouteNamesSV,
    orderedRoutes,
    routeCountSV,
    swipeCommittedRouteSV,
    translateX,
    viewportWidth,
    viewportWidthSV,
  ]);

  const commitTabByName = useCallback(
    (targetRouteName: string) => {
      if (navigation) {
        const targetRoute = state.routes.find(
          (route) => route.name === targetRouteName
        );
        if (targetRoute) {
          navigation.dispatch({
            ...TabActions.jumpTo(targetRoute.name, targetRoute.params),
            target: state.key,
          });
          return;
        }
      }
      const navItem = ALL_NAV_ITEMS.find((item) => item.key === targetRouteName);
      if (navItem) {
        navigateByRouter(navItem.href);
      }
    },
    [navigation, state.routes, state.key, navigateByRouter]
  );

  const hasGestureHandler =
    Boolean(GestureDetector) &&
    Boolean(Gesture) &&
    typeof Gesture.Pan === 'function';

  const panGesture = useMemo(() => {
    if (!hasGestureHandler) return null;
    return Gesture.Pan()
      .enabled(!tourActive && orderedRoutes.length > 1)
      .activeOffsetX([-12, 12])
      .failOffsetY([-10, 10])
      .onStart(() => {
        'worklet';
        cancelAnimation(translateX);
        dragStartX.set(translateX.get());
      })
      .onUpdate((e) => {
        'worklet';
        const w = viewportWidthSV.get();
        const maxIdx = routeCountSV.get() - 1;
        if (w <= 0 || maxIdx <= 0) return;

        const minX = -maxIdx * w;
        const rawX = dragStartX.get() + e.translationX;
        if (rawX > 0) {
          translateX.set(rawX * EDGE_RUBBER_BAND_FACTOR);
        } else if (rawX < minX) {
          translateX.set(minX + (rawX - minX) * EDGE_RUBBER_BAND_FACTOR);
        } else {
          translateX.set(rawX);
        }
      })
      .onEnd((e, success) => {
        'worklet';
        const w = viewportWidthSV.get();
        const maxIdx = routeCountSV.get() - 1;
        if (w <= 0 || maxIdx <= 0) return;

        const currentIdx = activeVisualIndexSV.get();
        let targetIdx = currentIdx;

        if (success) {
          const dx = e.translationX;
          const vx = e.velocityX;
          const passedVelocity =
            Math.abs(vx) > SWIPE_VELOCITY_THRESHOLD &&
            Math.abs(dx) > SWIPE_VELOCITY_MIN_DX;
          const passedDistance = Math.abs(dx) > w * SWIPE_DISTANCE_RATIO;

          if (passedVelocity) {
            if (vx < 0 && dx < 0) {
              targetIdx = Math.min(maxIdx, currentIdx + 1);
            } else if (vx > 0 && dx > 0) {
              targetIdx = Math.max(0, currentIdx - 1);
            }
          } else if (passedDistance) {
            if (dx < 0) {
              targetIdx = Math.min(maxIdx, currentIdx + 1);
            } else if (dx > 0) {
              targetIdx = Math.max(0, currentIdx - 1);
            }
          }
        }

        translateX.set(
          withSpring(-targetIdx * w, {
            velocity: e.velocityX,
            damping: 26,
            stiffness: 280,
            overshootClamping: true,
          })
        );

        const routeNames = orderedRouteNamesSV.get();
        const targetName = routeNames[targetIdx];
        if (targetIdx !== currentIdx && targetName) {
          activeVisualIndexSV.set(targetIdx);
          swipeCommittedRouteSV.set(targetName);
          scheduleOnRN(commitTabByName, targetName);
        }
      });
  }, [
    activeVisualIndexSV,
    commitTabByName,
    dragStartX,
    hasGestureHandler,
    orderedRouteNamesSV,
    orderedRoutes.length,
    routeCountSV,
    swipeCommittedRouteSV,
    tourActive,
    translateX,
    viewportWidthSV,
  ]);

  const trackAnimatedStyle = useAnimatedStyle(() => {
    'worklet';
    return {
      transform: [{ translateX: translateX.get() }],
    };
  });

  const handleTakeTour = useCallback(() => {
    if (activeRouteName !== 'index') {
      handleSelectTab('index', '/');
    }
    startTour();
  }, [activeRouteName, handleSelectTab, startTour]);

  const performDisconnect = useCallback(async () => {
    setDisconnecting(true);
    try {
      await disconnectAccount();
      router.replace('/onboarding' as Href);
    } finally {
      setDisconnecting(false);
    }
  }, [disconnectAccount, router]);

  const handleDisconnectPress = useCallback(() => {
    if (Platform.OS === 'web') {
      const confirmed =
        typeof window !== 'undefined' && typeof window.confirm === 'function'
          ? window.confirm(
              `${t('disconnect_confirm_title')}\n\n${t('disconnect_confirm_desc')}`
            )
          : true;
      if (confirmed) {
        performDisconnect().catch(() => {});
      }
      return;
    }
    Alert.alert(t('disconnect_confirm_title'), t('disconnect_confirm_desc'), [
      { text: t('cancel'), style: 'cancel' },
      {
        text: t('disconnect_account'),
        style: 'destructive',
        onPress: () => {
          performDisconnect().catch(() => {});
        },
      },
    ]);
  }, [performDisconnect, t]);

  return (
    <View
      style={[
        styles.shell,
        {
          flexDirection: isLandscapeTablet ? rowDir : 'column',
          backgroundColor: theme.background,
        },
      ]}
    >
      {isLandscapeTablet && (
        <View
          testID="tablet-sidebar"
          style={[
            styles.sidebar,
            {
              width: sidebarWidth,
              backgroundColor: theme.backgroundElement,
              borderColor: theme.border,
              borderRightWidth: isRtl ? 0 : 1,
              borderLeftWidth: isRtl ? 1 : 0,
              paddingTop: Math.max(12, insets.top),
              paddingBottom: Math.max(12, insets.bottom),
              paddingLeft: isRtl ? 8 : Math.max(10, insets.left),
              paddingRight: isRtl ? Math.max(10, insets.right) : 8,
            },
          ]}
        >
          {/* Sidebar Brand Header */}
          <View
            style={[
              styles.sidebarHeader,
              {
                flexDirection: rowDir,
                justifyContent: sidebarCollapsed ? 'center' : 'flex-start',
                borderBottomColor: theme.border,
              },
            ]}
          >
            <View
              style={[
                styles.brandRow,
                {
                  flexDirection: rowDir,
                  justifyContent: sidebarCollapsed ? 'center' : 'flex-start',
                },
              ]}
            >
              <Image
                source={require('@/assets/logo.png')}
                style={styles.brandLogo}
                resizeMode="contain"
              />
              {!sidebarCollapsed && (
                <Text
                  style={[styles.brandTitle, { color: theme.text }]}
                  numberOfLines={1}
                >
                  Noodle
                </Text>
              )}
            </View>
          </View>

          {/* Navigation Items */}
          <ScrollView
            style={styles.sidebarNavScroll}
            contentContainerStyle={styles.sidebarNavContent}
            showsVerticalScrollIndicator={false}
          >
            {navItems.map((item) => {
              const active = activeRouteName === item.key;
              const color = active ? theme.primary : theme.textSecondary;
              return (
                <TouchableOpacity
                  key={item.key}
                  testID={`sidebar-nav-${item.key}`}
                  onPress={() => handleSelectTab(item.key, item.href)}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: active }}
                  accessibilityLabel={t(item.labelKey)}
                  style={[
                    styles.navItem,
                    {
                      flexDirection: rowDir,
                      justifyContent: sidebarCollapsed ? 'center' : 'flex-start',
                      backgroundColor: active ? `${theme.primary}18` : 'transparent',
                      borderColor: active ? `${theme.primary}44` : 'transparent',
                    },
                  ]}
                >
                  {renderNavIcon(item.key, color, 20)}
                  {!sidebarCollapsed && (
                    <Text
                      style={[
                        styles.navLabel,
                        {
                          color: active ? theme.primary : theme.text,
                          fontWeight: active ? '800' : '600',
                          textAlign: isRtl ? 'right' : 'left',
                        },
                      ]}
                      numberOfLines={1}
                    >
                      {t(item.labelKey)}
                    </Text>
                  )}
                </TouchableOpacity>
              );
            })}
          </ScrollView>

          {/* Sidebar Footer: Collapse Toggle, Take Tour & Disconnect */}
          <View style={[styles.sidebarFooter, { borderTopColor: theme.border }]}>
            <TouchableOpacity
              testID="sidebar-toggle-btn"
              onPress={toggleSidebar}
              accessibilityRole="button"
              accessibilityLabel={
                sidebarCollapsed ? t('sidebar_expand') : t('sidebar_collapse')
              }
              style={[
                styles.footerBtn,
                {
                  flexDirection: rowDir,
                  justifyContent: sidebarCollapsed ? 'center' : 'flex-start',
                },
              ]}
            >
              {showChevronRight ? (
                <ChevronRightIcon size={18} color={theme.textSecondary} />
              ) : (
                <ChevronLeftIcon size={18} color={theme.textSecondary} />
              )}
              {!sidebarCollapsed && (
                <Text
                  style={[
                    styles.footerBtnText,
                    { color: theme.text, textAlign: isRtl ? 'right' : 'left' },
                  ]}
                  numberOfLines={1}
                >
                  {t('sidebar_collapse')}
                </Text>
              )}
            </TouchableOpacity>

            <TouchableOpacity
              testID="sidebar-search-btn"
              onPress={() => setGlobalSearchVisible(true)}
              accessibilityRole="button"
              accessibilityLabel={t('global_search_title')}
              style={[
                styles.footerBtn,
                {
                  flexDirection: rowDir,
                  justifyContent: sidebarCollapsed ? 'center' : 'flex-start',
                },
              ]}
            >
              <SearchIcon size={18} color={theme.primary} />
              {!sidebarCollapsed && (
                <Text
                  style={[
                    styles.footerBtnText,
                    { color: theme.text, textAlign: isRtl ? 'right' : 'left' },
                  ]}
                  numberOfLines={1}
                >
                  {t('global_search_title')}
                </Text>
              )}
            </TouchableOpacity>

            <TouchableOpacity
              testID="sidebar-tour-btn"
              onPress={handleTakeTour}
              accessibilityRole="button"
              accessibilityLabel={t('take_tour_btn')}
              style={[
                styles.footerBtn,
                {
                  flexDirection: rowDir,
                  justifyContent: sidebarCollapsed ? 'center' : 'flex-start',
                },
              ]}
            >
              <TourIcon size={18} color={theme.primary} />
              {!sidebarCollapsed && (
                <Text
                  style={[
                    styles.footerBtnText,
                    { color: theme.text, textAlign: isRtl ? 'right' : 'left' },
                  ]}
                  numberOfLines={1}
                >
                  {t('take_tour_btn')}
                </Text>
              )}
            </TouchableOpacity>

            <TouchableOpacity
              testID="sidebar-disconnect-btn"
              onPress={handleDisconnectPress}
              disabled={disconnecting}
              accessibilityRole="button"
              accessibilityLabel={t('disconnect_account')}
              style={[
                styles.footerBtn,
                {
                  flexDirection: rowDir,
                  justifyContent: sidebarCollapsed ? 'center' : 'flex-start',
                  opacity: disconnecting ? 0.6 : 1,
                },
              ]}
            >
              <LogoutIcon size={18} color={theme.danger} />
              {!sidebarCollapsed && (
                <Text
                  style={[
                    styles.footerBtnText,
                    { color: theme.danger, textAlign: isRtl ? 'right' : 'left' },
                  ]}
                  numberOfLines={1}
                >
                  {t('disconnect_account')}
                </Text>
              )}
            </TouchableOpacity>
          </View>
        </View>
      )}

      <View
        testID={isLandscapeTablet ? 'tabs-no-bottom-bar' : 'tabs-with-bottom-bar'}
        style={styles.mainColumn}
      >
        {/* 1:1 UI-Thread Swipeable Viewport — bottom tab bar is outside so it stays anchored */}
        {(() => {
          const viewport = (
            <View
              testID="tabs-swipe-container"
              onLayout={handleViewportLayout}
              style={styles.viewport}
            >
              <Reanimated.View
                style={[
                  styles.track,
                  { width: orderedRoutes.length * viewportWidth },
                  trackAnimatedStyle,
                ]}
              >
                {orderedRoutes.map((route) => {
                  const descriptor = descriptors[route.key];
                  return (
                    <View
                      key={route.key}
                      style={[
                        styles.pagePane,
                        {
                          width: viewportWidth,
                          backgroundColor: theme.background,
                        },
                      ]}
                    >
                      {descriptor ? descriptor.render() : null}
                    </View>
                  );
                })}
              </Reanimated.View>
            </View>
          );

          return hasGestureHandler && panGesture ? (
            <GestureDetector gesture={panGesture}>{viewport}</GestureDetector>
          ) : (
            viewport
          );
        })()}

        {/* Anchored Bottom Tab Bar (phones & portrait tablets) */}
        {!isLandscapeTablet && (
          <View
            testID="bottom-tab-bar"
            style={[
              styles.bottomTabBar,
              {
                backgroundColor: theme.backgroundElement,
                borderTopColor: theme.border,
                paddingBottom: bottomPadding,
                height: 58 + bottomPadding,
                flexDirection: rowDir,
              },
            ]}
          >
            {navItems.map((item) => {
              const active = activeRouteName === item.key;
              const color = active ? theme.primary : theme.textSecondary;
              return (
                <TouchableOpacity
                  key={item.key}
                  testID={`bottom-tab-${item.key}`}
                  onPress={() => handleSelectTab(item.key, item.href)}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: active }}
                  accessibilityLabel={t(item.labelKey)}
                  style={styles.bottomTabItem}
                  activeOpacity={0.7}
                >
                  {renderNavIcon(item.key, color, 20)}
                  <Text
                    style={[styles.bottomTabLabel, { color }]}
                    numberOfLines={1}
                  >
                    {t(item.labelKey)}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
        )}
        {(isLandscapeTablet || globalSearchVisible) && (
          <GlobalSearchModal
            visible={globalSearchVisible}
            onClose={() => setGlobalSearchVisible(false)}
          />
        )}
      </View>
    </View>
  );
}

type SwipeableTabNavigatorProps = DefaultNavigatorOptions<
  ParamListBase,
  string | undefined,
  TabNavigationState<ParamListBase>,
  SwipeableTabNavigationOptions,
  SwipeableTabNavigationEventMap,
  NavigationProp<ParamListBase>
> &
  TabRouterOptions;

function SwipeableTabNavigator({
  id,
  initialRouteName,
  backBehavior,
  children,
  screenListeners,
  screenOptions,
  screenLayout,
}: SwipeableTabNavigatorProps) {
  const { state, descriptors, navigation, NavigationContent } = useNavigationBuilder<
    TabNavigationState<ParamListBase>,
    TabRouterOptions,
    TabActionHelpers<ParamListBase>,
    SwipeableTabNavigationOptions,
    SwipeableTabNavigationEventMap
  >(TabRouter, {
    id,
    initialRouteName,
    backBehavior,
    children,
    screenListeners,
    screenOptions,
    screenLayout,
  });

  return (
    <NavigationContent>
      <SwipeableTabsView
        state={state}
        descriptors={descriptors}
        navigation={navigation}
      />
    </NavigationContent>
  );
}

const SwipeableTabs =
  typeof withLayoutContext === 'function'
    ? withLayoutContext<
        SwipeableTabNavigationOptions,
        typeof SwipeableTabNavigator,
        TabNavigationState<ParamListBase>,
        SwipeableTabNavigationEventMap
      >(SwipeableTabNavigator)
    : null;

function FallbackSwipeableTabs() {
  const pathname = usePathname() || '/';
  const activeKey = resolveRouteKeyFromPathname(pathname);

  const syntheticState = useMemo<MinimalTabState>(() => {
    const routes: MinimalTabRoute[] = ALL_NAV_ITEMS.map((item) => ({
      key: item.key,
      name: item.key,
    }));
    const index = Math.max(
      0,
      routes.findIndex((route) => route.name === activeKey)
    );
    return {
      key: 'fallback-tabs',
      index,
      routes,
    };
  }, [activeKey]);

  const syntheticDescriptors = useMemo<Record<string, MinimalTabDescriptor>>(() => {
    const map: Record<string, MinimalTabDescriptor> = {};
    for (const item of ALL_NAV_ITEMS) {
      map[item.key] = {
        render: () => <View testID={`tab-screen-${item.key}`} />,
      };
    }
    return map;
  }, []);

  return (
    <SwipeableTabsView
      state={syntheticState}
      descriptors={syntheticDescriptors}
    />
  );
}

export default function TabsLayout() {
  const { t } = usePreferences();
  const { isLandscapeTablet } = useResponsiveLayout();

  if (!SwipeableTabs) {
    return <FallbackSwipeableTabs />;
  }

  return (
    <SwipeableTabs>
      <SwipeableTabs.Screen name="index" options={{ title: t('home') }} />
      <SwipeableTabs.Screen
        name="courses"
        options={{
          title: t('courses'),
          href: isLandscapeTablet ? null : undefined,
        }}
      />
      <SwipeableTabs.Screen
        name="assignments"
        options={{ title: t('assignments') }}
      />
      <SwipeableTabs.Screen
        name="recordings"
        options={{ title: t('recordings') }}
      />
      <SwipeableTabs.Screen name="grades" options={{ title: t('grades') }} />
      <SwipeableTabs.Screen
        name="statistics"
        options={{ title: t('statistics') }}
      />
      <SwipeableTabs.Screen
        name="settings"
        options={{ title: t('settings') }}
      />
    </SwipeableTabs>
  );
}

const styles = StyleSheet.create({
  shell: {
    flex: 1,
  },
  mainColumn: {
    flex: 1,
    minWidth: 0,
  },
  viewport: {
    flex: 1,
    overflow: 'hidden',
    direction: 'ltr',
  },
  track: {
    flex: 1,
    flexDirection: 'row',
    direction: 'ltr',
  },
  pagePane: {
    height: '100%',
    overflow: 'hidden',
  },
  bottomTabBar: {
    borderTopWidth: 1,
    paddingTop: 6,
    alignItems: 'stretch',
  },
  bottomTabItem: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 0,
    gap: 3,
  },
  bottomTabLabel: {
    fontSize: 9.5,
    fontWeight: '700',
    textAlign: 'center',
  },
  sidebar: {
    justifyContent: 'space-between',
  },
  sidebarHeader: {
    alignItems: 'center',
    paddingBottom: 12,
    marginBottom: 8,
    borderBottomWidth: 1,
    minHeight: 44,
    gap: 8,
  },
  brandRow: {
    alignItems: 'center',
    gap: 8,
    flex: 1,
    minWidth: 0,
  },
  brandLogo: {
    width: 28,
    height: 28,
    borderRadius: 6,
  },
  brandTitle: {
    fontSize: 17,
    fontWeight: '800',
  },
  sidebarNavScroll: {
    flex: 1,
  },
  sidebarNavContent: {
    gap: 6,
    paddingVertical: 4,
  },
  navItem: {
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 11,
    borderRadius: 10,
    borderWidth: 1,
  },
  navLabel: {
    fontSize: 14,
    flex: 1,
  },
  sidebarFooter: {
    borderTopWidth: 1,
    paddingTop: 10,
    gap: 6,
  },
  footerBtn: {
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 8,
  },
  footerBtnText: {
    fontSize: 13,
    fontWeight: '700',
    flex: 1,
  },
});
