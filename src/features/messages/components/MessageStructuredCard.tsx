import Feather from '@expo/vector-icons/Feather';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import type { MessageStructuredCardData } from '@/features/messages/schemas/messageTypes';
import { colors } from '@/ui/tokens/colors';
import { fontFamily } from '@/ui/tokens/typography';

type MessageStructuredCardProps = {
  card: MessageStructuredCardData;
  onPressAction?: (card: MessageStructuredCardData) => void;
};

export function MessageStructuredCard({ card, onPressAction }: MessageStructuredCardProps) {
  const iconName = card.kind === 'invoice' ? 'file-text' : 'bookmark';

  return (
    <View style={styles.card}>
      <View style={styles.eyebrowRow}>
        <View style={styles.eyebrowIconBox}>
          <Feather name={iconName} size={12} color={colors.muted} />
        </View>
        <Text style={styles.eyebrowText}>{card.eyebrow}</Text>
      </View>

      <View style={styles.headingBlock}>
        <Text style={styles.title}>{card.title}</Text>
        {card.subtitle ? <Text style={styles.subtitle}>{card.subtitle}</Text> : null}
      </View>

      <View style={styles.rowsBlock}>
        {card.rows.map((row) => (
          <View key={row.label} style={styles.detailRow}>
            <Text style={styles.detailLabel}>{row.label}</Text>
            <Text style={styles.detailValue} numberOfLines={1}>
              {row.value}
            </Text>
          </View>
        ))}
      </View>

      {card.actionLabel ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${card.actionLabel} for ${card.title}`}
          onPress={() => onPressAction?.(card)}
          hitSlop={6}
          style={({ pressed }) => [styles.actionRow, pressed && styles.actionRowPressed]}
        >
          <Text style={styles.actionLabel}>{card.actionLabel}</Text>
          <Feather name="chevron-right" size={14} color={colors.forest} />
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: '#F7F6F4',
    borderRadius: 16,
    paddingHorizontal: 16,
    paddingVertical: 15,
    gap: 12,
    shadowColor: '#1B2915',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.04,
    shadowRadius: 8,
    elevation: 1,
  },
  eyebrowRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  eyebrowIconBox: {
    width: 20,
    height: 20,
    borderRadius: 5,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  eyebrowText: {
    fontFamily: fontFamily.manrope.semibold,
    fontSize: 10.5,
    letterSpacing: 1.5,
    color: colors.muted,
    textTransform: 'uppercase',
  },
  headingBlock: {
    gap: 3,
  },
  title: {
    fontFamily: fontFamily.manrope.semibold,
    fontSize: 15.5,
    lineHeight: 21,
    color: colors.forest,
  },
  subtitle: {
    fontFamily: fontFamily.manrope.regular,
    fontSize: 12.5,
    lineHeight: 17,
    color: colors.muted,
  },
  rowsBlock: {
    gap: 7,
    paddingTop: 2,
  },
  detailRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: 12,
  },
  detailLabel: {
    fontFamily: fontFamily.manrope.regular,
    fontSize: 12.5,
    lineHeight: 18,
    color: colors.muted,
  },
  detailValue: {
    flexShrink: 1,
    fontFamily: fontFamily.manrope.medium,
    fontSize: 13,
    lineHeight: 18,
    color: colors.forest,
    textAlign: 'right',
  },
  actionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 5,
    paddingTop: 4,
  },
  actionRowPressed: {
    opacity: 0.65,
  },
  actionLabel: {
    fontFamily: fontFamily.manrope.medium,
    fontSize: 13,
    lineHeight: 18,
    color: colors.forest,
  },
});
