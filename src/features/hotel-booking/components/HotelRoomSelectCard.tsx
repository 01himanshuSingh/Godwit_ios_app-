import Feather from '@expo/vector-icons/Feather';
import { Image } from 'expo-image';
import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import {
  isCertPrepaidCheckout,
  type HotelRoomOption,
  type HotelRoomRate,
} from '@/features/hotel-booking/api/hotelAvailability';
import {
  formatCancellationLine,
  formatHotelMoney,
  formatRateTitle,
  formatRoomMeta,
} from '@/features/hotel-booking/components/hotelRoomPresentation';
import { colors } from '@/ui/tokens/colors';
import { fontFamily } from '@/ui/tokens/typography';

type HotelRoomSelectCardProps = {
  room: HotelRoomOption;
  cardWidth: number;
  selectedRateToken: string | null;
  soldOut: boolean;
  onSelectRate: (rate: HotelRoomRate) => void;
  onReserve: (rate: HotelRoomRate) => void;
  onPriceDetails: (rate: HotelRoomRate) => void;
};

function RoomPhoto({ uri, height }: { uri?: string; height: number }) {
  const [failed, setFailed] = useState(false);

  if (!uri || failed) {
    return (
      <View style={[styles.photo, styles.photoPlaceholder, { height }]}>
        <Feather name="image" size={22} color={colors.muted} />
        <Text style={styles.photoPlaceholderLabel}>Photo unavailable</Text>
      </View>
    );
  }

  return (
    <Image
      source={{ uri }}
      style={[styles.photo, { height }]}
      contentFit="cover"
      transition={200}
      onError={() => setFailed(true)}
    />
  );
}

