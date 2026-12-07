import Feather from '@expo/vector-icons/Feather';
import Ionicons from '@expo/vector-icons/Ionicons';
import type { ComponentProps } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useHomeTabBarVisibility } from '@/features/home/tabBar/HomeTabBarVisibility';
import type { MainTabKey } from '@/features/home/tabBar/mainTabSelection';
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

/** Content row height above the home-indicator safe area. */
export const HOME_TAB_BAR_CONTENT_HEIGHT = 56;

/** How far the center + sits above the tab row (for layout clearance if needed). */
export const HOME_TAB_BAR_CENTER_LIFT = 18;

type HomeTabBarProps = {
  activeTab?: string;
  onTabPress?: (tabKey: string) => void;
};

function TabIcon({
  tabKey,
  icon,
  tint,
  active,
}: {
  tabKey: string;
  icon?: FeatherIconName;
  tint: string;
  active: boolean;
}) {
  if (tabKey === 'trips') {
    return (
      <View style={styles.tripsIconTilt}>
        <Ionicons name={active ? 'airplane' : 'airplane-outline'} size={22} color={tint} />
      </View>
    );
  }

  return <Feather name={icon ?? 'circle'} size={22} color={tint} />;
}

function SideTab({
  tab,
  activeTab,
  onTabPress,
}: {
  tab: SideTabItem;
  activeTab: string;
  onTabPress?: (tabKey: string) => void;
}) {
  const isActive = tab.key === activeTab;
  const tint = isActive ? colors.forest : colors.muted;

  return (
    <Pressable
      accessibilityRole="tab"
      accessibilityState={{ selected: isActive }}
      accessibilityLabel={tab.label}
      onPress={() => onTabPress?.(tab.key)}
      style={({ pressed }) => [styles.tabPressable, pressed && styles.tabPressed]}
    >
      <View style={styles.tab}>
        {isActive ? <View style={styles.activeTick} /> : null}
        <TabIcon tabKey={tab.key} icon={tab.icon} tint={tint} active={isActive} />
        <Text
          style={[styles.tabLabel, { color: tint }, isActive && styles.tabLabelActive]}
          numberOfLines={1}
        >
          {tab.label}
        </Text>
      </View>
    </Pressable>
  );
}

export function HomeTabBar({ activeTab = 'home', onTabPress }: HomeTabBarProps) {
  const insets = useSafeAreaInsets();
  const { suppressed } = useHomeTabBarVisibility();
  const bottomPad = Math.max(insets.bottom, 8);
  const requestActive = activeTab === 'requests';

  if (suppressed) {
    return null;
  }

  return (
    <View style={[styles.bar, { paddingBottom: bottomPad }]} accessibilityRole="tablist">
      <View style={styles.hairline} />
      <View style={styles.row}>
        {LEFT_TABS.map((tab) => (
          <SideTab key={tab.key} tab={tab} activeTab={activeTab} onTabPress={onTabPress} />
        ))}

        <View style={styles.centerSlot}>
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ selected: requestActive }}
            accessibilityLabel="New request"
            onPress={() => onTabPress?.('requests')}
            style={({ pressed }) => [styles.centerPressable, pressed && styles.centerPressed]}
          >
            <View style={[styles.centerButton, requestActive && styles.centerButtonActive]}>
              <Feather name="plus" size={26} color={colors.primaryForeground} />
            </View>
            <Text
              style={[
                styles.centerLabel,
                requestActive ? styles.centerLabelActive : styles.centerLabelIdle,
              ]}
              numberOfLines={1}
            >
              Request
            </Text>
          </Pressable>
        </View>

        {RIGHT_TABS.map((tab) => (
          <SideTab key={tab.key} tab={tab} activeTab={activeTab} onTabPress={onTabPress} />
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    width: '100%',
    backgroundColor: colors.card,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.headerBorder,
    overflow: 'visible',
    zIndex: 20,
  },
  hairline: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: StyleSheet.hairlineWidth,
    backgroundColor: colors.headerBorder,
  },
  row: {
    height: HOME_TAB_BAR_CONTENT_HEIGHT,
    flexDirection: 'row',
    alignItems: 'stretch',
    overflow: 'visible',
  },
  tabPressable: {
    flex: 1,
    minWidth: 0,
  },
  tabPressed: {
    opacity: 0.72,
  },
  tab: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
    paddingTop: 6,
    paddingBottom: 4,
  },
  activeTick: {
    position: 'absolute',
    top: 0,
    width: 28,
    height: 2,
    borderRadius: 1,
    backgroundColor: colors.forest,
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
  tabLabelActive: {
    fontFamily: fontFamily.manrope.semibold,
  },
  centerSlot: {
    width: 72,
    alignItems: 'center',
    justifyContent: 'flex-start',
    overflow: 'visible',
  },
  centerPressable: {
    alignItems: 'center',
    marginTop: -HOME_TAB_BAR_CENTER_LIFT,
    gap: 4,
  },
  centerPressed: {
    opacity: 0.88,
    transform: [{ scale: 0.96 }],
  },
  centerButton: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: colors.forest,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 3,
    borderColor: colors.card,
    shadowColor: '#1B2915',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.22,
    shadowRadius: 8,
    elevation: 6,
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
