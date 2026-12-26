import Feather from '@expo/vector-icons/Feather';
import { differenceInCalendarDays, format, isValid, parseISO } from 'date-fns';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { WebView } from 'react-native-webview';

import { getSelectedRoomRateForCheckout } from '@/features/hotel-booking/api/hotelAvailability';
import { getGuestDetailsDraft } from '@/features/hotel-booking/api/hotelBooking';
import { getSelectedHotelForDetails } from '@/features/hotel-booking/api/hotelDetails';
import {
  getHotelOrderStatus,
  getPendingHotelOrder,
  hotelConfirmationNumber,
  isHotelBookingConfirmed,
  isHotelOrderFailed,
  setConfirmedHotelOrder,
  shouldPollHotelReservation,
  type HotelOrderStatusResponse,
} from '@/features/hotel-booking/api/hotelPayment';
import { getActiveBookingQuote } from '@/features/hotel-booking/api/hotelPriceCheck';
import { HotelSearchStateCard } from '@/features/hotel-booking/components/HotelSearchStateCard';
import { useHomeTabBarBottomInset } from '@/features/home/components/HomeTabBar';
import { homeContentInset } from '@/features/home/layout/homeContentInset';
import { requestMainTab } from '@/features/home/tabBar/mainTabSelection';
import { colors } from '@/ui/tokens/colors';
import { fontFamily } from '@/ui/tokens/typography';

const POLL_INTERVAL_MS = 4000;

function formatStayDate(value?: string | null): string | null {
  if (!value) return null;
  const parsed = parseISO(value);
  return isValid(parsed) ? format(parsed, 'd MMM yyyy') : value;
}

function shortReference(value: string): string {
  const trimmed = value.trim();
  if (trimmed.length <= 12) return trimmed;
  return `${trimmed.slice(0, 8)}...`;
}

function countLabel(count: number, singular: string, plural: string): string {
  return `${count} ${count === 1 ? singular : plural}`;
}

function StepRow({ label, state }: { label: string; state: 'done' | 'active' | 'upcoming' }) {
  return (
    <View style={styles.stepRow}>
      <View
        style={[
          styles.stepIcon,
          state === 'done' && styles.stepIconDone,
          state === 'upcoming' && styles.stepIconUpcoming,
        ]}
      >
        {state === 'done' ? (
          <Feather name="check" size={12} color={colors.primaryForeground} />
        ) : state === 'active' ? (
          <ActivityIndicator size="small" color={colors.forest} />
        ) : null}
      </View>
      <Text style={[styles.stepLabel, state === 'upcoming' && styles.stepLabelUpcoming]}>
        {label}
      </Text>
    </View>
  );
}