export function HotelRoomSelectCard({
  room,
  cardWidth,
  selectedRateToken,
  soldOut,
  onSelectRate,
  onReserve,
  onPriceDetails,
}: HotelRoomSelectCardProps) {
  const photoHeight = Math.round(cardWidth * (10 / 16));
  const meta = formatRoomMeta(room);
  const visibleRates = room.rates.slice(0, 2);
  const selectedRate =
    visibleRates.find((rate) => rate.rateToken === selectedRateToken) ?? visibleRates[0] ?? null;
  const currency = selectedRate?.priceBreakdown?.currency ?? 'USD';
  const totalLabel = formatHotelMoney(selectedRate?.priceBreakdown?.total, currency);
  const nightlyLabel = formatHotelMoney(selectedRate?.priceBreakdown?.avgNightly, currency);

  const rateRows = useMemo(
    () =>
      visibleRates.map((rate) => {
        const selected = selectedRate?.rateToken === rate.rateToken;
        const scarce =
          typeof rate.availableRooms === 'number' &&
          rate.availableRooms > 0 &&
          rate.availableRooms <= 3;
        const board = rate.boardTypeName?.trim();
        return { rate, selected, scarce, board };
      }),
    [selectedRate?.rateToken, visibleRates],
  );

  return (
    <View style={[styles.card, { width: cardWidth }]}>
      <RoomPhoto uri={room.images?.[0]} height={photoHeight} />

      <View style={styles.body}>
        <Text style={styles.roomName} numberOfLines={2}>
          {room.roomName}
        </Text>
        {meta ? (
          <Text style={styles.roomMeta} numberOfLines={1}>
            {meta}
          </Text>
        ) : null}

        {soldOut || !selectedRate ? (
          <View style={styles.soldOutWrap}>
            <Text style={styles.soldOutTitle}>Sold Out</Text>
            <Text style={styles.soldOutCopy}>No bookable rates for these dates.</Text>
          </View>
        ) : (
          <>
            <View style={styles.ratesCol}>
              {rateRows.map(({ rate, selected, scarce, board }, index) => (
                <Pressable
                  key={rate.rateToken}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                  onPress={() => onSelectRate(rate)}
                  style={({ pressed }) => [pressed && styles.pressed]}
                >
                  <View
                    style={[styles.rateRow, index < rateRows.length - 1 && styles.rateRowDivider]}
                  >
                    <View style={styles.rateCopy}>
                      <View style={styles.rateTitleRow}>
                        <Text
                          style={[styles.rateTitle, selected && styles.rateTitleSelected]}
                          numberOfLines={1}
                        >
                          {formatRateTitle(rate)}
                        </Text>
                        {scarce ? (
                          <Text style={styles.urgency}>Only {rate.availableRooms} left</Text>
                        ) : null}
                      </View>
                      <Text style={styles.rateSub} numberOfLines={2}>
                        {[
                          formatCancellationLine(rate),
                          board,
                          isCertPrepaidCheckout(rate) ? 'Pay now (test)' : null,
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </Text>
                    </View>
                  </View>
                </Pressable>
              ))}
            </View>

            <View style={styles.priceBlock}>
              <Text style={styles.totalPrice}>{totalLabel ?? '—'}</Text>
              {nightlyLabel ? (
                <Text style={styles.nightlyPrice}>{nightlyLabel} per night</Text>
              ) : null}
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Price details"
                hitSlop={8}
                onPress={() => onPriceDetails(selectedRate)}
              >
                <Text style={styles.priceDetailsLink}>Price details</Text>
              </Pressable>
            </View>

            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Reserve ${room.roomName}`}
              onPress={() => onReserve(selectedRate)}
              style={({ pressed }) => [pressed && styles.pressed]}
            >
              <View style={styles.reserveButton}>
                <Text style={styles.reserveText}>Reserve</Text>
              </View>
            </Pressable>
          </>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    overflow: 'hidden',
  },
  photo: {
    width: '100%',
    backgroundColor: '#E5E4E0',
  },
  photoPlaceholder: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  photoPlaceholderLabel: {
    fontFamily: fontFamily.manrope.medium,
    fontSize: 11,
    letterSpacing: 0.8,
    textTransform: 'uppercase',
    color: colors.muted,
  },
  body: {
    paddingHorizontal: 16,
    paddingTop: 14,
    paddingBottom: 16,
    minHeight: 292,
    justifyContent: 'flex-start',
  },
  roomName: {
    fontFamily: fontFamily.cormorant.medium,
    fontSize: 23,
    lineHeight: 26,
    color: colors.forest,
  },
  roomMeta: {
    marginTop: 4,
    fontFamily: fontFamily.manrope.regular,
    fontSize: 13,
    color: colors.muted,
  },
  ratesCol: {
    marginTop: 10,
    minHeight: 132,
  },
  rateRow: {
    minHeight: 52,
    paddingVertical: 10,
    backgroundColor: 'transparent',
  },
  rateRowDivider: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  rateTitleSelected: {
    color: colors.forest,
  },
  rateCopy: {
    flex: 1,
    gap: 3,
  },
  rateTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  rateTitle: {
    flex: 1,
    fontFamily: fontFamily.manrope.semibold,
    fontSize: 13,
    color: colors.muted,
  },
  urgency: {
    fontFamily: fontFamily.manrope.semibold,
    fontSize: 11,
    color: '#B42318',
  },
  rateSub: {
    fontFamily: fontFamily.manrope.regular,
    fontSize: 12,
    lineHeight: 16,
    color: colors.muted,
  },
  priceBlock: {
    marginTop: 14,
    gap: 2,
  },
  totalPrice: {
    fontFamily: fontFamily.cormorant.medium,
    fontSize: 28,
    lineHeight: 32,
    color: colors.forest,
  },
  nightlyPrice: {
    fontFamily: fontFamily.manrope.regular,
    fontSize: 13,
    color: colors.muted,
  },
  priceDetailsLink: {
    marginTop: 4,
    fontFamily: fontFamily.manrope.medium,
    fontSize: 13,
    color: colors.forest,
    textDecorationLine: 'underline',
  },
  reserveButton: {
    marginTop: 14,
    minHeight: 48,
    borderRadius: 999,
    backgroundColor: colors.forest,
    alignItems: 'center',
    justifyContent: 'center',
  },
  reserveText: {
    fontFamily: fontFamily.manrope.semibold,
    fontSize: 14,
    color: colors.sand,
  },
  soldOutWrap: {
    marginTop: 18,
    minHeight: 168,
    justifyContent: 'center',
    gap: 6,
  },
  soldOutTitle: {
    fontFamily: fontFamily.manrope.semibold,
    fontSize: 14,
    color: colors.forest,
  },
  soldOutCopy: {
    fontFamily: fontFamily.manrope.regular,
    fontSize: 13,
    color: colors.muted,
  },
  pressed: {
    opacity: 0.86,
  },
});
