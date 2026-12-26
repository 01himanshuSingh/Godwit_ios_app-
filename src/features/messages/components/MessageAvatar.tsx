import { StyleSheet, Text, View } from 'react-native';

import { colors } from '@/ui/tokens/colors';
import { fontFamily } from '@/ui/tokens/typography';

type MessageAvatarProps = {
  initials: string;
  compact?: boolean;
};

export function MessageAvatar({ initials, compact = false }: MessageAvatarProps) {
  return (
    <View
      style={[styles.circle, compact && styles.circleCompact]}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <Text style={[styles.initials, compact && styles.initialsCompact]} numberOfLines={1}>
        {initials}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  circle: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: '#F7F6F4',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(27, 41, 21, 0.08)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  circleCompact: {
    width: 28,
    height: 28,
    borderRadius: 14,
  },
  initials: {
    fontFamily: fontFamily.manrope.semibold,
    fontSize: 11,
    letterSpacing: 0.4,
    color: colors.forest,
  },
  initialsCompact: {
    fontSize: 10,
  },
});
