import Feather from '@expo/vector-icons/Feather';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useEffect, useState, type ComponentProps } from 'react';
import {
  Keyboard,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useHomeTabBarVisibility } from '@/features/home/tabBar/HomeTabBarVisibility';
import type { MainTabKey } from '@/features/home/tabBar/mainTabSelection';
import { useChatUnread } from '@/features/messages/providers/ChatProvider';
import { colors } from '@/ui/tokens/colors';
import { fontFamily } from '@/ui/tokens/typography';

type FeatherIconName = ComponentProps<typeof Feather>['name'];

type SideTabItem = {
  key: Exclude<MainTabKey, 'requests'>;
  label: string;
  /** Feather icon — omitted for trips (uses tilted airplane). */
  icon?: FeatherIconName;
};

/** Left of center + */
const LEFT_TABS: SideTabItem[] = [
  { key: 'home', label: 'Home', icon: 'home' },
  { key: 'trips', label: 'Trips' },
];

/** Right of center + */
const RIGHT_TABS: SideTabItem[] = [
  { key: 'messages', label: 'Messages', icon: 'message-square' },
  { key: 'profile', label: 'Profile', icon: 'user' },
];

/** Content row height inside the floating pill. */
export const HOME_TAB_BAR_CONTENT_HEIGHT = 58;

/** Subtle elevation of the center + button above the pill row. */
export const HOME_TAB_BAR_CENTER_LIFT = 8;

/**
 * Dynamic bottom scroll padding so the last item on any scrollable screen
 * clears the absolutely positioned floating HomeTabBar cleanly on every device.
 */
export function useHomeTabBarBottomInset(extra = 20): number {
  const insets = useSafeAreaInsets();
  return HOME_TAB_BAR_CONTENT_HEIGHT + 24 + Math.max(insets.bottom, 10) + extra;
}

type HomeTabBarProps = {
  activeTab?: string;
  onTabPress?: (tabKey: string) => void;
};

function TabIcon({
  tabKey,
  icon,
  tint,
  active,
  size,
}: {
  tabKey: string;
  icon?: FeatherIconName;
  tint: string;
  active: boolean;
  size: number;
}) {
  if (tabKey === 'trips') {
    return (
      <View style={styles.tripsIconTilt}>
        <Ionicons name={active ? 'airplane' : 'airplane-outline'} size={size} color={tint} />
      </View>
    );
  }

  return <Feather name={icon ?? 'circle'} size={size} color={tint} />;
}

function SideTab({
  tab,
  activeTab,
  onTabPress,
  compact,
}: {
  tab: SideTabItem;
  activeTab: string;
  onTabPress?: (tabKey: string) => void;
  compact: boolean;
}) {
  const isActive = tab.key === activeTab;
  const tint = isActive ? colors.forest : colors.muted;
  const unread = useChatUnread();
  const badgeCount = tab.key === 'messages' ? unread : 0;

  return (
    <Pressable
      accessibilityRole="tab"
      accessibilityState={{ selected: isActive }}
      accessibilityLabel={
        badgeCount > 0 ? `${tab.label}, ${badgeCount} unread messages` : tab.label
      }
      onPress={() => onTabPress?.(tab.key)}
      style={({ pressed }) => [styles.tabPressable, pressed && styles.tabPressed]}
    >
      <View style={[styles.tab, compact && styles.tabCompact, isActive && styles.tabActive]}>
        <View style={styles.iconWrap}>
          <TabIcon
            tabKey={tab.key}
            icon={tab.icon}
            tint={tint}
            active={isActive}
            size={compact ? 19 : 21}
          />
          {badgeCount > 0 ? (
            <View style={styles.badge} pointerEvents="none">
              <Text style={styles.badgeText}>{badgeCount > 99 ? '99+' : badgeCount}</Text>
            </View>
          ) : null}
        </View>
        <Text
          style={[
            styles.tabLabel,
            compact && styles.tabLabelCompact,
            { color: tint },
            isActive && styles.tabLabelActive,
          ]}
          numberOfLines={1}
        >
          {tab.label}
        </Text>
      </View>
    </Pressable>
  );
}

/**
 * Floating transparent-overlay bottom tab dock.
 * Outer container is `position: 'absolute'` with `backgroundColor: 'transparent'`
 * and `pointerEvents="box-none"` so content scrolls seamlessly behind/around the dock
 * with no opaque bottom shelf.
 */
