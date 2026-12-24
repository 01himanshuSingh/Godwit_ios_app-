import Feather from '@expo/vector-icons/Feather';
import { useQuery } from '@tanstack/react-query';
import { differenceInCalendarDays, format, isValid, parseISO } from 'date-fns';
import { Image } from 'expo-image';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  getHotelAvailability,
  isPayAtPropertyRate,
  setSelectedRoomRateForCheckout,
  type HotelRoomOption,
  type HotelRoomRate,
} from '@/features/hotel-booking/api/hotelAvailability';
import {
  setFrozenHotelQuote,
  setPendingHotelOrder,
} from '@/features/hotel-booking/api/hotelPayment';
import { getSelectedHotelForDetails } from '@/features/hotel-booking/api/hotelDetails';
import {
  getLastHotelSearchSession,
  parseRateAmount,
} from '@/features/hotel-booking/api/hotelSearch';
import { HotelSearchStateCard } from '@/features/hotel-booking/components/HotelSearchStateCard';
import { homeContentInset } from '@/features/home/layout/homeContentInset';
import { ScreenBootLoader } from '@/ui/loading';
import { colors } from '@/ui/tokens/colors';
import { fontFamily } from '@/ui/tokens/typography';

function formatCurrency(
  value: string | number | null | undefined,
  currency = 'USD',
): string | null {
  const numeric = parseRateAmount(value);
  if (numeric === null) return null;
  const symbol = currency === 'USD' ? '$' : `${currency} `;
  return `${symbol}${numeric.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function formatRateTitle(rate: HotelRoomRate): string {
  if (rate.rateName && rate.rateName.trim().length > 0) {
    const raw = rate.rateName.trim();
    if (raw === raw.toUpperCase()) {
      return raw.charAt(0) + raw.slice(1).toLowerCase();
    }
    return raw;
  }
  if (rate.paymentModel) {
    const m = rate.paymentModel.trim();
    return m.charAt(0).toUpperCase() + m.slice(1).toLowerCase();
  }
  return 'Standard rate';
}

function formatCancellationLine(rate: HotelRoomRate): string {
  const policy = rate.cancellationPolicy;
  if (policy?.freeCancellationUntil) {
    const parsed = parseISO(policy.freeCancellationUntil);
    if (isValid(parsed)) {
      return `Free cancellation until ${format(parsed, 'd MMM yyyy')}`;
    }
  }
  if (policy?.description && policy.description.trim().length > 0) {
    return policy.description.trim();
  }
  return 'Cancellation terms are confirmed at the next step';
}

function RoomHeroImage({ uri }: { uri?: string }) {
  const [failed, setFailed] = useState(false);

  if (!uri || failed) {
    return (
      <View style={styles.roomImagePlaceholder}>
        <Feather name="image" size={24} color={colors.muted} />
      </View>
    );
  }

  return (
    <Image
      source={{ uri }}
      style={styles.roomImage}
      contentFit="cover"
      transition={200}
      onError={() => setFailed(true)}
    />
  );
}

export function HotelRoomsScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ hotelId?: string; hotelName?: string }>();
  const hotelId = typeof params.hotelId === 'string' ? params.hotelId : '';

  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const inset = useMemo(() => homeContentInset(width), [width]);

  const searchSession = getLastHotelSearchSession();
  const selectedHotel = getSelectedHotelForDetails();

  const hotelName =
    (typeof params.hotelName === 'string' && params.hotelName.trim()) ||
    selectedHotel?.name ||
    'Selected Hotel';

  const checkInDate = searchSession?.params.checkInDate ?? '';
  const checkOutDate = searchSession?.params.checkOutDate ?? '';
  const occupancies = useMemo(
    () => searchSession?.params.occupancies ?? [{ adults: 2 }],
    [searchSession?.params.occupancies],
  );

  const [priceDetailsRate, setPriceDetailsRate] = useState<{
    roomName: string;
    rate: HotelRoomRate;
  } | null>(null);

  const availabilityQuery = useQuery({
    queryKey: ['hotel-booking', 'availability', hotelId, checkInDate, checkOutDate, occupancies],
    queryFn: () =>
      getHotelAvailability({
        hotelId,
        checkInDate,
        checkOutDate,
        occupancies,
      }),
    enabled: Boolean(hotelId && checkInDate && checkOutDate),
    retry: 1,
  });

  const summaryLine = useMemo(() => {
    if (!checkInDate || !checkOutDate) return '';
    const start = parseISO(checkInDate);
    const end = parseISO(checkOutDate);
    if (!isValid(start) || !isValid(end)) return '';
    const nights = Math.max(1, differenceInCalendarDays(end, start));
    const totalAdults = occupancies.reduce((sum, occ) => sum + occ.adults, 0);
    return `${format(start, 'd MMM')} – ${format(end, 'd MMM')} · ${nights} ${nights === 1 ? 'night' : 'nights'} · ${totalAdults} ${totalAdults === 1 ? 'adult' : 'adults'}`;
  }, [checkInDate, checkOutDate, occupancies]);

  const handleReserve = useCallback(
    (room: HotelRoomOption, rate: HotelRoomRate) => {
      // Picking a rate starts a fresh checkout with a new UUID v4 idempotencyKey.
      setFrozenHotelQuote(null);
      setPendingHotelOrder(null);
      setSelectedRoomRateForCheckout({
        hotelId,
        hotelName,
        room,
        rate,
      });
      router.push('/hotel-review');
    },
    [hotelId, hotelName, router],
  );

  const handleChangeSearch = useCallback(() => {
    router.replace('/book-hotel');
  }, [router]);

  const data = availabilityQuery.data;
  // Offer ONLY `paymentModel === 'pay_at_property'` rates.
  const rooms = useMemo(() => {
    const rawRooms = data?.rooms ?? [];
    return rawRooms
      .map((room) => ({
        ...room,
        rates: room.rates.filter(isPayAtPropertyRate),
      }))
      .filter((room) => room.rates.length > 0);
  }, [data?.rooms]);
  const isEmpty = Boolean(data && (!data.hasAvailability || rooms.length === 0));
  const missingParams = !hotelId || !checkInDate || !checkOutDate;

  if (!missingParams && availabilityQuery.isPending) {
    return <ScreenBootLoader accessibilityLabel="Loading available rooms" />;
  }

  return (
    <View style={styles.root}>
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={[
          styles.scrollContent,
          { paddingHorizontal: inset, paddingBottom: insets.bottom + 36 },
        ]}
        showsVerticalScrollIndicator={false}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Go Back"
          onPress={() => router.back()}
          style={styles.backPressable}
        >
          <View style={styles.backRow}>
            <Feather name="chevron-left" size={17} color={colors.forest} />
            <Text style={styles.backLabel}>Back</Text>
          </View>
        </Pressable>

        <Text style={styles.title}>Choose your room</Text>

        {/* Hotel & Stay Summary Card */}
        <View style={styles.summaryCard}>
          <Text style={styles.summaryHotelName} numberOfLines={1}>
            {hotelName}
          </Text>
          {summaryLine ? <Text style={styles.summaryMeta}>{summaryLine}</Text> : null}
        </View>

        {missingParams ? (
          <HotelSearchStateCard
            variant="empty"
            title="Search details missing"
            subtitle="Choose your destination and dates\nto view available rooms"
            buttonLabel="Change Search"
            onChangeSearch={handleChangeSearch}
          />
        ) : availabilityQuery.isError ? (
          <HotelSearchStateCard
            variant="error"
            title={'We could not load rooms\nright now'}
            onRetry={() => void availabilityQuery.refetch()}
            isRetrying={availabilityQuery.isFetching}
          />
        ) : isEmpty ? (
          <HotelSearchStateCard
            variant="empty"
            title="No rooms for these dates"
            subtitle={'Try other dates or a different\nhotel'}
            buttonLabel="Change Search"
            onChangeSearch={handleChangeSearch}
          />
        ) : (
          rooms.map((room) => {
            const roomMeta = [room.bedding, room.roomViewName]
              .map((v) => (v ?? '').trim())
              .filter(Boolean)
              .join(' · ');

            return (
              <View key={room.roomKey} style={styles.roomCard}>
                <RoomHeroImage uri={room.images?.[0]} />

                <View style={styles.roomBody}>
                  <Text style={styles.roomName}>{room.roomName}</Text>

                  {room.roomDescription ? (
                    <Text style={styles.roomDescription}>{room.roomDescription}</Text>
                  ) : null}

                  {roomMeta ? <Text style={styles.roomMeta}>{roomMeta}</Text> : null}

                  <View style={styles.ratesList}>
                    {room.rates.map((rate, rateIdx) => {
                      const breakdown = rate.priceBreakdown;
                      const currency = breakdown?.currency ?? 'USD';
                      const totalStr = formatCurrency(breakdown?.total, currency);
                      const nightlyStr = formatCurrency(breakdown?.avgNightly, currency);
                      const hasBoardBadge = Boolean(rate.boardTypeName?.trim());
                      const badgeText = hasBoardBadge
                        ? rate.boardTypeName!.trim().toUpperCase()
                        : (rate.paymentModel ?? '').trim().toUpperCase();
                      const lowAvailability =
                        typeof rate.availableRooms === 'number' &&
                        rate.availableRooms > 0 &&
                        rate.availableRooms <= 3;

                      return (
                        <View key={`${room.roomKey}-rate-${rateIdx}`} style={styles.rateCard}>
                          <View style={styles.rateHeaderRow}>
                            <Text style={styles.rateTitle} numberOfLines={2}>
                              {formatRateTitle(rate)}
                            </Text>
                            {badgeText ? (
                              <View
                                style={[styles.rateBadge, hasBoardBadge && styles.rateBadgeWarm]}
                              >
                                <Text
                                  style={[
                                    styles.rateBadgeText,
                                    hasBoardBadge && styles.rateBadgeTextWarm,
                                  ]}
                                >
                                  {badgeText}
                                </Text>
                              </View>
                            ) : null}
                          </View>

                          <Text style={styles.cancellationText}>
                            {formatCancellationLine(rate)}
                          </Text>

                          {lowAvailability ? (
                            <Text style={styles.scarcityText}>Only {rate.availableRooms} left</Text>
                          ) : null}

                          <View style={styles.priceRow}>
                            <View style={styles.priceLeft}>
                              <Text style={styles.totalPrice}>{totalStr ?? '—'}</Text>
                              {nightlyStr ? (
                                <Text style={styles.nightlyPrice}>{nightlyStr} per night</Text>
                              ) : null}
                            </View>

                            {breakdown ? (
                              <Pressable
                                accessibilityRole="button"
                                accessibilityLabel="View price details"
                                onPress={() =>
                                  setPriceDetailsRate({ roomName: room.roomName, rate })
                                }
                              >
                                <Text style={styles.priceDetailsLink}>Price Details</Text>
                              </Pressable>
                            ) : null}
                          </View>

                          <Pressable
                            accessibilityRole="button"
                            accessibilityLabel={`Reserve ${room.roomName}`}
                            onPress={() => handleReserve(room, rate)}
                            style={styles.reservePressable}
                          >
                            <View style={styles.reserveButton}>
                              <Text style={styles.reserveButtonText}>Reserve</Text>
                            </View>
                          </Pressable>
                        </View>
                      );
                    })}
                  </View>
                </View>
              </View>
            );
          })
        )}
      </ScrollView>

      {/* Price Details Modal */}
      <Modal
        visible={priceDetailsRate !== null}
        transparent
        animationType="slide"
        onRequestClose={() => setPriceDetailsRate(null)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalSheet}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Price Details</Text>
              <Pressable onPress={() => setPriceDetailsRate(null)}>
                <Feather name="x" size={20} color={colors.forest} />
              </Pressable>
            </View>

            {priceDetailsRate ? (
              <View style={styles.breakdownList}>
                <Text style={styles.breakdownSubtitle}>
                  {priceDetailsRate.roomName} · {formatRateTitle(priceDetailsRate.rate)}
                </Text>

                {priceDetailsRate.rate.priceBreakdown?.dailyPrices?.length ? (
                  <View style={styles.dailySection}>
                    <Text style={styles.dailyHeading}>NIGHTLY BREAKDOWN</Text>
                    {priceDetailsRate.rate.priceBreakdown.dailyPrices.map((price, idx) => (
                      <View key={`night-${idx}`} style={styles.breakdownRow}>
                        <Text style={styles.breakdownLabel}>Night {idx + 1}</Text>
                        <Text style={styles.breakdownValue}>
                          {formatCurrency(
                            price,
                            priceDetailsRate.rate.priceBreakdown?.currency ?? 'USD',
                          ) ?? '—'}
                        </Text>
                      </View>
                    ))}
                  </View>
                ) : null}

                {priceDetailsRate.rate.priceBreakdown?.baseRate != null ? (
                  <View style={styles.breakdownRow}>
                    <Text style={styles.breakdownLabel}>Room subtotal</Text>
                    <Text style={styles.breakdownValue}>
                      {formatCurrency(
                        priceDetailsRate.rate.priceBreakdown.baseRate,
                        priceDetailsRate.rate.priceBreakdown.currency ?? 'USD',
                      )}
                    </Text>
                  </View>
                ) : null}

                {priceDetailsRate.rate.priceBreakdown?.taxes != null ? (
                  <View style={styles.breakdownRow}>
                    <Text style={styles.breakdownLabel}>Taxes</Text>
                    <Text style={styles.breakdownValue}>
                      {formatCurrency(
                        priceDetailsRate.rate.priceBreakdown.taxes,
                        priceDetailsRate.rate.priceBreakdown.currency ?? 'USD',
                      )}
                    </Text>
                  </View>
                ) : null}

                {priceDetailsRate.rate.priceBreakdown?.fees != null ? (
                  <View style={styles.breakdownRow}>
                    <Text style={styles.breakdownLabel}>Property fees</Text>
                    <Text style={styles.breakdownValue}>
                      {formatCurrency(
                        priceDetailsRate.rate.priceBreakdown.fees,
                        priceDetailsRate.rate.priceBreakdown.currency ?? 'USD',
                      )}
                    </Text>
                  </View>
                ) : null}

                <View style={styles.breakdownDivider} />

                <View style={styles.breakdownRow}>
                  <Text style={styles.breakdownTotalLabel}>Total</Text>
                  <Text style={styles.breakdownTotalValue}>
                    {formatCurrency(
                      priceDetailsRate.rate.priceBreakdown?.total,
                      priceDetailsRate.rate.priceBreakdown?.currency ?? 'USD',
                    ) ?? '—'}
                  </Text>
                </View>

                {priceDetailsRate.rate.priceBreakdown?.payNow != null ? (
                  <View style={styles.breakdownRow}>
                    <Text style={styles.breakdownLabel}>Pay now</Text>
                    <Text style={styles.breakdownValue}>
                      {formatCurrency(
                        priceDetailsRate.rate.priceBreakdown.payNow,
                        priceDetailsRate.rate.priceBreakdown.currency ?? 'USD',
                      )}
                    </Text>
                  </View>
                ) : null}

                {parseRateAmount(priceDetailsRate.rate.priceBreakdown?.payAtProperty) ? (
                  <View style={styles.breakdownRow}>
                    <Text style={styles.breakdownLabel}>Payable at hotel</Text>
                    <Text style={styles.breakdownValue}>
                      {formatCurrency(
                        priceDetailsRate.rate.priceBreakdown?.payAtProperty,
                        priceDetailsRate.rate.priceBreakdown?.currency ?? 'USD',
                      )}
                    </Text>
                  </View>
                ) : null}
              </View>
            ) : null}
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.background,
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    paddingTop: 10,
    paddingBottom: 36,
    maxWidth: 560,
    width: '100%',
    alignSelf: 'center',
    gap: 16,
  },
  backPressable: {
    alignSelf: 'flex-start',
  },
  backRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingVertical: 4,
  },
  backLabel: {
    fontFamily: fontFamily.manrope.medium,
    fontSize: 13,
    color: colors.forest,
  },
  title: {
    fontFamily: fontFamily.cormorant.regular,
    fontSize: 30,
    lineHeight: 34,
    color: colors.forest,
    marginTop: -4,
  },
  summaryCard: {
    backgroundColor: colors.card,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 16,
    paddingVertical: 14,
    gap: 4,
  },
  summaryHotelName: {
    fontFamily: fontFamily.manrope.semibold,
    fontSize: 15,
    color: colors.forest,
  },
  summaryMeta: {
    fontFamily: fontFamily.manrope.regular,
    fontSize: 13,
    color: colors.muted,
  },
  loadingCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    paddingVertical: 48,
    alignItems: 'center',
    gap: 12,
  },
  loadingText: {
    fontFamily: fontFamily.manrope.regular,
    fontSize: 14,
    color: colors.muted,
  },
  roomCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
    overflow: 'hidden',
  },
  roomImage: {
    width: '100%',
    height: 185,
    backgroundColor: '#E5E4E0',
  },
  roomImagePlaceholder: {
    width: '100%',
    height: 185,
    backgroundColor: '#E5E4E0',
    alignItems: 'center',
    justifyContent: 'center',
  },
  roomBody: {
    padding: 16,
    gap: 6,
  },
  roomName: {
    fontFamily: fontFamily.cormorant.medium,
    fontSize: 24,
    lineHeight: 28,
    color: colors.forest,
  },
  roomDescription: {
    fontFamily: fontFamily.manrope.regular,
    fontSize: 13,
    lineHeight: 19,
    color: colors.muted,
  },
  roomMeta: {
    fontFamily: fontFamily.manrope.regular,
    fontSize: 13,
    color: colors.muted,
    marginBottom: 4,
  },
  ratesList: {
    marginTop: 8,
    gap: 12,
  },
  rateCard: {
    backgroundColor: colors.card,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 14,
    gap: 8,
  },
  rateHeaderRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 10,
  },
  rateTitle: {
    flex: 1,
    fontFamily: fontFamily.manrope.semibold,
    fontSize: 14,
    lineHeight: 20,
    color: colors.forest,
  },
  rateBadge: {
    backgroundColor: '#E5E2DC',
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  rateBadgeWarm: {
    backgroundColor: '#EFE4CE',
  },
  rateBadgeText: {
    fontFamily: fontFamily.manrope.semibold,
    fontSize: 10,
    letterSpacing: 0.6,
    color: colors.fieldLabel,
  },
  rateBadgeTextWarm: {
    color: colors.forest,
  },
  cancellationText: {
    fontFamily: fontFamily.manrope.regular,
    fontSize: 13,
    lineHeight: 18,
    color: colors.muted,
  },
  scarcityText: {
    fontFamily: fontFamily.manrope.medium,
    fontSize: 12,
    color: '#B42318',
  },
  priceRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: 8,
    marginTop: 4,
  },
  priceLeft: {
    flexDirection: 'row',
    alignItems: 'baseline',
    flexWrap: 'wrap',
    gap: 8,
    flex: 1,
  },
  totalPrice: {
    fontFamily: fontFamily.cormorant.medium,
    fontSize: 23,
    lineHeight: 26,
    color: colors.forest,
  },
  nightlyPrice: {
    fontFamily: fontFamily.manrope.regular,
    fontSize: 12,
    color: colors.muted,
  },
  priceDetailsLink: {
    fontFamily: fontFamily.manrope.medium,
    fontSize: 12,
    color: colors.forest,
    textDecorationLine: 'underline',
  },
  reservePressable: {
    marginTop: 6,
  },
  reserveButton: {
    backgroundColor: colors.forest,
    borderRadius: 12,
    minHeight: 46,
    alignItems: 'center',
    justifyContent: 'center',
  },
  reserveButtonText: {
    fontFamily: fontFamily.manrope.semibold,
    fontSize: 14,
    color: colors.sand,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(27, 41, 21, 0.38)',
    justifyContent: 'flex-end',
  },
  modalSheet: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    paddingHorizontal: 20,
    paddingTop: 18,
    paddingBottom: 28,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 14,
  },
  modalTitle: {
    fontFamily: fontFamily.manrope.semibold,
    fontSize: 16,
    color: colors.forest,
  },
  breakdownList: {
    gap: 10,
  },
  breakdownSubtitle: {
    fontFamily: fontFamily.manrope.medium,
    fontSize: 13,
    color: colors.muted,
    marginBottom: 4,
  },
  dailySection: {
    backgroundColor: colors.card,
    borderRadius: 12,
    padding: 12,
    gap: 6,
    marginBottom: 4,
  },
  dailyHeading: {
    fontFamily: fontFamily.manrope.semibold,
    fontSize: 10,
    letterSpacing: 0.7,
    color: colors.muted,
    marginBottom: 2,
  },
  breakdownRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  breakdownLabel: {
    fontFamily: fontFamily.manrope.regular,
    fontSize: 14,
    color: colors.muted,
  },
  breakdownValue: {
    fontFamily: fontFamily.manrope.medium,
    fontSize: 14,
    color: colors.forest,
  },
  breakdownDivider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: colors.border,
    marginVertical: 4,
  },
  breakdownTotalLabel: {
    fontFamily: fontFamily.manrope.semibold,
    fontSize: 15,
    color: colors.forest,
  },
  breakdownTotalValue: {
    fontFamily: fontFamily.manrope.semibold,
    fontSize: 16,
    color: colors.forest,
  },
});
