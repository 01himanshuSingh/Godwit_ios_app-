import Feather from '@expo/vector-icons/Feather';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import type { MessageStructuredCardData } from '@/features/messages/schemas/messageTypes';
import { colors } from '@/ui/tokens/colors';
import { fontFamily } from '@/ui/tokens/typography';

type MessageStructuredCardProps = {
  card: MessageStructuredCardData;
  onPressAction?: (card: MessageStructuredCardData) => void;
};

const ICONS = { invoice: 'file-text', quote: 'tag', trip: 'map-pin' } as const;

/** Read-only summary of an invoice, quote, or trip shared by Godwit. */
export function MessageStructuredCard({ card, onPressAction }: MessageStructuredCardProps) {
  return (
    <View style={styles.card}>
      <View style={styles.eyebrowRow}>
        <View style={styles.eyebrowIconBox}>
          <Feather name={ICONS[card.kind]} size={12} color={colors.muted} />
        </View>
        <Text style={styles.eyebrowText} numberOfLines={2}>
          {card.eyebrow}
        </Text>
        {card.badge ? (
          <View style={styles.badge}>
            <Text style={styles.badgeText} numberOfLines={1}>
              {card.badge}
            </Text>
          </View>
        ) : null}
      </View>

      <View style={styles.headingBlock}>
        <Text style={styles.title}>{card.title}</Text>
        {card.subtitle ? <Text style={styles.subtitle}>{card.subtitle}</Text> : null}
        {card.dates ? <Text style={styles.subtitle}>{card.dates}</Text> : null}
      </View>

      {card.rows.length ? (
        <View style={styles.rowsBlock}>
          {card.rows.map((row) => (
            <View key={row.label} style={styles.detailRow}>
              <Text style={styles.detailLabel}>{row.label}</Text>
              <Text style={styles.detailValue} numberOfLines={3}>
                {row.value}
              </Text>
            </View>
          ))}
        </View>
      ) : null}

      {card.options?.length ? (
        <View style={styles.options}>
          {card.options.map((option) => (
            <View key={option.id} style={styles.option} accessible>
              <View style={styles.detailRow}>
                <Text style={styles.optionName}>{option.name}</Text>
                {option.price ? <Text style={styles.optionPrice}>{option.price}</Text> : null}
              </View>
              {option.details ? <Text style={styles.subtitle}>{option.details}</Text> : null}
            </View>
          ))}
        </View>
      ) : null}

      {card.total ? (
        <View style={[styles.detailRow, styles.totalRow]}>
          <Text style={styles.detailLabel}>{card.total.label}</Text>
          <Text style={styles.totalValue}>{card.total.value}</Text>
        </View>
      ) : null}

      {card.notes ? <Text style={styles.notes}>{card.notes}</Text> : null}

      {card.footnote ? (
        <View style={styles.footnoteRow}>
          <Feather name="clock" size={12} color={colors.muted} />
          <Text style={styles.footnote}>{card.footnote}</Text>
        </View>
      ) : null}

      {card.actionLabel ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${card.actionLabel} for ${card.title}`}
          onPress={() => onPressAction?.(card)}
          hitSlop={6}
          style={({ pressed }) => [styles.actionRow, pressed && styles.actionRowPressed]}
        >
          <Feather name="file-text" size={16} color={colors.forest} />
          <View style={styles.actionCopy}>
            <Text style={styles.actionLabel}>{card.actionLabel}</Text>
            {card.actionDetail ? (
              <Text style={styles.actionDetail} numberOfLines={1} ellipsizeMode="middle">
                {card.actionDetail}
              </Text>
            ) : null}
          </View>
          <Feather name="chevron-right" size={16} color={colors.forest} />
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
    flex: 1,
    fontFamily: fontFamily.manrope.semibold,
    fontSize: 10.5,
    letterSpacing: 1.5,
    color: colors.muted,
    textTransform: 'uppercase',
  },
  badge: {
    maxWidth: '45%',
    borderRadius: 999,
    backgroundColor: colors.sand,
    paddingHorizontal: 9,
    paddingVertical: 3,
  },
  badgeText: {
    fontFamily: fontFamily.manrope.semibold,
    fontSize: 11,
    color: colors.forest,
  },
  options: {
    gap: 8,
  },
  option: {
    gap: 3,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  optionName: {
    flex: 1,
    fontFamily: fontFamily.manrope.medium,
    fontSize: 13.5,
    lineHeight: 19,
    color: colors.forest,
  },
  optionPrice: {
    maxWidth: '50%',
    fontFamily: fontFamily.manrope.semibold,
    fontSize: 13.5,
    lineHeight: 19,
    color: colors.forest,
    textAlign: 'right',
  },
  totalRow: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
    paddingTop: 10,
  },
  totalValue: {
    flexShrink: 1,
    fontFamily: fontFamily.manrope.semibold,
    fontSize: 17,
    lineHeight: 23,
    color: colors.forest,
    textAlign: 'right',
  },
  notes: {
    fontFamily: fontFamily.manrope.regular,
    fontSize: 12.5,
    lineHeight: 18,
    color: colors.fieldLabel,
  },
  footnoteRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  footnote: {
    flexShrink: 1,
    fontFamily: fontFamily.manrope.regular,
    fontSize: 12,
    lineHeight: 17,
    color: colors.muted,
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
    maxWidth: '45%',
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
    gap: 10,
    minHeight: 44,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  actionCopy: {
    flex: 1,
    minWidth: 0,
  },
  actionDetail: {
    fontFamily: fontFamily.manrope.regular,
    fontSize: 11.5,
    lineHeight: 16,
    color: colors.muted,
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