export function HomeTabBar({ activeTab = 'home', onTabPress }: HomeTabBarProps) {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const { suppressed } = useHomeTabBarVisibility();
  const [keyboardOpen, setKeyboardOpen] = useState(false);

  const compact = width < 360;
  const bottomOffset = Math.max(insets.bottom, 10) + 4;
  const requestActive = activeTab === 'requests';

  useEffect(() => {
    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const showSub = Keyboard.addListener(showEvent, () => setKeyboardOpen(true));
    const hideSub = Keyboard.addListener(hideEvent, () => setKeyboardOpen(false));
    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, []);

  if (suppressed || keyboardOpen) {
    return null;
  }

  return (
    <View
      style={[
        styles.wrapper,
        {
          paddingBottom: bottomOffset,
          paddingHorizontal: compact ? 10 : 16,
        },
      ]}
      pointerEvents="box-none"
    >
      <View style={[styles.pill, compact && styles.pillCompact]} accessibilityRole="tablist">
        <View style={[styles.row, compact && styles.rowCompact]}>
          {LEFT_TABS.map((tab) => (
            <SideTab
              key={tab.key}
              tab={tab}
              activeTab={activeTab}
              onTabPress={onTabPress}
              compact={compact}
            />
          ))}

          <View style={[styles.centerSlot, compact && styles.centerSlotCompact]}>
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ selected: requestActive }}
              accessibilityLabel="New request"
              onPress={() => onTabPress?.('requests')}
              style={({ pressed }) => [
                styles.centerPressable,
                compact && styles.centerPressableCompact,
                pressed && styles.centerPressed,
              ]}
            >
              <View
                style={[
                  styles.centerButton,
                  compact && styles.centerButtonCompact,
                  requestActive && styles.centerButtonActive,
                ]}
              >
                <Feather name="plus" size={compact ? 21 : 23} color={colors.primaryForeground} />
              </View>
              <Text
                style={[
                  styles.centerLabel,
                  compact && styles.tabLabelCompact,
                  requestActive ? styles.centerLabelActive : styles.centerLabelIdle,
                ]}
                numberOfLines={1}
              >
                Request
              </Text>
            </Pressable>
          </View>

          {RIGHT_TABS.map((tab) => (
            <SideTab
              key={tab.key}
              tab={tab}
              activeTab={activeTab}
              onTabPress={onTabPress}
              compact={compact}
            />
          ))}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    backgroundColor: 'transparent',
    overflow: 'visible',
    zIndex: 20,
  },
  pill: {
    width: '100%',
    maxWidth: 420,
    borderRadius: 999,
    backgroundColor:
      Platform.OS === 'ios' ? 'rgba(250, 249, 246, 0.88)' : 'rgba(250, 249, 246, 0.94)',
    borderWidth: 1,
    borderColor: 'rgba(27, 41, 21, 0.09)',
    paddingHorizontal: 8,
    paddingVertical: 4,
    overflow: 'visible',
    shadowColor: '#1B2915',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.14,
    shadowRadius: 24,
    elevation: 12,
  },
  pillCompact: {
    paddingHorizontal: 6,
    paddingVertical: 3,
  },
  row: {
    height: HOME_TAB_BAR_CONTENT_HEIGHT,
    flexDirection: 'row',
    alignItems: 'center',
    overflow: 'visible',
  },
  rowCompact: {
    height: 54,
  },
  tabPressable: {
    flex: 1,
    minWidth: 0,
    paddingHorizontal: 2,
  },
  tabPressed: {
    opacity: 0.72,
    transform: [{ scale: 0.96 }],
  },
  tab: {
    height: 46,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
    paddingHorizontal: 6,
  },
  tabCompact: {
    height: 42,
    paddingHorizontal: 4,
  },
  iconWrap: {
    position: 'relative',
  },
  badge: {
    position: 'absolute',
    top: -5,
    left: 13,
    minWidth: 16,
    height: 16,
    paddingHorizontal: 4,
    borderRadius: 8,
    backgroundColor: colors.forest,
    borderWidth: 1,
    borderColor: colors.card,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: {
    fontFamily: fontFamily.manrope.semibold,
    fontSize: 9,
    lineHeight: 11,
    color: colors.primaryForeground,
    includeFontPadding: false,
  },
  tabActive: {
    backgroundColor: 'rgba(27, 41, 21, 0.08)',
  },
  tripsIconTilt: {
    transform: [{ rotate: '-45deg' }],
  },
  tabLabel: {
    fontFamily: fontFamily.manrope.medium,
    fontSize: 10,
    lineHeight: 12,
    letterSpacing: 0.1,
  },
  tabLabelCompact: {
    fontSize: 9.5,
    lineHeight: 11,
  },
  tabLabelActive: {
    fontFamily: fontFamily.manrope.semibold,
  },
  centerSlot: {
    width: 64,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'visible',
  },
  centerSlotCompact: {
    width: 56,
  },
  centerPressable: {
    alignItems: 'center',
    marginTop: -HOME_TAB_BAR_CENTER_LIFT,
    gap: 2,
  },
  centerPressableCompact: {
    marginTop: -6,
  },
  centerPressed: {
    opacity: 0.88,
    transform: [{ scale: 0.95 }],
  },
  centerButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.forest,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2.5,
    borderColor: '#FAF9F6',
    shadowColor: '#1B2915',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.2,
    shadowRadius: 8,
    elevation: 6,
  },
  centerButtonCompact: {
    width: 40,
    height: 40,
    borderRadius: 20,
  },
  centerButtonActive: {
    backgroundColor: colors.accent,
  },
  centerLabel: {
    fontSize: 10,
    lineHeight: 12,
    letterSpacing: 0.1,
  },
  centerLabelIdle: {
    fontFamily: fontFamily.manrope.medium,
    color: colors.muted,
  },
  centerLabelActive: {
    fontFamily: fontFamily.manrope.semibold,
    color: colors.forest,
  },
});
