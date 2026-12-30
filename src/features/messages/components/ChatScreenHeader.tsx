import Feather from '@expo/vector-icons/Feather';
import { StyleSheet, Text, View } from 'react-native';

import { MessageAvatar } from '@/features/messages/components/MessageAvatar';
import { colors } from '@/ui/tokens/colors';
import { fontFamily } from '@/ui/tokens/typography';

type ChatScreenHeaderProps = {
  name: string;
  status: string;
  initials?: string;
  extraCount?: number;
  offline?: boolean;
  /** Safe-area top inset. Messages owns this bar after the global chrome is hidden. */
  topInset?: number;
};

/** Conversation bar for the Messages tab. */
export function ChatScreenHeader({
  name,
  status,
  initials,
  extraCount = 0,
  offline = false,
  topInset = 0,
}: ChatScreenHeaderProps) {
  return (
    <View style={[styles.bar, { paddingTop: topInset + 8 }]} accessibilityRole="header">
      <View style={styles.avatars}>
        <MessageAvatar initials={initials || 'G'} />
        {extraCount > 0 ? (
          <View style={styles.extra}>
            <Text style={styles.extraText}>+{extraCount > 9 ? '9' : extraCount}</Text>
          </View>
        ) : null}
      </View>

      <View style={styles.copy}>
        <Text style={styles.name} numberOfLines={1}>
          {name}
        </Text>
        <View style={styles.statusRow}>
          {offline ? <Feather name="wifi-off" size={11} color={colors.muted} /> : null}
          <Text style={styles.status} numberOfLines={1}>
            {status}
          </Text>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 56,
    paddingBottom: 10,
    paddingHorizontal: 16,
    backgroundColor: colors.background,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.headerBorder,
  },
  avatars: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  extra: {
    marginLeft: -8,
    minWidth: 22,
    height: 22,
    borderRadius: 11,
    paddingHorizontal: 5,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.sand,
    borderWidth: 1,
    borderColor: colors.background,
  },
  extraText: {
    fontFamily: fontFamily.manrope.semibold,
    fontSize: 9,
    color: colors.forest,
  },
  copy: {
    flex: 1,
    minWidth: 0,
    gap: 1,
  },
  name: {
    fontFamily: fontFamily.manrope.semibold,
    fontSize: 15,
    lineHeight: 19,
    color: colors.forest,
  },
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  status: {
    flex: 1,
    fontFamily: fontFamily.manrope.regular,
    fontSize: 11,
    lineHeight: 14,
    color: colors.muted,
  },
});
