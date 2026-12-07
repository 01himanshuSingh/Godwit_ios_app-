/**
 * Payments → Amount due hero (client ledger).
 * Responsive type scale for mobile readability.
 */
import Feather from '@expo/vector-icons/Feather';
import { useMemo } from 'react';
import { StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import { paymentsTypeScaleForWidth } from '@/features/profile/payments/paymentsTypeScale';
import type { ClientPaymentsCard } from '@/lib/firebase/payments';
import { formatNextPaymentDueLabel } from '@/lib/firebase/payments';
import { colors } from '@/ui/tokens/colors';
import { fontFamily } from '@/ui/tokens/typography';

type AmountDueCardProps = {
  card: ClientPaymentsCard;
  /** Optional override when card.nextPaymentDue is empty — e.g. earliest upcoming date. */
  nextPaymentDue?: string | null;
};

export function AmountDueCard({ card, nextPaymentDue }: AmountDueCardProps) {
  const { width } = useWindowDimensions();
  const type = useMemo(() => paymentsTypeScaleForWidth(width), [width]);

  const dueFooter = useMemo(
    () => formatNextPaymentDueLabel(nextPaymentDue ?? card.nextPaymentDue),
    [nextPaymentDue, card.nextPaymentDue],
  );

  if (card.tag === 'none' && !card.hasLedger) {
    return (
      <View style={styles.emptyCard}>
        <Text style={[styles.empty, { fontSize: type.body, lineHeight: type.bodyLine }]}>
          No payments yet.
        </Text>
      </View>
    );
  }

  const heading = card.tag === 'credit' ? 'CREDIT WITH GODWIT' : 'AMOUNT DUE TO GODWIT';

  return (
    <View style={styles.card} accessibilityRole="summary">
      <View style={styles.labelRow}>
        <Text style={[styles.label, { fontSize: type.heroLabel }]}>{heading}</Text>
        {card.tagLabel ? (
          <View style={styles.tag}>
            <Text
              style={[styles.tagLabel, { fontSize: type.heroTag, lineHeight: type.heroTagLine }]}
            >
              {card.tagLabel}
            </Text>
          </View>
        ) : null}
      </View>

      <Text
        style={[styles.amount, { fontSize: type.heroAmount, lineHeight: type.heroAmountLine }]}
        numberOfLines={1}
        adjustsFontSizeToFit
        minimumFontScale={0.7}
      >
        {card.amountDueLabel}
      </Text>

      <Text style={[styles.body, { fontSize: type.heroBody, lineHeight: type.heroBodyLine }]}>
        Each currency is shown separately, exactly as invoiced.
      </Text>

      {dueFooter ? (
        <>
          <View style={styles.divider} />
          <View style={styles.footerRow}>
            <Feather name="calendar" size={13} color="rgba(247, 246, 244, 0.7)" />
            <Text
              style={[
                styles.footer,
                { fontSize: type.heroFooter, lineHeight: type.heroFooterLine },
              ]}
            >
              {dueFooter}
            </Text>
          </View>
        </>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    width: '100%',
    borderRadius: 22,
    backgroundColor: colors.forest,
    paddingHorizontal: 20,
    paddingTop: 20,
    paddingBottom: 16,
  },
  emptyCard: {
    width: '100%',
    borderRadius: 22,
    backgroundColor: '#FFFFFF',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    paddingHorizontal: 20,
    paddingVertical: 22,
    alignItems: 'center',
  },
  empty: {
    fontFamily: fontFamily.manrope.regular,
    color: colors.muted,
    textAlign: 'center',
  },
  labelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 12,
  },
  label: {
    fontFamily: fontFamily.manrope.medium,
    letterSpacing: 0.9,
    color: 'rgba(247, 246, 244, 0.72)',
    textTransform: 'uppercase',
  },
  tag: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: colors.sand,
  },
  tagLabel: {
    fontFamily: fontFamily.manrope.medium,
    color: colors.forest,
  },
  amount: {
    fontFamily: fontFamily.cormorant.regular,
    color: colors.primaryForeground,
    marginBottom: 10,
  },
  body: {
    fontFamily: fontFamily.manrope.regular,
    color: 'rgba(247, 246, 244, 0.62)',
    maxWidth: 320,
  },
  divider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: 'rgba(247, 246, 244, 0.18)',
    marginTop: 14,
    marginBottom: 12,
  },
  footerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  footer: {
    flex: 1,
    fontFamily: fontFamily.manrope.regular,
    color: 'rgba(247, 246, 244, 0.7)',
  },
});
