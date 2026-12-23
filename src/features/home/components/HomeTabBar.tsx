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
      <View style={[styles.tab, isActive && styles.tabActive]}>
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
  const bottomOffset = Math.max(insets.bottom, 10) + 4;
  const requestActive = activeTab === 'requests';

  if (suppressed) {
    return null;
  }

  return (
    <View style={[styles.wrapper, { paddingBottom: bottomOffset }]} pointerEvents="box-none">
      <View style={styles.pill} accessibilityRole="tablist">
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
                <Feather name="plus" size={24} color={colors.primaryForeground} />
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
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    width: '100%',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingTop: 6,
    backgroundColor: 'transparent',
    overflow: 'visible',
    zIndex: 20,
  },
  pill: {
    width: '100%',
    maxWidth: 440,
    borderRadius: 999,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.headerBorder,
    paddingHorizontal: 8,
    paddingVertical: 4,
    overflow: 'visible',
    shadowColor: '#1B2915',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.12,
    shadowRadius: 20,
    elevation: 10,
  },
  row: {
    height: HOME_TAB_BAR_CONTENT_HEIGHT,
    flexDirection: 'row',
    alignItems: 'center',
    overflow: 'visible',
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
  tabActive: {
    backgroundColor: '#F1EDE4',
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
    width: 68,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'visible',
  },
  centerPressable: {
    alignItems: 'center',
    marginTop: -HOME_TAB_BAR_CENTER_LIFT + 4,
    gap: 3,
  },
  centerPressed: {
    opacity: 0.88,
    transform: [{ scale: 0.95 }],
  },
  centerButton: {
    width: 48,
    height: 48,
    borderRadius: 24,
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
