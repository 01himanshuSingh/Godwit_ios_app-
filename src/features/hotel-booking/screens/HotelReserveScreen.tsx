import Feather from '@expo/vector-icons/Feather';
import { format, isValid, parseISO } from 'date-fns';
import { useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';

import { getSelectedRoomRateForCheckout } from '@/features/hotel-booking/api/hotelAvailability';
import { getGuestDetailsDraft } from '@/features/hotel-booking/api/hotelBooking';
import { getSelectedHotelForDetails } from '@/features/hotel-booking/api/hotelDetails';
import {
  isHotelBookingConfirmed,
  isHotelOrderFailed,
  reserveHotelBooking,
  setConfirmedHotelOrder,
  setPendingHotelOrder,
  shouldPollHotelReservation,
} from '@/features/hotel-booking/api/hotelPayment';
import { getActiveBookingQuote } from '@/features/hotel-booking/api/hotelPriceCheck';
import { parseRateAmount } from '@/features/hotel-booking/api/hotelSearch';
import { HotelSearchStateCard } from '@/features/hotel-booking/components/HotelSearchStateCard';
import { homeContentInset } from '@/features/home/layout/homeContentInset';
import { colors } from '@/ui/tokens/colors';
import { fontFamily } from '@/ui/tokens/typography';

function formatMoney(value: string | number | null | undefined, currency = 'USD'): string | null {
  const numeric = parseRateAmount(value);
  if (numeric === null) return null;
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

export function HotelReserveScreen() {
  const router = useRouter();
  const { width } = useWindowDimensions();
  const inset = useMemo(() => homeContentInset(width), [width]);

  const quote = getActiveBookingQuote();
  const guestDetails = getGuestDetailsDraft();
  const roomSelection = getSelectedRoomRateForCheckout();
  const selectedHotel = getSelectedHotelForDetails();

  const hotelName = roomSelection?.hotelName || selectedHotel?.name || 'Hotel';
  const starCount = Math.min(5, Math.max(0, Math.round(selectedHotel?.starRating ?? 0)));

  const [secondsLeft, setSecondsLeft] = useState<number>(() => {
    if (quote?.expiresAt) {
      const parsed = Date.parse(quote.expiresAt);
      if (!Number.isNaN(parsed)) {
        return Math.max(0, Math.floor((parsed - Date.now()) / 1000));
      }
    }
    return quote?.expiresInSeconds ?? 0;
  });

  useEffect(() => {
    if (!quote?.expiresAt) return;
    const interval = setInterval(() => {
      const remaining = Math.max(0, Math.floor((Date.parse(quote.expiresAt!) - Date.now()) / 1000));
      setSecondsLeft(remaining);
    }, 1000);
    return () => clearInterval(interval);
  }, [quote?.expiresAt]);

  const [isReserving, setIsReserving] = useState(false);
  const [reserveError, setReserveError] = useState<string | null>(null);

  const currency = quote?.currency ?? quote?.priceBreakdown?.currency ?? 'USD';
  const totalRaw = quote?.priceBreakdown?.total ?? quote?.priceBreakdown?.payNow ?? quote?.total;
  const totalFormatted = formatMoney(totalRaw, currency) ?? '—';
  const baseRateFormatted = formatMoney(quote?.priceBreakdown?.baseRate, currency);
  const taxesNumeric = parseRateAmount(quote?.priceBreakdown?.taxes) ?? 0;
  const feesNumeric = parseRateAmount(quote?.priceBreakdown?.fees) ?? 0;
  const taxesAndFeesFormatted =
    taxesNumeric + feesNumeric > 0 ? formatMoney(taxesNumeric + feesNumeric, currency) : null;

  const leadGuest = guestDetails?.rooms[0]?.guests[0];
  const leadGuestName = leadGuest
    ? `${leadGuest.givenName ?? ''} ${leadGuest.surname ?? ''}`.trim() || leadGuest.travellerId
    : '';

  const checkInLabel = (() => {
    if (!quote?.checkInDate) return '—';
    const d = parseISO(quote.checkInDate);
    return isValid(d) ? format(d, 'd MMM yyyy') : quote.checkInDate;
  })();

  const checkOutLabel = (() => {
    if (!quote?.checkOutDate) return '—';
    const d = parseISO(quote.checkOutDate);
    return isValid(d) ? format(d, 'd MMM yyyy') : quote.checkOutDate;
  })();

  const totalAdults = (quote?.occupancies ?? []).reduce((sum, occ) => sum + occ.adults, 0);
  const isExpired = Boolean(quote && secondsLeft === 0);

  const handleReserve = useCallback(async () => {
    if (!quote || !guestDetails || isReserving || isExpired) return;
    setReserveError(null);
    setIsReserving(true);

    try {
      // Existing hotel-payment callable only — travellerId guests, no Flywire.
      const data = await reserveHotelBooking({
        rateToken: roomSelection?.rate.rateToken || quote.rateToken,
        hotelName,
        holderContact: guestDetails.holderContact,
        rooms: guestDetails.rooms.map((room) => ({
          guests: room.guests.map((guest) => ({
            travellerId: guest.travellerId,
            type: guest.type === 'child' ? 'child' : 'adult',
          })),
        })),
        language: 'en',
      });

      setPendingHotelOrder({
        orderId: data.orderId,
        bookingReference: data.bookingReference ?? null,
      });

      if (data.state === 'confirmed' || isHotelBookingConfirmed(data)) {
        setConfirmedHotelOrder(data);
        router.replace({
          pathname: '/hotel-confirmed',
          params: { orderId: data.orderId },
        });
        return;
      }

      if (data.state === 'booking' || shouldPollHotelReservation(data)) {
        router.replace({
          pathname: '/hotel-confirming',
          params: { orderId: data.orderId },
        });
        return;
      }

      if (isHotelOrderFailed(data)) {
        setReserveError(
          data.message?.trim() || 'We could not reserve this room. Please try another rate.',
        );
        return;
      }

      setReserveError(
        data.message?.trim() || `Unexpected reserve state: ${data.state || 'unknown'}.`,
      );
    } catch (err: unknown) {
      const errorObj = err as { code?: string; message?: string } | null;
      const code = (errorObj?.code || '').toLowerCase();
      const rawMessage = (errorObj?.message || '').trim();
      console.warn('[HotelReserve] reserveHotelBooking failed:', {
        code: errorObj?.code,
        message: errorObj?.message,
      });

      const missingFn =
        code.includes('not-found') || /not found|404|NOT_FOUND|does not exist/i.test(rawMessage);

      setReserveError(
        missingFn
          ? 'reserveHotelBooking is not deployed on hotel-payment yet. Deploy that codebase, then try again.'
          : rawMessage || 'Unable to reserve this room. Please try again.',
      );
    } finally {
      setIsReserving(false);
    }
  }, [guestDetails, hotelName, isExpired, isReserving, quote, roomSelection, router]);

  return (
    <View style={styles.root}>
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={[styles.scrollContent, { paddingHorizontal: inset }]}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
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

        <Text style={styles.pageTitle}>Reserve</Text>

        <View style={styles.stepperRow}>
          <View style={styles.stepPill}>
            <View style={styles.stepCircleDone}>
              <Feather name="check" size={11} color={colors.sand} />
            </View>
            <Text style={styles.stepLabelMuted}>Review</Text>
          </View>
          <Text style={styles.stepDot}>·</Text>
          <View style={styles.stepPill}>
            <View style={styles.stepCircleDone}>
              <Feather name="check" size={11} color={colors.sand} />
            </View>
            <Text style={styles.stepLabelMuted}>Guests</Text>
          </View>
          <Text style={styles.stepDot}>·</Text>
          <View style={styles.stepPill}>
            <View style={styles.stepCircleActive}>
              <Text style={styles.stepCircleNumber}>3</Text>
            </View>
            <Text style={styles.stepLabelActive}>Reserve</Text>
          </View>
        </View>

        {!quote || !guestDetails ? (
          <HotelSearchStateCard
            variant="empty"
            title="Reservation session missing"
            subtitle="Please review your room and guest details first."
            buttonLabel="Go Back"
            onChangeSearch={() => router.back()}
          />
        ) : (
          <>
            <View style={[styles.timerPill, isExpired && styles.timerPillExpired]}>
              <Feather name="clock" size={13} color={isExpired ? '#FFFFFF' : colors.forest} />
              <Text style={[styles.timerText, isExpired && styles.timerTextExpired]}>
                {isExpired ? 'Price expired' : `Price held for ${formatCountdown(secondsLeft)}`}
              </Text>
            </View>

            <View style={styles.whiteCard}>
              <Text style={styles.sectionLabel}>BOOKING SUMMARY</Text>
              <View style={styles.hotelBlock}>
                <Text style={styles.hotelName}>{hotelName}</Text>
                {starCount > 0 ? (
                  <View style={styles.starsRow}>
                    {Array.from({ length: starCount }).map((_, idx) => (
                      <Feather key={`star-${idx}`} name="star" size={13} color={colors.forest} />
                    ))}
                  </View>
                ) : null}
              </View>
              <View style={styles.divider} />
              <View style={styles.summaryField}>
                <Text style={styles.fieldLabel}>ROOM</Text>
                <Text style={styles.fieldValue}>
                  {quote.roomName || roomSelection?.room.roomName || 'Selected Room'}
                </Text>
              </View>
              <View style={styles.datesRow}>
                <View style={styles.dateCol}>
                  <Text style={styles.fieldLabel}>CHECK-IN</Text>
                  <Text style={styles.fieldValue}>{checkInLabel}</Text>
                </View>
                <View style={styles.dateCol}>
                  <Text style={styles.fieldLabel}>CHECK-OUT</Text>
                  <Text style={styles.fieldValue}>{checkOutLabel}</Text>
                </View>
              </View>
              <View style={styles.summaryField}>
                <Text style={styles.fieldLabel}>GUESTS</Text>
                <Text style={styles.fieldValue}>
                  {totalAdults} {totalAdults === 1 ? 'adult' : 'adults'}
                </Text>
              </View>
            </View>

            <View style={styles.softCard}>
              <View style={styles.bookedByHeader}>
                <Text style={styles.sectionLabel}>BOOKED BY</Text>
                <Pressable onPress={() => router.back()}>
                  <Text style={styles.editLink}>Edit</Text>
                </Pressable>
              </View>
              {leadGuestName ? <Text style={styles.bookedByName}>{leadGuestName}</Text> : null}
              <Text style={styles.bookedBySub}>{guestDetails.holderContact.email}</Text>
              <Text style={styles.bookedBySub}>
                +{guestDetails.holderContact.phone.countryCode}{' '}
                {guestDetails.holderContact.phone.number}
              </Text>
            </View>

            <View style={styles.whiteCard}>
              <Text style={styles.sectionLabel}>RATE SUMMARY</Text>
              {baseRateFormatted ? (
                <View style={styles.priceRow}>
                  <Text style={styles.priceLabel}>Room</Text>
                  <Text style={styles.priceValue}>{baseRateFormatted}</Text>
                </View>
              ) : null}
              {taxesAndFeesFormatted ? (
                <View style={styles.priceRow}>
                  <Text style={styles.priceLabel}>Taxes and fees</Text>
                  <Text style={styles.priceValue}>{taxesAndFeesFormatted}</Text>
                </View>
              ) : null}
              <View style={styles.divider} />
              <View style={styles.totalRow}>
                <Text style={styles.totalLabel}>Reservation total</Text>
                <Text style={styles.totalValue}>{totalFormatted}</Text>
              </View>
            </View>

            <View style={styles.whiteCard}>
              <View style={styles.noticeHeaderRow}>
                <View style={styles.lockWell}>
                  <Feather name="calendar" size={16} color={colors.forest} />
                </View>
                <Text style={styles.noticeHeaderText}>Reserve now — settle later</Text>
              </View>
              <Text style={styles.noticeBody}>
                We confirm the room with the hotel first. No card payment in this step.
              </Text>
            </View>

            {reserveError ? (
              <View style={styles.errorBanner}>
                <Feather name="alert-circle" size={16} color="#8B2635" />
                <Text style={styles.errorBannerText}>{reserveError}</Text>
              </View>
            ) : null}
          </>
        )}
      </ScrollView>

      {quote && guestDetails ? (
        <View style={[styles.bottomBar, { paddingHorizontal: inset, paddingBottom: 24 }]}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Reserve Room"
            disabled={isReserving || isExpired}
            onPress={() => void handleReserve()}
          >
            <View
              style={[styles.ctaButton, (isReserving || isExpired) && styles.ctaButtonDisabled]}
            >
              {isReserving ? (
                <ActivityIndicator size="small" color={colors.sand} />
              ) : (
                <View style={styles.ctaContent}>
                  <Feather name="check-circle" size={15} color={colors.sand} />
                  <Text style={styles.ctaButtonText}>Reserve Room</Text>
                </View>
              )}
            </View>
          </Pressable>
          <Text style={styles.bottomFootnote}>No payment required to confirm the room</Text>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.background },
  scroll: { flex: 1 },
  scrollContent: {
    paddingTop: 10,
    paddingBottom: 28,
    maxWidth: 560,
    width: '100%',
    alignSelf: 'center',
    gap: 14,
  },
  backPressable: { alignSelf: 'flex-start' },
  backRow: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 4 },
  backLabel: { fontFamily: fontFamily.manrope.medium, fontSize: 13, color: colors.forest },
  pageTitle: {
    fontFamily: fontFamily.cormorant.regular,
    fontSize: 32,
    lineHeight: 36,
    color: colors.forest,
  },
  stepperRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  stepPill: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  stepCircleDone: {
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: colors.forest,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepCircleActive: {
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: colors.forest,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepCircleNumber: {
    fontFamily: fontFamily.manrope.semibold,
    fontSize: 10,
    color: colors.sand,
  },
  stepLabelMuted: { fontFamily: fontFamily.manrope.regular, fontSize: 12, color: colors.muted },
  stepLabelActive: { fontFamily: fontFamily.manrope.semibold, fontSize: 12, color: colors.forest },
  stepDot: { fontSize: 12, color: colors.muted },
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
  timerPillExpired: { backgroundColor: '#B42318' },
  timerText: { fontFamily: fontFamily.manrope.semibold, fontSize: 12, color: colors.forest },
  timerTextExpired: { color: '#FFFFFF' },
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
    gap: 4,
  },
  sectionLabel: {
    fontFamily: fontFamily.manrope.semibold,
    fontSize: 10,
    letterSpacing: 0.8,
    color: colors.muted,
  },
  hotelBlock: { gap: 6 },
  hotelName: {
    fontFamily: fontFamily.cormorant.medium,
    fontSize: 22,
    lineHeight: 26,
    color: colors.forest,
  },
  starsRow: { flexDirection: 'row', alignItems: 'center', gap: 3 },
  divider: { height: StyleSheet.hairlineWidth, backgroundColor: colors.border },
  summaryField: { gap: 3 },
  fieldLabel: {
    fontFamily: fontFamily.manrope.semibold,
    fontSize: 10,
    letterSpacing: 0.7,
    color: colors.muted,
  },
  fieldValue: { fontFamily: fontFamily.manrope.medium, fontSize: 14, color: colors.forest },
  datesRow: { flexDirection: 'row', gap: 12 },
  dateCol: { flex: 1, gap: 3 },
  bookedByHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 4,
  },
  editLink: { fontFamily: fontFamily.manrope.medium, fontSize: 13, color: colors.forest },
  bookedByName: { fontFamily: fontFamily.manrope.semibold, fontSize: 14, color: colors.forest },
  bookedBySub: { fontFamily: fontFamily.manrope.regular, fontSize: 13, color: colors.muted },
  priceRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  priceLabel: { fontFamily: fontFamily.manrope.regular, fontSize: 14, color: colors.muted },
  priceValue: { fontFamily: fontFamily.manrope.medium, fontSize: 14, color: colors.forest },
  totalRow: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between' },
  totalLabel: { fontFamily: fontFamily.manrope.semibold, fontSize: 14, color: colors.forest },
  totalValue: {
    fontFamily: fontFamily.cormorant.medium,
    fontSize: 26,
    lineHeight: 28,
    color: colors.forest,
  },
  noticeHeaderRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  lockWell: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: '#EAE3D5',
    alignItems: 'center',
    justifyContent: 'center',
  },
  noticeHeaderText: {
    flex: 1,
    fontFamily: fontFamily.manrope.medium,
    fontSize: 14,
    color: colors.forest,
  },
  noticeBody: {
    fontFamily: fontFamily.manrope.regular,
    fontSize: 13,
    lineHeight: 19,
    color: colors.muted,
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    backgroundColor: '#FDECEC',
    borderWidth: 1,
    borderColor: '#F5C2C7',
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  errorBannerText: {
    flex: 1,
    fontFamily: fontFamily.manrope.medium,
    fontSize: 13,
    lineHeight: 18,
    color: '#8B2635',
  },
  bottomBar: {
    backgroundColor: '#FFFFFF',
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
    paddingTop: 12,
    paddingBottom: 18,
    gap: 8,
  },
  ctaButton: {
    backgroundColor: colors.forest,
    borderRadius: 10,
    minHeight: 50,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 20,
  },
  ctaButtonDisabled: { opacity: 0.55 },
  ctaContent: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  ctaButtonText: { fontFamily: fontFamily.manrope.semibold, fontSize: 15, color: colors.sand },
  bottomFootnote: {
    textAlign: 'center',
    fontFamily: fontFamily.manrope.regular,
    fontSize: 11,
    color: colors.muted,
  },
});