export function HotelConfirmingScreen() {
  const router = useRouter();
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const tabBarBottomInset = useHomeTabBarBottomInset();
  const inset = homeContentInset(width);
  const params = useLocalSearchParams<{ orderId?: string | string[] }>();

  const pendingOrder = getPendingHotelOrder();
  const routeOrderId = Array.isArray(params.orderId) ? params.orderId[0] : params.orderId;
  const orderId = pendingOrder?.orderId || routeOrderId || null;

  const quote = getActiveBookingQuote();
  const guestDetails = getGuestDetailsDraft();
  const roomSelection = getSelectedRoomRateForCheckout();
  const selectedHotel = getSelectedHotelForDetails();

  const [order, setOrder] = useState<HotelOrderStatusResponse | null>(null);
  const [pollError, setPollError] = useState<string | null>(null);
  const [retryKey, setRetryKey] = useState(0);
  const [actionUrlDismissed, setActionUrlDismissed] = useState(false);

  const activePaymentActionUrl =
    order?.state === 'requires_action' && order.paymentActionUrl?.trim()
      ? order.paymentActionUrl.trim()
      : null;

  useEffect(() => {
    if (!orderId) return;

    let cancelled = false;

    async function poll() {
      while (!cancelled) {
        try {
          const next = await getHotelOrderStatus(orderId as string, true);
          if (cancelled) return;
          setOrder(next);
          setPollError(null);

          if (isHotelBookingConfirmed(next)) {
            setConfirmedHotelOrder(next);
            router.replace({
              pathname: '/hotel-confirmed',
              params: { orderId: orderId as string },
            });
            return;
          }

          if (isHotelOrderFailed(next) || !shouldPollHotelReservation(next)) {
            return;
          }
        } catch (err: unknown) {
          if (cancelled) return;
          const errorObj = err as { message?: string } | null;
          setPollError(errorObj?.message || 'We could not check this booking right now.');
        }

        await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS));
      }
    }

    void poll();
    return () => {
      cancelled = true;
    };
  }, [orderId, retryKey, router]);

  const hotelName =
    order?.hotelName || roomSelection?.hotelName || selectedHotel?.name || 'Your hotel';
  const checkIn = formatStayDate(order?.checkInDate || quote?.checkInDate);
  const checkOut = formatStayDate(order?.checkOutDate || quote?.checkOutDate);
  const nights =
    quote?.checkInDate && quote?.checkOutDate
      ? Math.max(
          0,
          differenceInCalendarDays(parseISO(quote.checkOutDate), parseISO(quote.checkInDate)),
        )
      : 0;
  const roomCount = guestDetails?.rooms.length || quote?.occupancies?.length || 1;
  const adultCount = (quote?.occupancies ?? []).reduce(
    (sum, occupancy) => sum + occupancy.adults,
    0,
  );

  const stayLine = [
    checkIn && checkOut ? `${checkIn} — ${checkOut}` : null,
    nights > 0 ? countLabel(nights, 'night', 'nights') : null,
  ]
    .filter(Boolean)
    .join(' · ');
  const partyLine = [
    countLabel(roomCount, 'room', 'rooms'),
    adultCount > 0 ? countLabel(adultCount, 'adult', 'adults') : null,
  ]
    .filter(Boolean)
    .join(' · ');

  const reference =
    order?.bookingReference || pendingOrder?.bookingReference || order?.orderId || orderId || '';
  const confirmed = isHotelBookingConfirmed(order);
  const confirmationNumber = hotelConfirmationNumber(order);
  const failed = isHotelOrderFailed(order);
  const reservationSubmitted = Boolean(order) || Boolean(orderId);

  const openTrips = () => {
    requestMainTab('trips');
    router.replace('/');
  };

  if (!orderId) {
    return (
      <View style={[styles.root, { paddingHorizontal: inset }]}>
        <HotelSearchStateCard
          variant="empty"
          title="Booking Session Missing"
          subtitle="Please reserve the room first."
          buttonLabel="Go Back"
          onChangeSearch={() => router.back()}
        />
      </View>
    );
  }

  if (failed) {
    const refunded = order?.state === 'refunded' || order?.state === 'failed_refunding';
    return (
      <View style={[styles.root, { paddingHorizontal: inset }]}>
        <HotelSearchStateCard
          variant="error"
          title={
            refunded ? 'This room is no longer available' : 'We could not confirm this booking'
          }
          buttonLabel="Back To Review"
          onRetry={() => router.replace('/hotel-review')}
        />
      </View>
    );
  }

  return (
    <View style={styles.root}>
      <ScrollView
        contentContainerStyle={[
          styles.content,
          {
            paddingHorizontal: inset,
            paddingBottom: Math.max(insets.bottom + 36, tabBarBottomInset),
          },
        ]}
        showsVerticalScrollIndicator={false}
      >
        <Text style={styles.title}>
          {confirmed ? 'Booking Confirmed' : 'Confirming Your Booking'}
        </Text>
        <Text style={styles.subtitle}>
          {confirmed
            ? 'Your reservation is confirmed.'
            : 'The hotel is confirming your reservation.\nThis usually takes a few moments.'}
        </Text>

        <View style={styles.card}>
          <Text style={styles.hotelName}>{hotelName}</Text>
          {stayLine ? <Text style={styles.meta}>{stayLine}</Text> : null}
          {partyLine ? <Text style={styles.meta}>{partyLine}</Text> : null}

          <View style={styles.referenceRow}>
            <Text style={styles.referenceLabel}>REFERENCE</Text>
            <Text style={styles.referenceValue}>{reference ? shortReference(reference) : '—'}</Text>
          </View>
          {confirmed && confirmationNumber ? (
            <Text style={styles.confirmationNumber}>Confirmation #{confirmationNumber}</Text>
          ) : null}
        </View>

        <View style={styles.card}>
          <StepRow label="Reservation submitted" state={reservationSubmitted ? 'done' : 'active'} />
          <StepRow
            label="Hotel confirming"
            state={confirmed ? 'done' : reservationSubmitted ? 'active' : 'upcoming'}
          />
          <StepRow label="Confirmation ready" state={confirmed ? 'done' : 'upcoming'} />
        </View>

        {pollError ? (
          <View style={styles.errorBlock}>
            <Text style={styles.errorText}>{pollError}</Text>
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                setPollError(null);
                setRetryKey((value) => value + 1);
              }}
              style={styles.retryPressable}
            >
              <Text style={styles.retryLabel}>Check Again</Text>
            </Pressable>
          </View>
        ) : null}

        {activePaymentActionUrl && actionUrlDismissed ? (
          <View style={styles.actionBanner}>
            <Text style={styles.actionBannerText}>
              Additional card verification is required to complete your reservation.
            </Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Complete Verification"
              onPress={() => setActionUrlDismissed(false)}
              style={styles.actionBannerBtn}
            >
              <Text style={styles.actionBannerBtnText}>Complete Verification</Text>
            </Pressable>
          </View>
        ) : null}

        <Text style={styles.footer}>
          Please keep the app open. You can also find this{'\n'}
          booking in{' '}
          <Text accessibilityRole="link" onPress={openTrips} style={styles.footerLink}>
            Trips
          </Text>
          .
        </Text>
      </ScrollView>

      <Modal
        visible={Boolean(activePaymentActionUrl) && !actionUrlDismissed}
        animationType="slide"
        onRequestClose={() => setActionUrlDismissed(true)}
      >
        <View style={[styles.webViewRoot, { paddingTop: insets.top }]}>
          <View style={styles.webViewHeader}>
            <Text style={styles.webViewTitle}>Card Verification</Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close Verification"
              onPress={() => setActionUrlDismissed(true)}
              style={styles.webViewCloseBtn}
            >
              <Feather name="x" size={20} color={colors.forest} />
            </Pressable>
          </View>
          {activePaymentActionUrl ? (
            <WebView
              source={{ uri: activePaymentActionUrl }}
              startInLoadingState
              renderLoading={() => (
                <View style={styles.webViewLoading}>
                  <ActivityIndicator size="large" color={colors.forest} />
                </View>
              )}
              style={styles.webView}
            />
          ) : null}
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
  content: {
    flexGrow: 1,
    paddingTop: 28,
    paddingBottom: 36,
  },
  title: {
    fontFamily: fontFamily.cormorant.medium,
    fontSize: 32,
    lineHeight: 38,
    color: colors.forest,
    textAlign: 'center',
  },
  subtitle: {
    marginTop: 8,
    fontFamily: fontFamily.manrope.regular,
    fontSize: 14,
    lineHeight: 20,
    color: colors.muted,
    textAlign: 'center',
  },
  card: {
    marginTop: 22,
    backgroundColor: colors.card,
    borderRadius: 18,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    paddingHorizontal: 18,
    paddingVertical: 16,
  },
  hotelName: {
    fontFamily: fontFamily.manrope.semibold,
    fontSize: 16,
    color: colors.forest,
  },
  meta: {
    marginTop: 4,
    fontFamily: fontFamily.manrope.regular,
    fontSize: 13,
    color: colors.muted,
  },
  referenceRow: {
    marginTop: 14,
    paddingTop: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  referenceLabel: {
    fontFamily: fontFamily.manrope.semibold,
    fontSize: 11,
    letterSpacing: 0.8,
    color: colors.fieldLabel,
  },
  referenceValue: {
    flexShrink: 1,
    fontFamily: fontFamily.manrope.medium,
    fontSize: 13,
    color: colors.forest,
  },
  confirmationNumber: {
    marginTop: 8,
    fontFamily: fontFamily.manrope.medium,
    fontSize: 13,
    color: colors.forest,
  },
  stepRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 36,
  },
  stepIcon: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 1.5,
    borderColor: colors.forest,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.card,
  },
  stepIconDone: {
    backgroundColor: colors.forest,
    borderColor: colors.forest,
  },
  stepIconUpcoming: {
    borderColor: colors.border,
  },
  stepLabel: {
    fontFamily: fontFamily.manrope.medium,
    fontSize: 15,
    color: colors.forest,
  },
  stepLabelUpcoming: {
    color: colors.muted,
  },
  errorBlock: {
    marginTop: 18,
    alignItems: 'center',
    gap: 8,
  },
  errorText: {
    fontFamily: fontFamily.manrope.regular,
    fontSize: 13,
    lineHeight: 18,
    color: colors.muted,
    textAlign: 'center',
  },
  retryPressable: {
    paddingVertical: 6,
    paddingHorizontal: 8,
  },
  retryLabel: {
    fontFamily: fontFamily.manrope.semibold,
    fontSize: 14,
    color: colors.forest,
  },
  footer: {
    marginTop: 'auto',
    paddingTop: 36,
    fontFamily: fontFamily.manrope.regular,
    fontSize: 13,
    lineHeight: 19,
    color: colors.muted,
    textAlign: 'center',
  },
  footerLink: {
    fontFamily: fontFamily.manrope.semibold,
    color: colors.forest,
    textDecorationLine: 'underline',
  },
  actionBanner: {
    marginTop: 18,
    backgroundColor: colors.card,
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    padding: 16,
    gap: 12,
    alignItems: 'center',
  },
  actionBannerText: {
    fontFamily: fontFamily.manrope.regular,
    fontSize: 13,
    lineHeight: 19,
    color: colors.forest,
    textAlign: 'center',
  },
  actionBannerBtn: {
    backgroundColor: colors.forest,
    borderRadius: 999,
    paddingHorizontal: 20,
    paddingVertical: 11,
  },
  actionBannerBtnText: {
    fontFamily: fontFamily.manrope.semibold,
    fontSize: 14,
    color: colors.sand,
  },
  webViewRoot: {
    flex: 1,
    backgroundColor: colors.background,
  },
  webViewHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
    backgroundColor: colors.card,
  },
  webViewTitle: {
    fontFamily: fontFamily.manrope.semibold,
    fontSize: 16,
    color: colors.forest,
  },
  webViewCloseBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  webView: {
    flex: 1,
  },
  webViewLoading: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.background,
  },
});
