import Feather from '@expo/vector-icons/Feather';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { differenceInCalendarDays, format, isValid, parseISO } from 'date-fns';
import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';

import {
  formatHotelCheckoutLabel,
  getCheckoutIdempotencyKey,
  getSelectedRoomRateForCheckout,
  isCertPrepaidCheckout,
  regenerateCheckoutIdempotencyKey,
} from '@/features/hotel-booking/api/hotelAvailability';
import { getSelectedHotelForDetails } from '@/features/hotel-booking/api/hotelDetails';
import {
  extractFrozenTotalString,
  extractHotelBookingError,
  freezeHotelQuote,
  setFrozenHotelQuote,
} from '@/features/hotel-booking/api/hotelPayment';
import { setActiveBookingQuote } from '@/features/hotel-booking/api/hotelPriceCheck';
import { parseRateAmount } from '@/features/hotel-booking/api/hotelSearch';
import { HotelSearchStateCard } from '@/features/hotel-booking/components/HotelSearchStateCard';
import { PriceUpdatedSheet } from '@/features/hotel-booking/components/PriceUpdatedSheet';
import { useAutoPriceCheck } from '@/features/hotel-booking/hooks/useAutoPriceCheck';
import { useHomeTabBarBottomInset } from '@/features/home/components/HomeTabBar';
import { homeContentInset } from '@/features/home/layout/homeContentInset';
import { ScreenBootLoader } from '@/ui/loading';
import { colors } from '@/ui/tokens/colors';
import { fontFamily } from '@/ui/tokens/typography';

