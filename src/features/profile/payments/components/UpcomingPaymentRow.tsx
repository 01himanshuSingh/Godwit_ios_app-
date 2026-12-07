/**
 * One upcoming-payment row: sand date block | title+subtitle | amount+status.
 * CRM fields only from UpcomingPaymentItem. Responsive type for mobile.
 */
import { memo, useMemo } from 'react';
import { StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import { paymentsTypeScaleForWidth } from '@/features/profile/payments/paymentsTypeScale';
import type { UpcomingPaymentItem } from '@/lib/firebase/payments';
import { colors } from '@/ui/tokens/colors';
import { fontFamily } from '@/ui/tokens/typography';

type UpcomingPaymentRowProps = {
  item: UpcomingPaymentItem;
  showDivider: boolean;
};

function StatusBadge({
  status,
  label,
  badgeSize,
  badgeLine,
}: {
  status: UpcomingPaymentItem['status'];
  label: string;
  badgeSize: number;
  badgeLine: number;
}) {
  const labelStyle = {
    fontFamily: fontFamily.manrope.medium,
    fontSize: badgeSize,
    lineHeight: badgeLine,
  } as const;

  if (status === 'overdue') {
    return (
      <View style={[styles.badge, styles.badgeOverdue]}>
        <View style={styles.overdueDot} />
        <Text style={[labelStyle, styles.badgeOverdueLabel]}>{label}</Text>
      </View>
    );
  }
  if (status === 'partial') {
    return (
      <View style={[styles.badge, styles.badgePartial]}>
        <Text style={[labelStyle, styles.badgePartialLabel]}>{label}</Text>
      </View>
    );
  }
  return (
    <View style={[styles.badge, styles.badgeDue]}>
      <Text style={[labelStyle, styles.badgeDueLabel]}>{label}</Text>
    </View>
  );
}

function UpcomingPaymentRowComponent({ item, showDivider }: UpcomingPaymentRowProps) {
  const { width } = useWindowDimensions();
  const type = useMemo(() => paymentsTypeScaleForWidth(width), [width]);
  const hasDate = Boolean(item.dayLabel?.trim() || item.monthLabel?.trim());

  return (
    <View>
      {showDivider ? <View style={styles.divider} /> : null}
      <View style={styles.row}>
        {hasDate ? (
          <View style={styles.dateBlock}>
            {item.dayLabel?.trim() ? (
              <Text style={[styles.day, { fontSize: type.dateDay, lineHeight: type.dateDayLine }]}>
                {item.dayLabel.trim()}
              </Text>
            ) : null}
            {item.monthLabel?.trim() ? (
              <Text
                style={[styles.month, { fontSize: type.dateMonth, lineHeight: type.dateMonthLine }]}
              >
                {item.monthLabel.trim()}
              </Text>
            ) : null}
          </View>
        ) : (
          <View style={styles.dateBlockEmpty} />
        )}

        <View style={styles.textCol}>
          <Text
            style={[styles.title, { fontSize: type.title, lineHeight: type.titleLine }]}
            numberOfLines={2}
          >
            {item.title}
          </Text>
          {item.subtitle?.trim() ? (
            <Text
              style={[styles.subtitle, { fontSize: type.subtitle, lineHeight: type.subtitleLine }]}
              numberOfLines={2}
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
            minimumFontScale={0.75}
          >
            {item.amountLabel}
          </Text>
          <StatusBadge
            status={item.status}
            label={item.statusLabel}
            badgeSize={type.badge}
            badgeLine={type.badgeLine}
          />
        </View>
      </View>
    </View>
  );
}

export const UpcomingPaymentRow = memo(UpcomingPaymentRowComponent);

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 15,
  },
  dateBlock: {
    width: 48,
    borderRadius: 10,
    backgroundColor: colors.sand,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 8,
    paddingHorizontal: 4,
    flexShrink: 0,
  },
  dateBlockEmpty: {
    width: 48,
    flexShrink: 0,
  },
  day: {
    fontFamily: fontFamily.manrope.semibold,
    color: colors.forest,
  },
  month: {
    fontFamily: fontFamily.manrope.medium,
    letterSpacing: 0.6,
    color: colors.muted,
    textTransform: 'uppercase',
    marginTop: 2,
  },
  textCol: {
    flex: 1,
    minWidth: 0,
    gap: 4,
    paddingTop: 2,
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
    paddingTop: 2,
  },
  amount: {
    fontFamily: fontFamily.manrope.medium,
    color: colors.forest,
    textAlign: 'right',
  },
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  badgeDue: {
    backgroundColor: colors.sand,
  },
  badgeDueLabel: {
    color: colors.forest,
  },
  badgeOverdue: {
    backgroundColor: '#FFFFFF',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#8B3A3A',
  },
  overdueDot: {
    width: 5,
    height: 5,
    borderRadius: 999,
    backgroundColor: '#8B3A3A',
  },
  badgeOverdueLabel: {
    color: '#8B3A3A',
  },
  badgePartial: {
    backgroundColor: '#E8E6EF',
  },
  badgePartialLabel: {
    color: colors.muted,
  },
  divider: {
    marginLeft: 76,
    height: StyleSheet.hairlineWidth,
    backgroundColor: colors.border,
  },
});
