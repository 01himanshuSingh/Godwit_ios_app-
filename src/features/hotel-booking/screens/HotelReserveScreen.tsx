import Feather from '@expo/vector-icons/Feather';
import { format, isValid, parseISO } from 'date-fns';
import { useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import {
  ActivityIndicator,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  getCheckoutIdempotencyKey,
  getSelectedRoomRateForCheckout,
  isCertPrepaidCheckout,
  regenerateCheckoutIdempotencyKey,
} from '@/features/hotel-booking/api/hotelAvailability';
import { getGuestDetailsDraft } from '@/features/hotel-booking/api/hotelBooking';
import { getSelectedHotelForDetails } from '@/features/hotel-booking/api/hotelDetails';
import {
  extractFrozenTotalString,
  extractHotelBookingError,
  getFrozenHotelQuote,
  isHotelBookingConfirmed,
  isHotelOrderFailed,
  reserveHotelBooking,
  setConfirmedHotelOrder,
  setFrozenHotelQuote,
  setPendingHotelOrder,
  shouldPollHotelReservation,
  type HotelBookingErrorReason,
  type HotelGuaranteeCard,
} from '@/features/hotel-booking/api/hotelPayment';
import {
  getActiveBookingQuote,
  getActiveQuoteSecondsLeft,
} from '@/features/hotel-booking/api/hotelPriceCheck';
import { parseRateAmount } from '@/features/hotel-booking/api/hotelSearch';
import { HotelSearchStateCard } from '@/features/hotel-booking/components/HotelSearchStateCard';
import { APP_HEADER_HEIGHT } from '@/features/home/components/HomeHeader';
import { useHomeTabBarBottomInset } from '@/features/home/components/HomeTabBar';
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

function detectCardType(digits: string): { code: string; label: string } {
  if (/^3[47]/.test(digits)) return { code: 'AX', label: 'Amex' };
  if (/^5[1-5]|^2[2-7]/.test(digits)) return { code: 'MC', label: 'Mastercard' };
  if (/^6(?:011|5)/.test(digits)) return { code: 'DS', label: 'Discover' };
  if (/^3(?:0[0-5]|[68])/.test(digits)) return { code: 'DC', label: 'Diners' };
  return { code: 'VI', label: 'Visa' };
}

function formatCardNumberDisplay(raw: string): string {
  const digits = raw.replace(/\D/g, '').slice(0, 19);
  return digits.replace(/(.{4})/g, '$1 ').trim();
}

function formatExpiryInput(raw: string): string {
  const digits = raw.replace(/\D/g, '').slice(0, 4);
  if (digits.length <= 2) return digits;
  return `${digits.slice(0, 2)}/${digits.slice(2)}`;
}

function splitHolderName(fullName: string): { givenName: string; surname: string } {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return { givenName: 'Guest', surname: 'Holder' };
  if (parts.length === 1) return { givenName: parts[0], surname: parts[0] };
  return { givenName: parts[0], surname: parts.slice(1).join(' ') };
}

function parseGuaranteeCard(
  holderName: string,
  cardNumberRaw: string,
  expiryRaw: string,
  cvvRaw: string,
  billing: {
    line1: string;
    city: string;
    stateProvinceCode: string;
    postalCode: string;
    countryCode: string;
  },
): { card: HotelGuaranteeCard | null; error: string | null } {
  const trimmedHolder = holderName.trim();
  const digits = cardNumberRaw.replace(/\D/g, '');
  const expMatch = expiryRaw.trim().match(/^(\d{2})\/(\d{2})$/);
  const cvv = cvvRaw.replace(/\D/g, '');
  const line1 = billing.line1.trim();
  const city = billing.city.trim();
  const stateProvinceCode = billing.stateProvinceCode.trim().toUpperCase();
  const postalCode = billing.postalCode.trim();
  const countryCode = billing.countryCode.trim().toUpperCase();

  if (trimmedHolder.length < 2) {
    return { card: null, error: 'Enter the cardholder name on the card.' };
  }
  if (digits.length < 13 || digits.length > 19) {
    return { card: null, error: 'Enter a valid card number.' };
  }
  if (!expMatch) {
    return { card: null, error: 'Enter card expiry as MM/YY.' };
  }
  const monthNum = Number(expMatch[1]);
  if (monthNum < 1 || monthNum > 12) {
    return { card: null, error: 'Enter a valid expiry month (01–12).' };
  }
  const fullYear = `20${expMatch[2]}`;
  if (cvv.length < 3 || cvv.length > 4) {
    return { card: null, error: 'Enter a valid 3- or 4-digit security code.' };
  }
  if (line1.length < 2) {
    return { card: null, error: 'Enter your billing street address.' };
  }
  if (city.length < 2) {
    return { card: null, error: 'Enter your billing city.' };
  }
  if (postalCode.length < 2) {
    return { card: null, error: 'Enter your billing postal code.' };
  }
  if (!/^[A-Z]{2}$/.test(countryCode)) {
    return { card: null, error: 'Enter a 2-letter billing country code (e.g. US, IN, GB).' };
  }

  const { code } = detectCardType(digits);
  const { givenName, surname } = splitHolderName(trimmedHolder);
  return {
    error: null,
    card: {
      cardTypeCode: code,
      cardNumber: digits,
      expiryDate: `${fullYear}-${expMatch[1]}`,
      cardSecurityCode: cvv,
      holderGivenName: givenName,
      holderSurname: surname,
      billingAddress: {
        line1,
        city,
        ...(stateProvinceCode ? { stateProvinceCode } : {}),
        postalCode,
        countryCode,
      },
    },
  };
}

type ReserveFieldKey =
  'holder' | 'number' | 'expiry' | 'cvv' | 'street' | 'city' | 'state' | 'postal' | 'country';

export function HotelReserveScreen() {
  const router = useRouter();
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const tabBarBottomInset = useHomeTabBarBottomInset();
  const inset = useMemo(() => homeContentInset(width), [width]);
  const isCompact = width < 360;

  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const cardSectionYRef = useRef(0);
  const fieldYOffsetsRef = useRef<Partial<Record<ReserveFieldKey, number>>>({});
  const numberInputRef = useRef<ComponentRef<typeof TextInput>>(null);
  const expiryInputRef = useRef<ComponentRef<typeof TextInput>>(null);
  const cvvInputRef = useRef<ComponentRef<typeof TextInput>>(null);
  const streetInputRef = useRef<ComponentRef<typeof TextInput>>(null);
  const cityInputRef = useRef<ComponentRef<typeof TextInput>>(null);
  const stateInputRef = useRef<ComponentRef<typeof TextInput>>(null);
  const postalInputRef = useRef<ComponentRef<typeof TextInput>>(null);
  const countryInputRef = useRef<ComponentRef<typeof TextInput>>(null);

  const [focusedField, setFocusedField] = useState<ReserveFieldKey | null>(null);
  const [showCvv, setShowCvv] = useState(false);
  const [keyboardHeight, setKeyboardHeight] = useState(0);

  useEffect(() => {
    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const showSub = Keyboard.addListener(showEvent, (event) => {
      setKeyboardHeight(event.endCoordinates.height);
    });
    const hideSub = Keyboard.addListener(hideEvent, () => {
      setKeyboardHeight(0);
    });
    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, []);

  const scrollToField = useCallback((field: ReserveFieldKey) => {
    const fieldOffset = fieldYOffsetsRef.current[field] ?? 0;
    const targetY = Math.max(0, cardSectionYRef.current + fieldOffset - 84);
    scrollRef.current?.scrollTo({ y: targetY, animated: true });
  }, []);

  const handleFieldFocus = useCallback(
    (field: ReserveFieldKey) => {
      setFocusedField(field);
      scrollToField(field);
      // Re-align after keyboard finishes opening on Android/iOS.
      setTimeout(() => {
        scrollToField(field);
      }, 180);
    },
    [scrollToField],
  );

  const handleFieldBlur = useCallback((field: ReserveFieldKey) => {
    setFocusedField((current) => (current === field ? null : current));
  }, []);

  const quote = getActiveBookingQuote();
  const guestDetails = getGuestDetailsDraft();
  const roomSelection = getSelectedRoomRateForCheckout();
  const selectedHotel = getSelectedHotelForDetails();

  const hotelName = roomSelection?.hotelName || selectedHotel?.name || 'Hotel';
  const starCount = Math.min(5, Math.max(0, Math.round(selectedHotel?.starRating ?? 0)));
  const isCertPrepaid = isCertPrepaidCheckout(quote) || isCertPrepaidCheckout(roomSelection?.rate);

  const [secondsLeft, setSecondsLeft] = useState<number>(() => getActiveQuoteSecondsLeft());

  useEffect(() => {
    if (!quote) return;
    const interval = setInterval(() => {
      setSecondsLeft(getActiveQuoteSecondsLeft());
    }, 1000);
    return () => clearInterval(interval);
  }, [quote]);

  const leadGuest = guestDetails?.rooms[0]?.guests[0];
  const leadGuestName = leadGuest
    ? `${leadGuest.givenName ?? ''} ${leadGuest.surname ?? ''}`.trim() || leadGuest.travellerId
    : '';

  // Guarantee card & billing address — kept strictly in component memory (never persisted or logged).
  const [cardHolderName, setCardHolderName] = useState(leadGuestName);
  const [cardNumber, setCardNumber] = useState('');
  const [cardExpiry, setCardExpiry] = useState('');
  const [cardCvv, setCardCvv] = useState('');
  const [billingLine1, setBillingLine1] = useState('');
  const [billingCity, setBillingCity] = useState('');
  const [billingState, setBillingState] = useState('');
  const [billingPostalCode, setBillingPostalCode] = useState('');
  const [billingCountryCode, setBillingCountryCode] = useState('US');

  const [isReserving, setIsReserving] = useState(false);
  const [reserveError, setReserveError] = useState<string | null>(null);
  const [reserveErrorReason, setReserveErrorReason] = useState<HotelBookingErrorReason | null>(
    null,
  );

  const currency = quote?.currency ?? quote?.priceBreakdown?.currency ?? 'USD';
  const totalRaw = quote?.priceBreakdown?.total ?? quote?.priceBreakdown?.payNow ?? quote?.total;
  const totalFormatted = formatMoney(totalRaw, currency) ?? '—';
  const baseRateFormatted = formatMoney(quote?.priceBreakdown?.baseRate, currency);
  const taxesNumeric = parseRateAmount(quote?.priceBreakdown?.taxes) ?? 0;
  const feesNumeric = parseRateAmount(quote?.priceBreakdown?.fees) ?? 0;
  const taxesAndFeesFormatted =
    taxesNumeric + feesNumeric > 0 ? formatMoney(taxesNumeric + feesNumeric, currency) : null;

  const cardBrandLabel =
    cardNumber.replace(/\D/g, '').length >= 2
      ? detectCardType(cardNumber.replace(/\D/g, '')).label
      : null;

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
    setReserveErrorReason(null);

    const parsedCard = parseGuaranteeCard(cardHolderName, cardNumber, cardExpiry, cardCvv, {
      line1: billingLine1,
      city: billingCity,
      stateProvinceCode: billingState,
      postalCode: billingPostalCode,
      countryCode: billingCountryCode,
    });
    if (parsedCard.error || !parsedCard.card) {
      setReserveError(parsedCard.error ?? 'Enter valid card details.');
      return;
    }

    const frozen = getFrozenHotelQuote();
    const acceptedTotal = extractFrozenTotalString(frozen, quote.total);
    if (!acceptedTotal) {
      setReserveError('Your locked price quote is missing. Return to review to refresh the price.');
      setReserveErrorReason('quote_expired');
      return;
    }

    setIsReserving(true);

    try {
      const idempotencyKey = getCheckoutIdempotencyKey();

      // Exact contract: same idempotencyKey as freeze, acceptedTotal from freeze, card in memory only.
      const data = await reserveHotelBooking({
        idempotencyKey,
        acceptedTotal,
        holderContact: {
          email: guestDetails.holderContact.email.trim(),
          phone: {
            countryCode: guestDetails.holderContact.phone.countryCode.replace(/\D/g, ''),
            number: guestDetails.holderContact.phone.number.replace(/\D/g, ''),
          },
        },
        rooms: guestDetails.rooms.map((room) => ({
          guests: room.guests.map((guest) => ({
            travellerId: guest.travellerId,
            type: guest.type === 'child' ? 'child' : 'adult',
          })),
        })),
        card: parsedCard.card,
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

      if (shouldPollHotelReservation(data)) {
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
      const parsed = extractHotelBookingError(err);
      // Never log card details; log only safe error reason.
      console.warn('[HotelReserve] reserveHotelBooking failed:', {
        reason: parsed.reason,
      });

      if (parsed.reason === 'quote_expired' || parsed.reason === 'quote_expiring_soon') {
        regenerateCheckoutIdempotencyKey();
        setFrozenHotelQuote(null);
      } else if (parsed.reason === 'price_mismatch' && parsed.updatedTotal && frozen) {
        setFrozenHotelQuote({
          ...frozen,
          total: parsed.updatedTotal,
          quote: frozen.quote
            ? { ...frozen.quote, total: parsed.updatedTotal }
            : { total: parsed.updatedTotal },
        });
      }

      setReserveErrorReason(parsed.reason);
      setReserveError(parsed.message);
    } finally {
      setIsReserving(false);
    }
  }, [
    billingCity,
    billingCountryCode,
    billingLine1,
    billingPostalCode,
    billingState,
    cardCvv,
    cardExpiry,
    cardHolderName,
    cardNumber,
    guestDetails,
    isExpired,
    isReserving,
    quote,
    router,
    setIsReserving,
    setReserveError,
    setReserveErrorReason,
  ]);

  return (
    <KeyboardAvoidingView
      style={styles.root}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      keyboardVerticalOffset={Platform.OS === 'ios' ? insets.top + APP_HEADER_HEIGHT : 0}
    >
      <ScrollView
        ref={scrollRef}
        style={styles.scroll}
        contentContainerStyle={[
          styles.scrollContent,
          {
            paddingHorizontal: inset,
            paddingBottom: keyboardHeight > 0 ? keyboardHeight + 48 : tabBarBottomInset,
          },
        ]}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'}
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
            title="Reservation Session Missing"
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

            <View
              style={styles.whiteCard}
              onLayout={(event) => {
                cardSectionYRef.current = event.nativeEvent.layout.y;
              }}
            >
              <View style={styles.cardHeaderRow}>
                <View style={styles.noticeHeaderRow}>
                  <View style={styles.lockWell}>
                    <Feather name="credit-card" size={16} color={colors.forest} />
                  </View>
                  <Text style={styles.noticeHeaderText}>
                    {isCertPrepaid ? 'Payment Card (Test)' : 'Guarantee Card'}
                  </Text>
                </View>
                {cardBrandLabel ? (
                  <View style={styles.cardBrandPill}>
                    <Text style={styles.cardBrandText}>{cardBrandLabel}</Text>
                  </View>
                ) : null}
              </View>
              <Text style={styles.noticeBody}>
                {isCertPrepaid
                  ? 'Enter a test card to complete this cert prepaid booking. Card details are never stored.'
                  : 'Required by the property to hold your room. Payment is settled at the property.'}
              </Text>

              <View
                style={styles.cardFieldGroup}
                onLayout={(event) => {
                  fieldYOffsetsRef.current.holder = event.nativeEvent.layout.y;
                }}
              >
                <Text
                  style={[
                    styles.cardFieldLabel,
                    focusedField === 'holder' && styles.cardFieldLabelFocused,
                  ]}
                >
                  Cardholder Name
                </Text>
                <TextInput
                  style={[styles.cardInput, focusedField === 'holder' && styles.cardInputFocused]}
                  value={cardHolderName}
                  onChangeText={(text) => {
                    setCardHolderName(text);
                    if (reserveError) setReserveError(null);
                  }}
                  onFocus={() => handleFieldFocus('holder')}
                  onBlur={() => handleFieldBlur('holder')}
                  autoCapitalize="words"
                  autoComplete="name"
                  returnKeyType="next"
                  blurOnSubmit={false}
                  onSubmitEditing={() => numberInputRef.current?.focus()}
                  editable={!isReserving}
                  placeholder="Name on card"
                  placeholderTextColor={colors.muted}
                  selectionColor={colors.forest}
                  cursorColor={colors.forest}
                  accessibilityLabel="Cardholder Name"
                />
              </View>

              <View
                style={styles.cardFieldGroup}
                onLayout={(event) => {
                  fieldYOffsetsRef.current.number = event.nativeEvent.layout.y;
                }}
              >
                <Text
                  style={[
                    styles.cardFieldLabel,
                    focusedField === 'number' && styles.cardFieldLabelFocused,
                  ]}
                >
                  Card Number
                </Text>
                <TextInput
                  ref={numberInputRef}
                  style={[
                    styles.cardInput,
                    styles.cardNumberInput,
                    focusedField === 'number' && styles.cardInputFocused,
                  ]}
                  value={cardNumber}
                  onChangeText={(text) => {
                    setCardNumber(formatCardNumberDisplay(text));
                    if (reserveError) setReserveError(null);
                  }}
                  onFocus={() => handleFieldFocus('number')}
                  onBlur={() => handleFieldBlur('number')}
                  keyboardType="number-pad"
                  autoComplete="cc-number"
                  returnKeyType="next"
                  blurOnSubmit={false}
                  onSubmitEditing={() => expiryInputRef.current?.focus()}
                  editable={!isReserving}
                  placeholder="4242 4242 4242 4242"
                  placeholderTextColor={colors.muted}
                  selectionColor={colors.forest}
                  cursorColor={colors.forest}
                  accessibilityLabel="Card Number"
                  maxLength={23}
                />
              </View>

              <View
                style={[styles.cardSplitRow, isCompact && styles.cardSplitRowCompact]}
                onLayout={(event) => {
                  const rowY = event.nativeEvent.layout.y;
                  fieldYOffsetsRef.current.expiry = rowY;
                  fieldYOffsetsRef.current.cvv = rowY;
                }}
              >
                <View style={[styles.cardFieldGroup, !isCompact && styles.cardHalfField]}>
                  <Text
                    style={[
                      styles.cardFieldLabel,
                      focusedField === 'expiry' && styles.cardFieldLabelFocused,
                    ]}
                  >
                    Expiry (MM/YY)
                  </Text>
                  <TextInput
                    ref={expiryInputRef}
                    style={[styles.cardInput, focusedField === 'expiry' && styles.cardInputFocused]}
                    value={cardExpiry}
                    onChangeText={(text) => {
                      const formatted = formatExpiryInput(text);
                      setCardExpiry(formatted);
                      if (reserveError) setReserveError(null);
                      if (formatted.length === 5) {
                        cvvInputRef.current?.focus();
                      }
                    }}
                    onFocus={() => handleFieldFocus('expiry')}
                    onBlur={() => handleFieldBlur('expiry')}
                    keyboardType="number-pad"
                    autoComplete="cc-exp"
                    returnKeyType="next"
                    blurOnSubmit={false}
                    onSubmitEditing={() => cvvInputRef.current?.focus()}
                    editable={!isReserving}
                    placeholder="08/28"
                    placeholderTextColor={colors.muted}
                    selectionColor={colors.forest}
                    cursorColor={colors.forest}
                    accessibilityLabel="Card Expiry"
                    maxLength={5}
                  />
                </View>

                <View style={[styles.cardFieldGroup, !isCompact && styles.cardHalfField]}>
                  <Text
                    style={[
                      styles.cardFieldLabel,
                      focusedField === 'cvv' && styles.cardFieldLabelFocused,
                    ]}
                  >
                    CVV / CVC
                  </Text>
                  <View
                    style={[
                      styles.cardInputWithIcon,
                      focusedField === 'cvv' && styles.cardInputFocused,
                    ]}
                  >
                    <TextInput
                      ref={cvvInputRef}
                      style={styles.cardInputInner}
                      value={cardCvv}
                      onChangeText={(text) => {
                        setCardCvv(text.replace(/\D/g, '').slice(0, 4));
                        if (reserveError) setReserveError(null);
                      }}
                      onFocus={() => handleFieldFocus('cvv')}
                      onBlur={() => handleFieldBlur('cvv')}
                      keyboardType="number-pad"
                      autoComplete="cc-csc"
                      secureTextEntry={!showCvv}
                      returnKeyType="next"
                      blurOnSubmit={false}
                      onSubmitEditing={() => streetInputRef.current?.focus()}
                      editable={!isReserving}
                      placeholder="123"
                      placeholderTextColor={colors.muted}
                      selectionColor={colors.forest}
                      cursorColor={colors.forest}
                      accessibilityLabel="Card Security Code"
                      maxLength={4}
                    />
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={showCvv ? 'Hide CVV' : 'Show CVV'}
                      hitSlop={10}
                      onPress={() => setShowCvv((prev) => !prev)}
                      style={styles.inputIconBtn}
                    >
                      <Feather name={showCvv ? 'eye-off' : 'eye'} size={16} color={colors.muted} />
                    </Pressable>
                  </View>
                </View>
              </View>

              <View style={styles.divider} />
              <Text style={styles.sectionLabel}>BILLING ADDRESS</Text>

              <View
                style={styles.cardFieldGroup}
                onLayout={(event) => {
                  fieldYOffsetsRef.current.street = event.nativeEvent.layout.y;
                }}
              >
                <Text
                  style={[
                    styles.cardFieldLabel,
                    focusedField === 'street' && styles.cardFieldLabelFocused,
                  ]}
                >
                  Street Address
                </Text>
                <TextInput
                  ref={streetInputRef}
                  style={[styles.cardInput, focusedField === 'street' && styles.cardInputFocused]}
                  value={billingLine1}
                  onChangeText={(text) => {
                    setBillingLine1(text);
                    if (reserveError) setReserveError(null);
                  }}
                  onFocus={() => handleFieldFocus('street')}
                  onBlur={() => handleFieldBlur('street')}
                  autoCapitalize="words"
                  autoComplete="street-address"
                  returnKeyType="next"
                  blurOnSubmit={false}
                  onSubmitEditing={() => cityInputRef.current?.focus()}
                  editable={!isReserving}
                  placeholder="123 Main St"
                  placeholderTextColor={colors.muted}
                  selectionColor={colors.forest}
                  cursorColor={colors.forest}
                  accessibilityLabel="Billing Street Address"
                />
              </View>

              <View
                style={[styles.cardSplitRow, isCompact && styles.cardSplitRowCompact]}
                onLayout={(event) => {
                  const rowY = event.nativeEvent.layout.y;
                  fieldYOffsetsRef.current.city = rowY;
                  fieldYOffsetsRef.current.state = rowY;
                }}
              >
                <View style={[styles.cardFieldGroup, !isCompact && styles.cardHalfField]}>
                  <Text
                    style={[
                      styles.cardFieldLabel,
                      focusedField === 'city' && styles.cardFieldLabelFocused,
                    ]}
                  >
                    City
                  </Text>
                  <TextInput
                    ref={cityInputRef}
                    style={[styles.cardInput, focusedField === 'city' && styles.cardInputFocused]}
                    value={billingCity}
                    onChangeText={(text) => {
                      setBillingCity(text);
                      if (reserveError) setReserveError(null);
                    }}
                    onFocus={() => handleFieldFocus('city')}
                    onBlur={() => handleFieldBlur('city')}
                    autoCapitalize="words"
                    returnKeyType="next"
                    blurOnSubmit={false}
                    onSubmitEditing={() => stateInputRef.current?.focus()}
                    editable={!isReserving}
                    placeholder="Miami"
                    placeholderTextColor={colors.muted}
                    selectionColor={colors.forest}
                    cursorColor={colors.forest}
                    accessibilityLabel="Billing City"
                  />
                </View>

                <View style={[styles.cardFieldGroup, !isCompact && styles.cardHalfField]}>
                  <Text
                    style={[
                      styles.cardFieldLabel,
                      focusedField === 'state' && styles.cardFieldLabelFocused,
                    ]}
                  >
                    State / Province
                  </Text>
                  <TextInput
                    ref={stateInputRef}
                    style={[styles.cardInput, focusedField === 'state' && styles.cardInputFocused]}
                    value={billingState}
                    onChangeText={(text) => {
                      setBillingState(text.toUpperCase().slice(0, 6));
                      if (reserveError) setReserveError(null);
                    }}
                    onFocus={() => handleFieldFocus('state')}
                    onBlur={() => handleFieldBlur('state')}
                    autoCapitalize="characters"
                    returnKeyType="next"
                    blurOnSubmit={false}
                    onSubmitEditing={() => postalInputRef.current?.focus()}
                    editable={!isReserving}
                    placeholder="FL"
                    placeholderTextColor={colors.muted}
                    selectionColor={colors.forest}
                    cursorColor={colors.forest}
                    accessibilityLabel="Billing State or Province"
                  />
                </View>
              </View>

              <View
                style={[styles.cardSplitRow, isCompact && styles.cardSplitRowCompact]}
                onLayout={(event) => {
                  const rowY = event.nativeEvent.layout.y;
                  fieldYOffsetsRef.current.postal = rowY;
                  fieldYOffsetsRef.current.country = rowY;
                }}
              >
                <View style={[styles.cardFieldGroup, !isCompact && styles.cardHalfField]}>
                  <Text
                    style={[
                      styles.cardFieldLabel,
                      focusedField === 'postal' && styles.cardFieldLabelFocused,
                    ]}
                  >
                    Postal Code
                  </Text>
                  <TextInput
                    ref={postalInputRef}
                    style={[styles.cardInput, focusedField === 'postal' && styles.cardInputFocused]}
                    value={billingPostalCode}
                    onChangeText={(text) => {
                      setBillingPostalCode(text);
                      if (reserveError) setReserveError(null);
                    }}
                    onFocus={() => handleFieldFocus('postal')}
                    onBlur={() => handleFieldBlur('postal')}
                    autoComplete="postal-code"
                    returnKeyType="next"
                    blurOnSubmit={false}
                    onSubmitEditing={() => countryInputRef.current?.focus()}
                    editable={!isReserving}
                    placeholder="33131"
                    placeholderTextColor={colors.muted}
                    selectionColor={colors.forest}
                    cursorColor={colors.forest}
                    accessibilityLabel="Billing Postal Code"
                  />
                </View>

                <View style={[styles.cardFieldGroup, !isCompact && styles.cardHalfField]}>
                  <Text
                    style={[
                      styles.cardFieldLabel,
                      focusedField === 'country' && styles.cardFieldLabelFocused,
                    ]}
                  >
                    Country (2-Letter)
                  </Text>
                  <TextInput
                    ref={countryInputRef}
                    style={[
                      styles.cardInput,
                      focusedField === 'country' && styles.cardInputFocused,
                    ]}
                    value={billingCountryCode}
                    onChangeText={(text) => {
                      setBillingCountryCode(
                        text
                          .replace(/[^a-zA-Z]/g, '')
                          .toUpperCase()
                          .slice(0, 2),
                      );
                      if (reserveError) setReserveError(null);
                    }}
                    onFocus={() => handleFieldFocus('country')}
                    onBlur={() => handleFieldBlur('country')}
                    autoCapitalize="characters"
                    returnKeyType="done"
                    onSubmitEditing={() => Keyboard.dismiss()}
                    editable={!isReserving}
                    placeholder="US"
                    placeholderTextColor={colors.muted}
                    selectionColor={colors.forest}
                    cursorColor={colors.forest}
                    accessibilityLabel="Billing Country Code"
                    maxLength={2}
                  />
                </View>
              </View>
            </View>

            {reserveError ? (
              <View style={styles.errorBanner}>
                <Feather name="alert-circle" size={16} color="#8B2635" />
                <View style={styles.errorBannerBody}>
                  <Text style={styles.errorBannerText}>{reserveError}</Text>
                  {reserveErrorReason === 'quote_expired' ||
                  reserveErrorReason === 'quote_expiring_soon' ? (
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => router.replace('/hotel-review')}
                      style={styles.errorRecoveryBtn}
                    >
                      <Text style={styles.errorRecoveryText}>Refresh Price →</Text>
                    </Pressable>
                  ) : reserveErrorReason === 'occupancy_mismatch' ||
                    reserveErrorReason === 'linked_traveller_required' ? (
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => router.back()}
                      style={styles.errorRecoveryBtn}
                    >
                      <Text style={styles.errorRecoveryText}>Review Guests →</Text>
                    </Pressable>
                  ) : null}
                </View>
              </View>
            ) : null}
            <View style={styles.checkoutCard}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={isCertPrepaid ? 'Pay Now (Test)' : 'Reserve Room'}
                disabled={isReserving || isExpired}
                onPress={() => {
                  Keyboard.dismiss();
                  void handleReserve();
                }}
                style={({ pressed }) => [
                  pressed && !(isReserving || isExpired) && styles.ctaPressed,
                ]}
              >
                <View
                  style={[styles.ctaButton, (isReserving || isExpired) && styles.ctaButtonDisabled]}
                >
                  {isReserving ? (
                    <ActivityIndicator size="small" color={colors.sand} />
                  ) : (
                    <View style={styles.ctaContent}>
                      <Feather name="check-circle" size={15} color={colors.sand} />
                      <Text style={styles.ctaButtonText}>
                        {isCertPrepaid ? 'Pay Now (Test)' : 'Reserve Room'}
                      </Text>
                    </View>
                  )}
                </View>
              </Pressable>
              <Text style={styles.bottomFootnote}>
                {isCertPrepaid
                  ? 'Test card · Pay now (test)'
                  : 'Card guarantees the reservation · Pay at property'}
              </Text>
            </View>
          </>
        )}
      </ScrollView>
    </KeyboardAvoidingView>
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
  noticeHeaderRow: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10 },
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
  cardHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  cardBrandPill: {
    backgroundColor: '#F3EFE6',
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  cardBrandText: {
    fontFamily: fontFamily.manrope.semibold,
    fontSize: 11,
    color: colors.forest,
  },
  cardFieldGroup: {
    gap: 6,
    marginTop: 4,
  },
  cardFieldLabel: {
    fontFamily: fontFamily.manrope.medium,
    fontSize: 12,
    color: colors.muted,
  },
  cardFieldLabelFocused: {
    color: colors.forest,
    fontFamily: fontFamily.manrope.semibold,
  },
  cardInput: {
    minHeight: 48,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 12,
    backgroundColor: '#FAF9F6',
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontFamily: fontFamily.manrope.medium,
    fontSize: 16,
    lineHeight: 20,
    color: colors.forest,
    includeFontPadding: false,
    textAlignVertical: 'center',
  },
  cardNumberInput: {
    letterSpacing: 0.6,
  },
  cardInputFocused: {
    borderColor: colors.forest,
    borderWidth: 1.5,
    backgroundColor: '#FFFFFF',
  },
  cardInputWithIcon: {
    minHeight: 48,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 12,
    backgroundColor: '#FAF9F6',
    flexDirection: 'row',
    alignItems: 'center',
    paddingLeft: 14,
    paddingRight: 8,
  },
  cardInputInner: {
    flex: 1,
    minWidth: 0,
    paddingVertical: 12,
    fontFamily: fontFamily.manrope.medium,
    fontSize: 16,
    lineHeight: 20,
    color: colors.forest,
    includeFontPadding: false,
    textAlignVertical: 'center',
  },
  inputIconBtn: {
    width: 34,
    height: 34,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardSplitRow: {
    flexDirection: 'row',
    gap: 10,
  },
  cardSplitRowCompact: {
    flexDirection: 'column',
  },
  cardHalfField: {
    flex: 1,
  },
  errorBannerBody: {
    flex: 1,
    gap: 6,
  },
  errorRecoveryBtn: {
    alignSelf: 'flex-start',
    paddingVertical: 4,
  },
  errorRecoveryText: {
    fontFamily: fontFamily.manrope.semibold,
    fontSize: 13,
    color: colors.forest,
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
  checkoutCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    padding: 16,
    gap: 10,
  },
  ctaPressed: { opacity: 0.88 },
  ctaButton: {
    backgroundColor: colors.forest,
    borderRadius: 999,
    minHeight: 52,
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