function formatMoney(value: string | number | null | undefined, currency = 'USD'): string {
  const numeric = parseRateAmount(value);
  if (numeric === null) return '—';
  const symbol = currency === 'USD' ? '$' : `${currency} `;
  return `${symbol}${numeric.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function formatCountdown(totalSeconds: number): string {
  const safe = Math.max(0, totalSeconds);
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function HotelReviewScreen() {
  const router = useRouter();
  const { width } = useWindowDimensions();
  const tabBarBottomInset = useHomeTabBarBottomInset();
  const inset = useMemo(() => homeContentInset(width), [width]);

  const selection = getSelectedRoomRateForCheckout();
  const selectedHotel = getSelectedHotelForDetails();

  const [priceUpdatedModal, setPriceUpdatedModal] = useState<{
    newTotalFormatted: string;
  } | null>(null);
  const [isFreezing, setIsFreezing] = useState(false);
  const [freezeError, setFreezeError] = useState<string | null>(null);

  const handlePriceChanged = (newTotal: string, currency: string) => {
    setPriceUpdatedModal({
      newTotalFormatted: formatMoney(newTotal, currency),
    });
  };

  const handleRateUnavailable = () => {
    setPriceUpdatedModal(null);
  };

  const {
    quote,
    secondsLeft,
    loading,
    isRefreshing,
    errorInfo,
    rateUnavailable,
    tokenExpired,
    refreshNow,
  } = useAutoPriceCheck(selection?.rate.rateToken ?? '', {
    onPriceChanged: handlePriceChanged,
    onRateUnavailable: handleRateUnavailable,
  });

  const stayDates = useMemo(() => {
    if (!quote?.checkInDate || !quote?.checkOutDate) return null;
    const start = parseISO(quote.checkInDate);
    const end = parseISO(quote.checkOutDate);
    if (!isValid(start) || !isValid(end)) return null;
    const nights = Math.max(1, differenceInCalendarDays(end, start));
    return {
      checkInLabel: format(start, 'd MMM yyyy'),
      checkOutLabel: format(end, 'd MMM yyyy'),
      nights,
    };
  }, [quote]);

  const guestsSummary = useMemo(() => {
    const occs = quote?.occupancies ?? [];
    if (occs.length === 0) return '';
    const roomsCount = occs.length;
    const totalAdults = occs.reduce((sum, occ) => sum + occ.adults, 0);
    return `${roomsCount} ${roomsCount === 1 ? 'room' : 'rooms'} · ${totalAdults} ${totalAdults === 1 ? 'adult' : 'adults'}`;
  }, [quote]);

  const hotelName = selection?.hotelName || selectedHotel?.name || 'Hotel';
  const hotelThumb = selectedHotel?.thumbnails?.[0];
  const starCount = Math.min(5, Math.max(0, Math.round(selectedHotel?.starRating ?? 0)));
  const propertyType = (selectedHotel?.propertyType ?? '').trim().toUpperCase();

  async function handleContinueToGuests() {
    const availabilityRateToken = selection?.rate.rateToken?.trim();
    if (!quote || !availabilityRateToken || isFreezing) return;
    setFreezeError(null);
    setIsFreezing(true);
    try {
      const idempotencyKey = getCheckoutIdempotencyKey();
      // Pass the availability rateToken from getHotelAvailability (not quote.rateToken from priceCheckHotel),
      // because freezeHotelQuote runs a live VOEJA /price-check on the server.
      const frozen = await freezeHotelQuote({
        rateToken: availabilityRateToken,
        idempotencyKey,
        hotelName,
      });
      setFrozenHotelQuote(frozen);
      const frozenTotal = extractFrozenTotalString(frozen, quote.total);
      const frozenExpiresIn =
        typeof frozen.expiresInSeconds === 'number' && frozen.expiresInSeconds > 0
          ? frozen.expiresInSeconds
          : typeof frozen.quote?.expiresInSeconds === 'number' && frozen.quote.expiresInSeconds > 0
            ? frozen.quote.expiresInSeconds
            : quote.expiresInSeconds;

      const resolvedCheckoutKind =
        frozen.checkoutKind ??
        frozen.quote?.checkoutKind ??
        quote.checkoutKind ??
        selection?.rate.checkoutKind ??
        null;

      setActiveBookingQuote({
        ...quote,
        rateToken: frozen.rateToken || quote.rateToken,
        checkoutKind: resolvedCheckoutKind,
        total: frozenTotal || quote.total,
        expiresAt: frozen.expiresAt ?? frozen.quote?.expiresAt ?? quote.expiresAt,
        expiresInSeconds: frozenExpiresIn,
      });
      router.push('/hotel-guests');
    } catch (err: unknown) {
      const parsed = extractHotelBookingError(err);
      if (parsed.reason === 'quote_expired' || parsed.reason === 'quote_expiring_soon') {
        regenerateCheckoutIdempotencyKey();
        setFrozenHotelQuote(null);
        setFreezeError(parsed.message);
        refreshNow();
      } else if (parsed.reason === 'price_mismatch' && parsed.updatedTotal) {
        setPriceUpdatedModal({
          newTotalFormatted: formatMoney(
            parsed.updatedTotal,
            parsed.updatedCurrency || quote.currency || 'USD',
          ),
        });
        setFreezeError(parsed.message);
      } else {
        setFreezeError(parsed.message);
      }
    } finally {
      setIsFreezing(false);
    }
  }

  if (loading) {
    return <ScreenBootLoader accessibilityLabel="Confirming room price" />;
  }

  const isExpired = Boolean(quote && secondsLeft === 0 && !isRefreshing);

  const resolvedCheckoutKind = quote?.checkoutKind ?? selection?.rate.checkoutKind ?? null;
  const isCertPrepaid = isCertPrepaidCheckout({ checkoutKind: resolvedCheckoutKind });
  const checkoutLabel = formatHotelCheckoutLabel({
    checkoutKind: resolvedCheckoutKind,
    paymentModel: quote?.paymentModel ?? selection?.rate.paymentModel,
  });

  const currency = quote?.currency || quote?.priceBreakdown?.currency || 'USD';
  const totalFormatted = formatMoney(quote?.total ?? quote?.priceBreakdown?.total, currency);
  const payNowFormatted = formatMoney(quote?.priceBreakdown?.payNow, currency);
  const payAtPropertyAmount = parseRateAmount(quote?.priceBreakdown?.payAtProperty);
  const hasPayAtProperty = Boolean(payAtPropertyAmount && payAtPropertyAmount > 0);
  const payAtPropertyFormatted = hasPayAtProperty
    ? formatMoney(payAtPropertyAmount, currency)
    : null;

  const roomMeta = [quote?.bedding, quote?.roomViewName, quote?.boardTypeName]
    .map((v) => (v ?? '').trim())
    .filter(Boolean)
    .join(' · ');

  const cancellationText = (() => {
    const policy = quote?.cancellationPolicy;
    if (policy?.freeCancellationUntil) {
      const parsed = parseISO(policy.freeCancellationUntil);
      if (isValid(parsed)) {
        return `Free cancellation until ${format(parsed, 'd MMM yyyy')}.`;
      }
    }
    if (policy?.description && policy.description.trim().length > 0) {
      return policy.description.trim();
    }
    return 'Cancellation terms are confirmed at the next step.';
  })();

  const paymentPolicyText =
    typeof quote?.paymentPolicy === 'string' && quote.paymentPolicy.trim().length > 0
      ? quote.paymentPolicy.trim()
      : null;

  return (
    <View style={styles.root}>
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={[
          styles.scrollContent,
          { paddingHorizontal: inset, paddingBottom: tabBarBottomInset },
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
            <Feather name="arrow-left" size={16} color={colors.forest} />
            <Text style={styles.backLabel}>Back</Text>
          </View>
        </Pressable>

        {/* 3-Step Progress Bar */}
        <View style={styles.stepperRow}>
          <View style={styles.stepItem}>
            <View style={[styles.stepBar, styles.stepBarActive]} />
            <Text style={[styles.stepText, styles.stepTextActive]}>Review</Text>
          </View>
          <View style={styles.stepItem}>
            <View style={styles.stepBar} />
            <Text style={styles.stepText}>Guests</Text>
          </View>
          <View style={styles.stepItem}>
            <View style={styles.stepBar} />
            <Text style={styles.stepText}>Reserve</Text>
          </View>
        </View>

        {!selection ? (
          <HotelSearchStateCard
            variant="empty"
            title="No Room Selected"
            subtitle="Choose a room first to review your stay."
            buttonLabel="Choose A Room"
            onChangeSearch={() => router.back()}
          />
        ) : tokenExpired ? (
          <HotelSearchStateCard
            variant="empty"
            title="This Rate Has Expired"
            subtitle="Please return to rooms and select a rate again."
            buttonLabel="Choose A Room"
            onChangeSearch={() => router.back()}
          />
        ) : rateUnavailable ? (
          <HotelSearchStateCard
            variant="empty"
            title="This Rate Is No Longer Available"
            subtitle="Please choose another room or rate to continue."
            buttonLabel="Choose Another Room"
            onChangeSearch={() => router.back()}
          />
        ) : errorInfo && !quote ? (
          <HotelSearchStateCard
            variant="error"
            title={errorInfo.title}
            onRetry={refreshNow}
            isRetrying={isRefreshing}
          />
        ) : quote ? (
          <>
            {/* Price Held / Expired Countdown Pill */}
            <View style={[styles.timerPill, isExpired && styles.timerPillExpired]}>
              <Feather name="clock" size={13} color={isExpired ? '#FFFFFF' : colors.forest} />
              <Text style={[styles.timerText, isExpired && styles.timerTextExpired]}>
                {isRefreshing
                  ? 'Refreshing price…'
                  : isExpired
                    ? 'Price expired'
                    : `Price held for ${formatCountdown(secondsLeft)}`}
              </Text>
            </View>

            <View style={styles.headerBlock}>
              <Text style={styles.title}>Review Your Stay</Text>
              <Text style={styles.subtitle}>Confirm the details before you continue.</Text>
            </View>

            {/* Hotel Summary Card */}
            <View style={styles.whiteCard}>
              <View style={styles.hotelTopRow}>
                {hotelThumb ? (
                  <Image
                    source={{ uri: hotelThumb }}
                    style={styles.hotelThumb}
                    contentFit="cover"
                  />
                ) : (
                  <View style={styles.hotelThumbPlaceholder}>
                    <MaterialCommunityIcons
                      name="office-building-outline"
                      size={22}
                      color={colors.forest}
                    />
                  </View>
                )}

                <View style={styles.hotelInfoCol}>
                  <Text style={styles.hotelName} numberOfLines={2}>
                    {hotelName}
                  </Text>
                  <View style={styles.hotelMetaRow}>
                    {starCount > 0 ? (
                      <View style={styles.starsRow}>
                        {Array.from({ length: starCount }).map((_, idx) => (
                          <MaterialCommunityIcons
                            key={`star-${idx}`}
                            name="star"
                            size={13}
                            color={colors.forest}
                          />
                        ))}
                      </View>
                    ) : null}
                    {propertyType ? (
                      <View style={styles.propertyPill}>
                        <Text style={styles.propertyPillText}>{propertyType}</Text>
                      </View>
                    ) : null}
                  </View>
                </View>
              </View>

              <View style={styles.cardDivider} />

              {stayDates ? (
                <View style={styles.datesRow}>
                  <Text style={styles.datesText}>
                    {stayDates.checkInLabel} → {stayDates.checkOutLabel}
                  </Text>
                  <Text style={styles.nightsBold}>
                    {stayDates.nights} {stayDates.nights === 1 ? 'night' : 'nights'}
                  </Text>
                </View>
              ) : null}

              {guestsSummary ? <Text style={styles.guestsText}>{guestsSummary}</Text> : null}
            </View>

            {/* Room & Rate Card */}
            <View style={styles.softCard}>
              <Text style={styles.roomTitle}>{quote.roomName || selection.room.roomName}</Text>
              {roomMeta ? <Text style={styles.roomMetaText}>{roomMeta}</Text> : null}

              <View style={styles.rateBottomRow}>
                <Text style={styles.rateCodeText}>
                  {(quote.rateName || selection.rate.rateName || 'STANDARD').toUpperCase()}
                </Text>
                {checkoutLabel ? (
                  <View style={styles.paymentModelPill}>
                    <Text style={styles.paymentModelText}>{checkoutLabel}</Text>
                  </View>
                ) : null}
              </View>
            </View>

            {/* Price Card */}
            <View style={styles.whiteCard}>
              <Text style={styles.sectionLabel}>PRICE</Text>

              <View style={styles.totalLineRow}>
                <Text style={styles.totalLineLabel}>
                  Total
                  {stayDates
                    ? ` for ${stayDates.nights} ${stayDates.nights === 1 ? 'night' : 'nights'}`
                    : ''}
                </Text>
                <Text style={styles.totalLineAmount}>{totalFormatted}</Text>
              </View>

              <View style={styles.cardDivider} />

              {isCertPrepaid ? (
                <View style={styles.splitRow}>
                  <Text style={styles.splitLabel}>Pay now (test)</Text>
                  <Text style={styles.splitAmount}>
                    {quote.priceBreakdown?.payNow != null ? payNowFormatted : totalFormatted}
                  </Text>
                </View>
              ) : (
                <>
                  {quote.priceBreakdown?.payNow != null ? (
                    <View style={styles.splitRow}>
                      <Text style={styles.splitLabel}>Pay now</Text>
                      <Text style={styles.splitAmount}>{payNowFormatted}</Text>
                    </View>
                  ) : null}

                  {payAtPropertyFormatted ? (
                    <View style={styles.splitRow}>
                      <Text style={styles.splitLabel}>Pay at hotel</Text>
                      <Text style={styles.splitAmount}>{payAtPropertyFormatted}</Text>
                    </View>
                  ) : null}
                </>
              )}

              <Text style={styles.currencyFootnote}>
                {isCertPrepaid
                  ? `Amounts in ${currency}. Test payment is processed upon confirmation.`
                  : hasPayAtProperty
                    ? `Amounts in ${currency}. Pay at hotel is collected on arrival.`
                    : `Amounts in ${currency}.`}
              </Text>
            </View>

            {/* Cancellation & Payment Terms */}
            <View style={styles.softCard}>
              <Text style={styles.termsText}>{cancellationText}</Text>
              {paymentPolicyText ? (
                <Text style={[styles.termsText, styles.termsSecondLine]}>{paymentPolicyText}</Text>
              ) : null}
            </View>

            {/* Final Total & Continue Section (in-flow at bottom of page, no overlap with footer) */}
            <View style={styles.checkoutCard}>
              <View style={styles.checkoutTotalRow}>
                <View style={styles.checkoutTotalMeta}>
                  <Text style={styles.checkoutTotalLabel}>Total</Text>
                  {stayDates ? (
                    <Text style={styles.checkoutTotalSub}>
                      {stayDates.nights} {stayDates.nights === 1 ? 'night' : 'nights'} · {currency}
                    </Text>
                  ) : null}
                </View>
                <Text style={styles.checkoutTotalValue} numberOfLines={1} adjustsFontSizeToFit>
                  {totalFormatted}
                </Text>
              </View>

              {freezeError ? (
                <View style={styles.freezeErrorBanner} accessibilityRole="alert">
                  <Feather name="alert-circle" size={15} color="#80513F" />
                  <Text style={styles.freezeErrorText}>{freezeError}</Text>
                </View>
              ) : null}

              <Pressable
                accessibilityRole="button"
                accessibilityLabel={isExpired ? 'Refresh Price' : 'Continue to Guest Details'}
                disabled={isRefreshing || isFreezing}
                onPress={() => {
                  if (isExpired) {
                    setFreezeError(null);
                    refreshNow();
                  } else {
                    void handleContinueToGuests();
                  }
                }}
                style={({ pressed }) => [
                  pressed && !(isRefreshing || isFreezing) && styles.ctaPressed,
                ]}
              >
                <View
                  style={[
                    styles.ctaButton,
                    (isRefreshing || isFreezing) && styles.ctaButtonDisabled,
                  ]}
                >
                  {isRefreshing || isFreezing ? (
                    <ActivityIndicator size="small" color={colors.sand} />
                  ) : (
                    <Text style={styles.ctaButtonText}>
                      {isExpired ? 'Refresh Price' : 'Continue to Guest Details'}
                    </Text>
                  )}
                </View>
              </Pressable>
            </View>
          </>
        ) : null}
      </ScrollView>

      {/* Price Updated Dialog when hasPriceChanged === true */}
      <PriceUpdatedSheet
        visible={priceUpdatedModal !== null}
        newTotalFormatted={priceUpdatedModal?.newTotalFormatted ?? totalFormatted}
        onContinue={() => setPriceUpdatedModal(null)}
        onGoBack={() => {
          setPriceUpdatedModal(null);
          router.back();
        }}
      />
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
    paddingBottom: 32,
    maxWidth: 560,
    width: '100%',
    alignSelf: 'center',
    gap: 14,
  },
  backPressable: {
    alignSelf: 'flex-start',
  },
  backRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 4,
  },
  backLabel: {
    fontFamily: fontFamily.manrope.medium,
    fontSize: 13,
    color: colors.forest,
  },
  stepperRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 4,
  },
  stepItem: {
    flex: 1,
    gap: 6,
  },
  stepBar: {
    height: 2,
    borderRadius: 1,
    backgroundColor: colors.border,
  },
  stepBarActive: {
    backgroundColor: colors.forest,
  },
  stepText: {
    fontFamily: fontFamily.manrope.medium,
    fontSize: 12,
    color: colors.muted,
  },
  stepTextActive: {
    fontFamily: fontFamily.manrope.semibold,
    color: colors.forest,
  },
  timerPill: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#EAE3D5',
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  timerPillExpired: {
    alignSelf: 'center',
    backgroundColor: '#B42318',
    paddingHorizontal: 16,
    paddingVertical: 7,
  },
  timerText: {
    fontFamily: fontFamily.manrope.semibold,
    fontSize: 12,
    color: colors.forest,
  },
  timerTextExpired: {
    color: '#FFFFFF',
  },
  headerBlock: {
    gap: 4,
    marginTop: 2,
  },
  title: {
    fontFamily: fontFamily.cormorant.regular,
    fontSize: 32,
    lineHeight: 36,
    color: colors.forest,
  },
  subtitle: {
    fontFamily: fontFamily.manrope.regular,
    fontSize: 14,
    color: colors.muted,
  },
  whiteCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    padding: 16,
    gap: 12,
  },
  softCard: {
    backgroundColor: colors.card,
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    padding: 16,
    gap: 8,
  },
  hotelTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  hotelThumb: {
    width: 56,
    height: 56,
    borderRadius: 12,
    backgroundColor: '#E5E4E0',
  },
  hotelThumbPlaceholder: {
    width: 56,
    height: 56,
    borderRadius: 12,
    backgroundColor: '#E8E6E1',
    alignItems: 'center',
    justifyContent: 'center',
  },
  hotelInfoCol: {
    flex: 1,
    gap: 5,
  },
  hotelName: {
    fontFamily: fontFamily.cormorant.medium,
    fontSize: 22,
    lineHeight: 26,
    color: colors.forest,
  },
  hotelMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  starsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
  },
  propertyPill: {
    backgroundColor: '#EAE3D5',
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  propertyPillText: {
    fontFamily: fontFamily.manrope.semibold,
    fontSize: 10,
    letterSpacing: 0.6,
    color: colors.forest,
  },
  cardDivider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: colors.border,
  },
  datesRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  datesText: {
    fontFamily: fontFamily.manrope.regular,
    fontSize: 13,
    color: colors.forest,
  },
  nightsBold: {
    fontFamily: fontFamily.manrope.semibold,
    fontSize: 13,
    color: colors.forest,
  },
  guestsText: {
    fontFamily: fontFamily.manrope.regular,
    fontSize: 13,
    color: colors.muted,
    marginTop: -6,
  },
  roomTitle: {
    fontFamily: fontFamily.cormorant.medium,
    fontSize: 21,
    lineHeight: 25,
    color: colors.forest,
  },
  roomMetaText: {
    fontFamily: fontFamily.manrope.regular,
    fontSize: 13,
    color: colors.muted,
  },
  rateBottomRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 2,
  },
  rateCodeText: {
    fontFamily: fontFamily.manrope.semibold,
    fontSize: 11,
    letterSpacing: 0.8,
    color: colors.muted,
  },
  paymentModelPill: {
    backgroundColor: '#EAE3D5',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  paymentModelText: {
    fontFamily: fontFamily.manrope.medium,
    fontSize: 12,
    color: colors.forest,
  },
  sectionLabel: {
    fontFamily: fontFamily.manrope.semibold,
    fontSize: 11,
    letterSpacing: 0.8,
    color: colors.muted,
  },
  totalLineRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: 12,
  },
  totalLineLabel: {
    fontFamily: fontFamily.manrope.medium,
    fontSize: 15,
    color: colors.forest,
  },
  totalLineAmount: {
    fontFamily: fontFamily.cormorant.medium,
    fontSize: 26,
    lineHeight: 28,
    color: colors.forest,
  },
  splitRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  splitLabel: {
    fontFamily: fontFamily.manrope.regular,
    fontSize: 14,
    color: colors.muted,
  },
  splitAmount: {
    fontFamily: fontFamily.cormorant.medium,
    fontSize: 19,
    color: colors.forest,
  },
  currencyFootnote: {
    fontFamily: fontFamily.manrope.regular,
    fontSize: 12,
    color: colors.muted,
    marginTop: 2,
  },
  termsText: {
    fontFamily: fontFamily.manrope.regular,
    fontSize: 13,
    lineHeight: 19,
    color: colors.muted,
  },
  termsSecondLine: {
    marginTop: 4,
  },
  checkoutCard: {
    marginTop: 4,
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    padding: 18,
    gap: 14,
  },
  checkoutTotalRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: 12,
  },
  checkoutTotalMeta: {
    flexShrink: 1,
    gap: 2,
  },
  checkoutTotalLabel: {
    fontFamily: fontFamily.manrope.semibold,
    fontSize: 15,
    color: colors.forest,
  },
  checkoutTotalSub: {
    fontFamily: fontFamily.manrope.regular,
    fontSize: 12,
    color: colors.muted,
  },
  checkoutTotalValue: {
    fontFamily: fontFamily.cormorant.medium,
    fontSize: 28,
    lineHeight: 32,
    color: colors.forest,
    flexShrink: 0,
  },
  freezeErrorBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    backgroundColor: '#F7F1E8',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#DDD0BA',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  freezeErrorText: {
    flex: 1,
    fontFamily: fontFamily.manrope.medium,
    fontSize: 13,
    lineHeight: 18,
    color: '#80513F',
  },
  ctaPressed: {
    opacity: 0.88,
  },
  ctaButton: {
    backgroundColor: colors.forest,
    borderRadius: 999,
    minHeight: 52,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 24,
  },
  ctaButtonDisabled: {
    opacity: 0.7,
  },
  ctaButtonText: {
    fontFamily: fontFamily.manrope.semibold,
    fontSize: 15,
    color: colors.sand,
  },
});
