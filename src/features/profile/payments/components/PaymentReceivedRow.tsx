/**
 * One payments-received row — bank icon · title · date·doc·particulars · amount + status.
 * CRM PaymentReceivedItem fields only. Responsive type for mobile.
 */
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { memo, useMemo } from 'react';
import { StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import { paymentsTypeScaleForWidth } from '@/features/profile/payments/paymentsTypeScale';
import type { PaymentReceivedItem } from '@/lib/firebase/payments';
import { colors } from '@/ui/tokens/colors';
import { fontFamily } from '@/ui/tokens/typography';

type PaymentReceivedRowProps = {
  item: PaymentReceivedItem;
  showDivider: boolean;
};

function PaymentReceivedRowComponent({ item, showDivider }: PaymentReceivedRowProps) {
  const { width } = useWindowDimensions();
  const type = useMemo(() => paymentsTypeScaleForWidth(width), [width]);
  const status = item.statusLabel?.trim();

  return (
    <View>
      {showDivider ? <View style={styles.divider} /> : null}
      <View style={styles.row}>
        <View style={styles.iconWell}>
          <MaterialCommunityIcons name="bank-outline" size={19} color={colors.forest} />
        </View>

        <View style={styles.textCol}>
          <Text
            style={[styles.title, { fontSize: type.title, lineHeight: type.titleLine }]}
            numberOfLines={1}
            ellipsizeMode="tail"
          >
            {item.title}
          </Text>
          {item.subtitle?.trim() ? (
            <Text
              style={[styles.subtitle, { fontSize: type.subtitle, lineHeight: type.subtitleLine }]}
              numberOfLines={1}
              ellipsizeMode="tail"
            >
              {item.subtitle.trim()}
            </Text>
          ) : null}
        </View>

        <View style={styles.amountCol}>
          <Text
            style={[styles.amount, { fontSize: type.amount, lineHeight: type.amountLine }]}
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.8}
          >
            {item.amountLabel}
          </Text>
          {status ? (
            <View style={styles.badge}>
              <Text
                style={[styles.badgeLabel, { fontSize: type.badge, lineHeight: type.badgeLine }]}
              >
                {status.toUpperCase()}
              </Text>
            </View>
          ) : null}
        </View>
      </View>
    </View>
  );
}

export const PaymentReceivedRow = memo(PaymentReceivedRowComponent);

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 15,
  },
  iconWell: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.sand,
    flexShrink: 0,
  },
  textCol: {
    flex: 1,
    minWidth: 0,
    gap: 4,
  },
  title: {
    fontFamily: fontFamily.manrope.semibold,
    color: colors.forest,
  },
  subtitle: {
    fontFamily: fontFamily.manrope.regular,
    color: colors.muted,
  },
  amountCol: {
    alignItems: 'flex-end',
    gap: 6,
    flexShrink: 0,
    maxWidth: 128,
  },
  amount: {
    fontFamily: fontFamily.manrope.medium,
    color: colors.forest,
    textAlign: 'right',
  },
  badge: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: colors.sand,
  },
  badgeLabel: {
    fontFamily: fontFamily.manrope.medium,
    letterSpacing: 0.4,
    color: colors.forest,
  },
  divider: {
    marginLeft: 68,
    height: StyleSheet.hairlineWidth,
    backgroundColor: colors.border,
  },
});
