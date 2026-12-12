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
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';

import { getSelectedRoomRateForCheckout } from '@/features/hotel-booking/api/hotelAvailability';
import { getGuestDetailsDraft } from '@/features/hotel-booking/api/hotelBooking';
import { getSelectedHotelForDetails } from '@/features/hotel-booking/api/hotelDetails';
import {
  createPaymentSession,
  getPendingHotelOrder,
  prepareHotelCheckout,
  setPendingHotelOrder,
  type FlywireSessionResponse,
} from '@/features/hotel-booking/api/hotelPayment';
import { getActiveBookingQuote } from '@/features/hotel-booking/api/hotelPriceCheck';
import { parseRateAmount } from '@/features/hotel-booking/api/hotelSearch';
import { FlywireCheckoutModal } from '@/features/hotel-booking/components/FlywireCheckoutModal';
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

export function HotelPaymentScreen() {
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

  // Optional billing address section state
  const [billingExpanded, setBillingExpanded] = useState(false);
  const [billingCountry, setBillingCountry] = useState('United States');
  const [billingStreet, setBillingStreet] = useState('');
  const [billingCity, setBillingCity] = useState('');
  const [billingState, setBillingState] = useState('');
  const [billingZip, setBillingZip] = useState('');

  // Flywire checkout session & order polling state
  const [orderId, setOrderId] = useState<string | null>(null);
  const [sessionData, setSessionData] = useState<FlywireSessionResponse | null>(null);
  const [showFlywire, setShowFlywire] = useState(false);
  const [isLaunching, setIsLaunching] = useState(false);
  const [paymentError, setPaymentError] = useState<string | null>(null);

  const currency = quote?.currency ?? quote?.priceBreakdown?.currency ?? 'USD';
  const payNowRaw = quote?.priceBreakdown?.payNow ?? quote?.total;
  const payNowFormatted = formatMoney(payNowRaw, currency) ?? '—';

  const baseRateFormatted = formatMoney(quote?.priceBreakdown?.baseRate, currency);
  const taxesNumeric = parseRateAmount(quote?.priceBreakdown?.taxes) ?? 0;
  const feesNumeric = parseRateAmount(quote?.priceBreakdown?.fees) ?? 0;
  const taxesAndFeesFormatted =
    taxesNumeric + feesNumeric > 0 ? formatMoney(taxesNumeric + feesNumeric, currency) : null;

  const leadGuest = guestDetails?.rooms[0]?.guests[0];
  const leadGuestName = leadGuest ? `${leadGuest.givenName} ${leadGuest.surname}`.trim() : '';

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

  const handlePayNow = useCallback(async () => {
    if (!quote || !guestDetails || isLaunching || isExpired) return;
    setPaymentError(null);
    setIsLaunching(true);

    try {
      let currentOrderId = orderId;
      if (!currentOrderId) {
        const order = await prepareHotelCheckout({
          rateToken: roomSelection?.rate.rateToken || quote.rateToken,
          hotelName,
          holderContact: guestDetails.holderContact,
          rooms: guestDetails.rooms,
          language: 'en',
        });
        currentOrderId = order.orderId;
        setOrderId(currentOrderId);
        setPendingHotelOrder({
          orderId: currentOrderId,
          bookingReference: order.bookingReference ?? null,
        });
      }

      const session = await createPaymentSession(currentOrderId);
      setSessionData(session);
      setShowFlywire(true);
    } catch (err: unknown) {
      const errorObj = err as { code?: string; message?: string; details?: unknown } | null;
      console.warn('[HotelPayment] checkout failed:', {
        code: errorObj?.code,
        message: errorObj?.message,
        details: errorObj?.details,
        hasOrderId: Boolean(orderId),
        rateTokenLength: quote.rateToken?.length ?? 0,
        roomsCount: guestDetails.rooms.length,
        guestsPerRoom: guestDetails.rooms.map((r) => r.guests.length),
        phoneCodeLen: guestDetails.holderContact.phone.countryCode.length,
        phoneNumLen: guestDetails.holderContact.phone.number.length,
      });
      setPaymentError(errorObj?.message || 'Unable to start payment session. Please try again.');
    } finally {
      setIsLaunching(false);
    }
  }, [guestDetails, hotelName, isExpired, isLaunching, orderId, quote, roomSelection]);

  const handleCheckoutEnd = useCallback(() => {
    setShowFlywire(false);
    if (!orderId) return;

    setPendingHotelOrder({
      orderId,
      bookingReference: getPendingHotelOrder()?.bookingReference ?? null,
    });
    router.replace({
      pathname: '/hotel-confirming',
      params: { orderId },
    });
  }, [orderId, router]);

  const handleCheckoutError = useCallback((message: string) => {
    setShowFlywire(false);
    setPaymentError(message || 'Payment could not be completed. Please try again.');
  }, []);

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
          accessibilityLabel="Go back"
          onPress={() => router.back()}
          style={styles.backPressable}
        >
          <View style={styles.backRow}>
            <Feather name="arrow-left" size={16} color={colors.forest} />
            <Text style={styles.backLabel}>Back</Text>
          </View>
        </Pressable>

        <Text style={styles.pageTitle}>Pay</Text>

        {/* Stepper Pills */}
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
            <Text style={styles.stepLabelActive}>Pay</Text>
          </View>
        </View>

        {!quote || !guestDetails ? (
          <HotelSearchStateCard
            variant="empty"
            title="Checkout session missing"
            subtitle="Please review your room and guest details first."
            buttonLabel="Go back"
            onChangeSearch={() => router.back()}
          />
        ) : (
          <>
            {/* Countdown Pill */}
            <View style={[styles.timerPill, isExpired && styles.timerPillExpired]}>
              <Feather name="clock" size={13} color={isExpired ? '#FFFFFF' : colors.forest} />
              <Text style={[styles.timerText, isExpired && styles.timerTextExpired]}>
                {isExpired ? 'Price expired' : `Price held for ${formatCountdown(secondsLeft)}`}
              </Text>
            </View>

            {/* Booking Summary Card */}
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

            {/* Booked By Card */}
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

            {/* Collapsible Optional Billing Address Card */}
            <View style={styles.whiteCard}>
              <Pressable
                accessibilityRole="button"
                onPress={() => setBillingExpanded((prev) => !prev)}
                style={styles.billingHeader}
              >
                <View style={styles.billingTitleRow}>
                  <Text style={styles.sectionLabel}>BILLING ADDRESS</Text>
                  <View style={styles.optionalPill}>
                    <Text style={styles.optionalPillText}>Optional</Text>
                  </View>
                </View>
                <Feather
                  name={billingExpanded ? 'chevron-up' : 'chevron-down'}
                  size={17}
                  color={colors.forest}
                />
              </Pressable>

              {billingExpanded ? (
                <View style={styles.billingFields}>
                  <View style={styles.inputGroup}>
                    <Text style={styles.fieldLabel}>COUNTRY</Text>
                    <TextInput
                      value={billingCountry}
                      onChangeText={setBillingCountry}
                      placeholder="Country"
                      placeholderTextColor={colors.muted}
                      style={styles.input}
                    />
                  </View>
                  <View style={styles.inputGroup}>
                    <Text style={styles.fieldLabel}>ADDRESS</Text>
                    <TextInput
                      value={billingStreet}
                      onChangeText={setBillingStreet}
                      placeholder="Street address"
                      placeholderTextColor={colors.muted}
                      style={styles.input}
                    />
                  </View>
                  <View style={styles.inputGroup}>
                    <Text style={styles.fieldLabel}>CITY</Text>
                    <TextInput
                      value={billingCity}
                      onChangeText={setBillingCity}
                      placeholder="City"
                      placeholderTextColor={colors.muted}
                      style={styles.input}
                    />
                  </View>
                  <View style={styles.twoColRow}>
                    <View style={styles.halfCol}>
                      <Text style={styles.fieldLabel}>STATE</Text>
                      <TextInput
                        value={billingState}
                        onChangeText={setBillingState}
                        placeholder="FL"
                        placeholderTextColor={colors.muted}
                        style={styles.input}
                      />
                    </View>
                    <View style={styles.halfCol}>
                      <Text style={styles.fieldLabel}>ZIP CODE</Text>
                      <TextInput
                        value={billingZip}
                        onChangeText={setBillingZip}
                        placeholder="33131"
                        placeholderTextColor={colors.muted}
                        keyboardType="numbers-and-punctuation"
                        style={styles.input}
                      />
                    </View>
                  </View>
                </View>
              ) : null}
            </View>

            {/* Payment Summary Card */}
            <View style={styles.whiteCard}>
              <Text style={styles.sectionLabel}>PAYMENT SUMMARY</Text>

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
                <Text style={styles.totalLabel}>Total to pay now</Text>
                <Text style={styles.totalValue}>{payNowFormatted}</Text>
              </View>
            </View>

            {/* Flywire Secure Payment Card */}
            <View style={styles.whiteCard}>
              <View style={styles.flywireHeaderRow}>
                <View style={styles.lockWell}>
                  <Feather name="lock" size={16} color={colors.forest} />
                </View>
                <Text style={styles.flywireHeaderText}>Secure payment powered by Flywire</Text>
              </View>

              <View style={styles.flywirePreviewBox}>
                <Text style={styles.flywirePreviewText}>Secure card form (Flywire)</Text>
              </View>

              <View style={styles.secureInlineRow}>
                <Feather name="shield" size={13} color={colors.muted} />
                <Text style={styles.secureText}>Secure and encrypted payment</Text>
              </View>
            </View>

            {paymentError ? (
              <View style={styles.errorBanner}>
                <Feather name="alert-circle" size={16} color="#8B2635" />
                <Text style={styles.errorBannerText}>{paymentError}</Text>
              </View>
            ) : null}
          </>
        )}
      </ScrollView>

      {/* Sticky Bottom CTA */}
      {quote && guestDetails ? (
        <View style={[styles.bottomBar, { paddingHorizontal: inset }]}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Pay ${payNowFormatted}`}
            disabled={isLaunching || isExpired}
            onPress={() => void handlePayNow()}
          >
            <View
              style={[styles.ctaButton, (isLaunching || isExpired) && styles.ctaButtonDisabled]}
            >
              {isLaunching ? (
                <ActivityIndicator size="small" color={colors.sand} />
              ) : (
                <View style={styles.ctaContent}>
                  <Feather name="lock" size={15} color={colors.sand} />
                  <Text style={styles.ctaButtonText}>Pay {payNowFormatted}</Text>
                </View>
              )}
            </View>
          </Pressable>

          <Text style={styles.bottomFootnote}>Secure and encrypted payment</Text>
        </View>
      ) : null}

      {/* Flywire Checkout V2 WebView Modal */}
      <FlywireCheckoutModal
        visible={showFlywire}
        sessionData={sessionData}
        onCheckoutEnd={() => void handleCheckoutEnd()}
        onCheckoutError={handleCheckoutError}
        onClose={() => setShowFlywire(false)}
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
    paddingBottom: 28,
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
  pageTitle: {
    fontFamily: fontFamily.cormorant.regular,
    fontSize: 32,
    lineHeight: 36,
    color: colors.forest,
  },
  stepperRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  stepPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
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
  stepLabelMuted: {
    fontFamily: fontFamily.manrope.regular,
    fontSize: 12,
    color: colors.muted,
  },
  stepLabelActive: {
    fontFamily: fontFamily.manrope.semibold,
    fontSize: 12,
    color: colors.forest,
  },
  stepDot: {
    fontSize: 12,
    color: colors.muted,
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
    backgroundColor: '#B42318',
  },
  timerText: {
    fontFamily: fontFamily.manrope.semibold,
    fontSize: 12,
    color: colors.forest,
  },
  timerTextExpired: {
    color: '#FFFFFF',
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
    gap: 4,
  },
  sectionLabel: {
    fontFamily: fontFamily.manrope.semibold,
    fontSize: 10,
    letterSpacing: 0.8,
    color: colors.muted,
  },
  hotelBlock: {
    gap: 6,
  },
  hotelName: {
    fontFamily: fontFamily.cormorant.medium,
    fontSize: 22,
    lineHeight: 26,
    color: colors.forest,
  },
  starsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
  },
  divider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: colors.border,
  },
  summaryField: {
    gap: 3,
  },
  fieldLabel: {
    fontFamily: fontFamily.manrope.semibold,
    fontSize: 10,
    letterSpacing: 0.7,
    color: colors.muted,
  },
  fieldValue: {
    fontFamily: fontFamily.manrope.medium,
    fontSize: 14,
    color: colors.forest,
  },
  datesRow: {
    flexDirection: 'row',
    gap: 12,
  },
  dateCol: {
    flex: 1,
    gap: 3,
  },
  bookedByHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 4,
  },
  editLink: {
    fontFamily: fontFamily.manrope.medium,
    fontSize: 13,
    color: colors.forest,
  },
  bookedByName: {
    fontFamily: fontFamily.manrope.semibold,
    fontSize: 14,
    color: colors.forest,
  },
  bookedBySub: {
    fontFamily: fontFamily.manrope.regular,
    fontSize: 13,
    color: colors.muted,
  },
  billingHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  billingTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  optionalPill: {
    backgroundColor: '#EAE3D5',
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  optionalPillText: {
    fontFamily: fontFamily.manrope.medium,
    fontSize: 11,
    color: colors.forest,
  },
  billingFields: {
    gap: 12,
    marginTop: 4,
  },
  inputGroup: {
    gap: 6,
  },
  input: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 10,
    paddingHorizontal: 12,
    minHeight: 44,
    fontFamily: fontFamily.manrope.regular,
    fontSize: 14,
    color: colors.forest,
  },
  twoColRow: {
    flexDirection: 'row',
    gap: 10,
  },
  halfCol: {
    flex: 1,
    gap: 6,
  },
  priceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  priceLabel: {
    fontFamily: fontFamily.manrope.regular,
    fontSize: 14,
    color: colors.muted,
  },
  priceValue: {
    fontFamily: fontFamily.manrope.medium,
    fontSize: 14,
    color: colors.forest,
  },
  totalRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
  },
  totalLabel: {
    fontFamily: fontFamily.manrope.semibold,
    fontSize: 14,
    color: colors.forest,
  },
  totalValue: {
    fontFamily: fontFamily.cormorant.medium,
    fontSize: 26,
    lineHeight: 28,
    color: colors.forest,
  },
  flywireHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  lockWell: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: '#EAE3D5',
    alignItems: 'center',
    justifyContent: 'center',
  },
  flywireHeaderText: {
    flex: 1,
    fontFamily: fontFamily.manrope.medium,
    fontSize: 14,
    color: colors.forest,
  },
  flywirePreviewBox: {
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.card,
    paddingVertical: 38,
    alignItems: 'center',
    justifyContent: 'center',
  },
  flywirePreviewText: {
    fontFamily: fontFamily.manrope.regular,
    fontSize: 13,
    color: colors.muted,
  },
  secureInlineRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  secureText: {
    fontFamily: fontFamily.manrope.regular,
    fontSize: 12,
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
  ctaButtonDisabled: {
    opacity: 0.55,
  },
  ctaContent: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  ctaButtonText: {
    fontFamily: fontFamily.manrope.semibold,
    fontSize: 15,
    color: colors.sand,
  },
  bottomFootnote: {
    textAlign: 'center',
    fontFamily: fontFamily.manrope.regular,
    fontSize: 11,
    color: colors.muted,
  },
});
