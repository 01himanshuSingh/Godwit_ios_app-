import Feather from '@expo/vector-icons/Feather';
import { useQuery } from '@tanstack/react-query';
import * as Clipboard from 'expo-clipboard';
import { differenceInCalendarDays, format, isValid, parseISO } from 'date-fns';
import { Image } from 'expo-image';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Linking,
  Modal,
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
  cancelHotelBooking,
  getConfirmedHotelOrder,
  hotelConfirmationNumber,
  previewHotelCancel,
  resolveHotelOrderSaleId,
  setConfirmedHotelOrder,
  type HotelOrderStatusResponse,
  type PreviewHotelCancelResponse,
} from '@/features/hotel-booking/api/hotelPayment';
import { getActiveBookingQuote } from '@/features/hotel-booking/api/hotelPriceCheck';
import { parseRateAmount, type HotelAddress } from '@/features/hotel-booking/api/hotelSearch';
import { HotelSearchStateCard } from '@/features/hotel-booking/components/HotelSearchStateCard';
import { homeContentInset } from '@/features/home/layout/homeContentInset';
import { requestMainTab } from '@/features/home/tabBar/mainTabSelection';
import { downloadSaleVoucherPdf, getSaleVoucherPdf } from '@/lib/firebase/sales/getSaleVoucherPdf';
import { useActiveClientProfile } from '@/lib/session/useActiveClientProfile';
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

function formatStayDay(value?: string | null): string | null {
  if (!value) return null;
  const parsed = parseISO(value);
  return isValid(parsed) ? format(parsed, 'EEE d MMM yyyy') : value;
}

function formatLongDay(value?: string | null): string | null {
  if (!value) return null;
  const parsed = parseISO(value);
  return isValid(parsed) ? format(parsed, 'd MMMM yyyy') : value;
}

function formatAddress(address?: HotelAddress | null): string | null {
  if (!address) return null;
  const line = [
    address.line1,
    address.line2,
    address.city,
    [address.stateProvinceCode, address.postalCode].filter(Boolean).join(' '),
    address.countryCode,
  ]
    .map((part) => (typeof part === 'string' ? part.trim() : ''))
    .filter(Boolean)
    .join(', ');
  return line || null;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function readString(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

function readBoolean(value: unknown): boolean | null {
  return typeof value === 'boolean' ? value : null;
}

function rateBadgeLabel(rateName?: string | null): string | null {
  if (!rateName) return null;
  if (/flexible/i.test(rateName)) return 'Flexible';
  if (/non[\s-]?refundable/i.test(rateName)) return 'Non-refundable';
  return null;
}

function shortId(value: string, keep = 18): string {
  const trimmed = value.trim();
  if (trimmed.length <= keep) return trimmed;
  return `${trimmed.slice(0, keep)}...`;
}

export function HotelConfirmedScreen() {
  const router = useRouter();
  const { width } = useWindowDimensions();
  const inset = homeContentInset(width);
  const params = useLocalSearchParams<{ orderId?: string | string[] }>();
  const routeOrderId = Array.isArray(params.orderId) ? params.orderId[0] : params.orderId;
  const { profile, isHydrating } = useActiveClientProfile();
  const adminId = profile?.adminId?.trim() ?? '';
  const clientId = profile?.clientId?.trim() ?? '';

  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [voucherBusy, setVoucherBusy] = useState(false);

  const order: HotelOrderStatusResponse | null = getConfirmedHotelOrder();
  const [cancelPreviewLoading, setCancelPreviewLoading] = useState(false);
  const [cancelPreview, setCancelPreview] = useState<PreviewHotelCancelResponse | null>(null);
  const [cancelSubmitting, setCancelSubmitting] = useState(false);
  const [isCanceled, setIsCanceled] = useState(
    () => order?.state === 'canceled' || order?.state === 'cancelled',
  );
  const quote = getActiveBookingQuote();
  const guestDetails = getGuestDetailsDraft();
  const roomSelection = getSelectedRoomRateForCheckout();
  const selectedHotel = getSelectedHotelForDetails();

  const orderQuote = order?.quote;
  const confirmationNumber = hotelConfirmationNumber(order);
  const bookingReference = order?.bookingReference || routeOrderId || order?.orderId || '';

  const saleIdQuery = useQuery({
    queryKey: ['hotel-booking', 'confirmed-sale-id', order],
    queryFn: () => resolveHotelOrderSaleId(order),
    enabled: Boolean(order),
    staleTime: Infinity,
  });
  const saleId = saleIdQuery.data?.trim() || null;

  const voucherScopeReady = Boolean(adminId && clientId && saleId) && !isHydrating;
  const voucherQuery = useQuery({
    queryKey: ['hotel-booking', 'confirmed-voucher', adminId, clientId, saleId],
    queryFn: () => getSaleVoucherPdf(adminId, clientId, saleId as string),
    enabled: voucherScopeReady,
    retry: 2,
    // Soft-poll while Cloud worker stamps sale.confirmationDoc.
    refetchInterval: (query) => {
      const url = query.state.data?.voucherUrl?.trim();
      if (voucherScopeReady && !url) return 4000;
      return false;
    },
  });

  const voucherUrl = voucherQuery.data?.voucherUrl?.trim() || null;
  const preparingVoucher = voucherScopeReady && !voucherUrl;

  const hotelName =
    orderQuote?.hotelName ||
    order?.hotelName ||
    roomSelection?.hotelName ||
    selectedHotel?.name ||
    'Your hotel';
  const checkInDate = orderQuote?.checkInDate || order?.checkInDate || quote?.checkInDate || null;
  const checkOutDate =
    orderQuote?.checkOutDate || order?.checkOutDate || quote?.checkOutDate || null;
  const nights =
    checkInDate && checkOutDate
      ? Math.max(0, differenceInCalendarDays(parseISO(checkOutDate), parseISO(checkInDate)))
      : 0;

  const roomName =
    orderQuote?.roomName || roomSelection?.room.roomName || quote?.roomName || 'Room';
  const rateName = orderQuote?.rateName || roomSelection?.rate.rateName || quote?.rateName || null;
  const bedding = roomSelection?.room.bedding || quote?.bedding || null;
  const roomDescription = roomSelection?.room.roomDescription || quote?.roomDescription || null;
  const hotelImage = roomSelection?.room.images?.[0] || selectedHotel?.thumbnails?.[0] || null;
  const addressLabel = formatAddress(selectedHotel?.address);
  const starCount = Math.min(5, Math.max(0, Math.round(selectedHotel?.starRating ?? 0)));

  const currency = orderQuote?.currency || order?.currency || quote?.currency || 'USD';
  const reservationTotal =
    orderQuote?.total ??
    orderQuote?.payNow ??
    order?.total ??
    quote?.priceBreakdown?.total ??
    quote?.priceBreakdown?.payNow ??
    quote?.total;

  const cancellation = (() => {
    const fromOrder = asRecord(orderQuote?.cancellationPolicy);
    const fromQuote = asRecord(quote?.cancellationPolicy);
    const fromRate = asRecord(roomSelection?.rate.cancellationPolicy);
    const source = fromOrder || fromQuote || fromRate;
    if (!source) return null;

    const isRefundable =
      readBoolean(source.isRefundable) ??
      (typeof roomSelection?.rate.cancellationPolicy?.isRefundable === 'boolean'
        ? roomSelection.rate.cancellationPolicy.isRefundable
        : null);
    const freeUntil =
      readString(source.freeCancellationUntil) ||
      roomSelection?.rate.cancellationPolicy?.freeCancellationUntil ||
      null;
    const description =
      readString(source.description) || roomSelection?.rate.cancellationPolicy?.description || null;

    return {
      isRefundable,
      freeUntil,
      description,
    };
  })();

  const guestLines =
    guestDetails?.rooms.flatMap((room, roomIndex) =>
      room.guests.map((guest, guestIndex) => {
        const name = `${guest.givenName ?? ''} ${guest.surname ?? ''}`.trim();
        return `Room ${roomIndex + 1}: ${name || guest.travellerId || `Guest ${guestIndex + 1}`} · Adult`;
      }),
    ) ?? [];

  const phoneLabel = guestDetails
    ? `+${guestDetails.holderContact.phone.countryCode} ${guestDetails.holderContact.phone.number}`
    : null;

  const mapsUrl = (() => {
    if (selectedHotel?.location) {
      return `https://www.google.com/maps/search/?api=1&query=${selectedHotel.location.lat},${selectedHotel.location.lng}`;
    }
    if (addressLabel) {
      return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(addressLabel)}`;
    }
    return null;
  })();

  const copyValue = async (key: string, value: string) => {
    try {
      await Clipboard.setStringAsync(value);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((current) => (current === key ? null : current)), 1600);
    } catch {
      Alert.alert('Copy failed', 'Could not copy this value.');
    }
  };

  const closeToTrips = () => {
    requestMainTab('trips');
    router.replace('/');
  };

  /** Step 1 of cancel: preview cancellation fees/terms via `previewHotelCancel`. */
  const handlePreviewCancel = async () => {
    const orderId = order?.orderId?.trim();
    if (!orderId || cancelPreviewLoading || isCanceled) return;
    setCancelPreviewLoading(true);
    try {
      const preview = await previewHotelCancel(orderId);
      setCancelPreview(preview);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message.replace(/^FirebaseError:\s*/i, '').trim() : '';
      Alert.alert(
        'Cancellation',
        msg || 'Unable to load cancellation details right now. Please try again.',
      );
    } finally {
      setCancelPreviewLoading(false);
    }
  };

  /** Step 2 of cancel: confirm cancellation via `cancelHotelBooking`. */
  const handleConfirmCancel = async () => {
    const orderId = order?.orderId?.trim();
    if (!orderId || cancelSubmitting) return;
    setCancelSubmitting(true);
    try {
      const res = await cancelHotelBooking(orderId);
      setIsCanceled(true);
      if (order) {
        setConfirmedHotelOrder({ ...order, state: res.state || 'canceled' });
      }
      setCancelPreview(null);
      Alert.alert(
        'Reservation Canceled',
        res.message?.trim() || 'Your hotel reservation has been canceled.',
      );
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message.replace(/^FirebaseError:\s*/i, '').trim() : '';
      Alert.alert(
        'Cancellation Failed',
        msg || 'We could not cancel this reservation right now. Please contact Godwit.',
      );
    } finally {
      setCancelSubmitting(false);
    }
  };

  /** Open active trip detail for this sale (same card path as Home → View Trip). */
  const openActiveTrip = () => {
    const tripSaleId = saleId?.trim() || '';
    if (!tripSaleId || !adminId || !clientId) {
      Alert.alert('Trip', 'This trip is still being prepared. Please try again in a moment.');
      return;
    }
    router.replace({
      pathname: '/trips/[saleId]',
      params: {
        saleId: tripSaleId,
        adminId,
        clientId,
      },
    });
  };

  const downloadVoucher = async () => {
    if (voucherBusy) return;

    if (voucherUrl) {
      setVoucherBusy(true);
      try {
        await downloadSaleVoucherPdf(voucherUrl, hotelName || 'hotel-voucher');
      } catch {
        Alert.alert('Voucher', 'Could not download the voucher PDF. Please try again.');
      } finally {
        setVoucherBusy(false);
      }
      return;
    }

    if (preparingVoucher || voucherQuery.isFetching) {
      Alert.alert(
        'Preparing voucher',
        'Your voucher PDF is being generated. Please try again in a moment.',
      );
      void voucherQuery.refetch();
      return;
    }

    if (!adminId || !clientId) {
      Alert.alert('Voucher', 'Account details are missing. Please sign in again.');
      return;
    }

    if (!saleId) {
      Alert.alert(
        'Preparing voucher',
        'Your voucher PDF is being generated. Please try again in a moment.',
      );
      return;
    }

    Alert.alert(
      'Voucher',
      'This voucher PDF isn’t available yet. Please contact your travel director.',
    );
  };

  if (!order || !confirmationNumber) {
    return (
      <View style={[styles.root, { paddingHorizontal: inset }]}>
        <HotelSearchStateCard
          variant="empty"
          title="Confirmation not ready"
          subtitle="Please wait while the hotel confirms your booking."
          buttonLabel="Back"
          onChangeSearch={() => router.replace('/hotel-confirming')}
        />
      </View>
    );
  }

  return (
    <View style={styles.root}>
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={[styles.content, { paddingHorizontal: inset }]}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.topBar}>
          <View style={styles.topBarSpacer} />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Close confirmation"
            onPress={closeToTrips}
            style={styles.closeButton}
          >
            <Feather name="x" size={18} color={colors.forest} />
          </Pressable>
        </View>

        <View style={styles.heroCard}>
          <View style={styles.heroCheck}>
            <Feather name="check" size={18} color={colors.primaryForeground} />
          </View>
          <Text style={styles.heroEyebrow}>BOOKING CONFIRMED</Text>
          <Text style={styles.heroLabel}>HOTEL CONFIRMATION NUMBER</Text>
          <View style={styles.heroNumberRow}>
            <Text style={styles.heroNumber}>{confirmationNumber}</Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Copy confirmation number"
              onPress={() => void copyValue('confirmation', confirmationNumber)}
              style={styles.copyButton}
            >
              <Feather
                name={copiedKey === 'confirmation' ? 'check' : 'copy'}
                size={15}
                color={colors.forest}
              />
            </Pressable>
          </View>
        </View>

        <View style={styles.card}>
          <View style={styles.hotelImageWrap}>
            {hotelImage ? (
              <Image source={{ uri: hotelImage }} style={styles.hotelImage} contentFit="cover" />
            ) : (
              <View style={[styles.hotelImage, styles.hotelImageFallback]}>
                <Feather name="image" size={22} color={colors.muted} />
              </View>
            )}
            <View style={styles.hotelImageBadge}>
              <Feather name="home" size={14} color={colors.forest} />
            </View>
          </View>

          <Text style={styles.hotelName}>{hotelName}</Text>
          {starCount > 0 ? (
            <View style={styles.starRow}>
              {Array.from({ length: starCount }).map((_, index) => (
                <Feather key={`star-${index}`} name="star" size={13} color={colors.forest} />
              ))}
            </View>
          ) : null}
          {addressLabel ? <Text style={styles.address}>{addressLabel}</Text> : null}

          <View style={styles.linkRow}>
            {mapsUrl ? (
              <Pressable onPress={() => void Linking.openURL(mapsUrl)}>
                <Text style={styles.linkText}>Open In Maps</Text>
              </Pressable>
            ) : null}
          </View>
        </View>

        <View style={styles.card}>
          <Text style={styles.sectionLabel}>YOUR STAY</Text>
          <View style={styles.stayGrid}>
            <View style={styles.stayCol}>
              <Text style={styles.stayCaption}>Check-in</Text>
              <Text style={styles.stayValue}>{formatStayDay(checkInDate) ?? '—'}</Text>
            </View>
            <View style={styles.stayCol}>
              <Text style={styles.stayCaption}>Check-out</Text>
              <Text style={styles.stayValue}>{formatStayDay(checkOutDate) ?? '—'}</Text>
            </View>
          </View>
          <View style={styles.stayFooter}>
            {nights > 0 ? (
              <View style={styles.nightPill}>
                <Text style={styles.nightPillText}>
                  {nights} {nights === 1 ? 'night' : 'nights'}
                </Text>
              </View>
            ) : (
              <View />
            )}
          </View>
        </View>

        <View style={styles.card}>
          <View style={styles.roomTitleRow}>
            <Text style={styles.roomName}>{roomName}</Text>
            {rateBadgeLabel(rateName) ? (
              <View style={styles.rateBadge}>
                <Text style={styles.rateBadgeText}>{rateBadgeLabel(rateName)}</Text>
              </View>
            ) : null}
          </View>
          {bedding ? <Text style={styles.roomMeta}>{bedding}</Text> : null}
          {roomDescription ? <Text style={styles.roomDescription}>{roomDescription}</Text> : null}
          {rateName ? <Text style={styles.roomRateName}>{rateName}</Text> : null}
        </View>

        <View style={styles.card}>
          <Text style={styles.sectionLabel}>GUESTS</Text>
          {guestLines.length > 0 ? (
            guestLines.map((line) => (
              <Text key={line} style={styles.guestLine}>
                {line}
              </Text>
            ))
          ) : (
            <Text style={styles.guestLine}>Guest details saved with this booking.</Text>
          )}
          {guestDetails?.holderContact.email ? (
            <View style={styles.contactRow}>
              <Feather name="mail" size={14} color={colors.muted} />
              <Text style={styles.contactText}>{guestDetails.holderContact.email}</Text>
            </View>
          ) : null}
          {phoneLabel ? (
            <View style={styles.contactRow}>
              <Feather name="phone" size={14} color={colors.muted} />
              <Text style={styles.contactText}>{phoneLabel}</Text>
            </View>
          ) : null}
        </View>

        {cancellation ? (
          <View style={styles.card}>
            <View style={styles.cancelHeader}>
              <Text style={styles.sectionLabel}>CANCELLATION</Text>
              {cancellation.isRefundable ? (
                <View style={styles.freeCancelBadge}>
                  <Text style={styles.freeCancelBadgeText}>Free cancellation</Text>
                </View>
              ) : null}
            </View>
            <Text style={styles.cancelBody}>
              {cancellation.freeUntil
                ? `Free cancellation until ${formatLongDay(cancellation.freeUntil)}.`
                : cancellation.description ||
                  (cancellation.isRefundable
                    ? 'This rate allows free cancellation.'
                    : 'Cancellation terms apply to this rate.')}
            </Text>
            {cancellation.description && cancellation.freeUntil ? (
              <Text style={styles.cancelSub}>{cancellation.description}</Text>
            ) : null}
          </View>
        ) : null}

        <View style={styles.card}>
          <Text style={styles.sectionLabel}>RESERVATION TOTAL</Text>
          <View style={styles.paidRow}>
            <Text style={styles.paidLabel}>Amount due later</Text>
            <Text style={styles.paidValue}>{formatMoney(reservationTotal, currency)}</Text>
          </View>
          <Text style={styles.settleLaterNote}>
            Room is confirmed. Payment can be settled later by invoice, membership, or guarantee.
          </Text>
        </View>

        <View style={styles.card}>
          <View style={styles.referenceBlock}>
            <Text style={styles.sectionLabel}>BOOKING REFERENCE</Text>
            <View style={styles.referenceValueRow}>
              <Text style={styles.referenceValue}>{shortId(bookingReference, 22)}</Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Copy booking reference"
                onPress={() => void copyValue('bookingReference', bookingReference)}
                style={styles.copyButton}
              >
                <Feather
                  name={copiedKey === 'bookingReference' ? 'check' : 'copy'}
                  size={15}
                  color={colors.forest}
                />
              </Pressable>
            </View>
          </View>
        </View>

        <View style={styles.bottomSpacer} />
      </ScrollView>

      <View style={[styles.footer, { paddingHorizontal: inset, paddingBottom: 24 }]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={preparingVoucher ? 'Preparing voucher' : 'Download Voucher (PDF)'}
          disabled={voucherBusy}
          onPress={() => {
            void downloadVoucher();
          }}
        >
          <View style={[styles.primaryButton, preparingVoucher && styles.primaryButtonMuted]}>
            {voucherBusy || (preparingVoucher && voucherQuery.isFetching) ? (
              <ActivityIndicator size="small" color={colors.primaryForeground} />
            ) : null}
            <Text style={styles.primaryButtonText}>
              {voucherBusy
                ? 'Downloading…'
                : preparingVoucher
                  ? 'Preparing voucher…'
                  : 'Download Voucher (PDF)'}
            </Text>
          </View>
        </Pressable>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel="View Trip"
          onPress={openActiveTrip}
        >
          <View style={styles.secondaryButton}>
            <Text style={styles.secondaryButtonText}>View Trip</Text>
          </View>
        </Pressable>

        {order?.orderId && !isCanceled ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Cancel Reservation"
            disabled={cancelPreviewLoading}
            onPress={() => void handlePreviewCancel()}
            style={styles.cancelLinkPressable}
          >
            <Text style={styles.cancelLinkText}>
              {cancelPreviewLoading ? 'Checking Cancellation Terms…' : 'Cancel Reservation'}
            </Text>
          </Pressable>
        ) : isCanceled ? (
          <View style={styles.canceledBadge}>
            <Text style={styles.canceledBadgeText}>Reservation Canceled</Text>
          </View>
        ) : null}
      </View>

      <Modal
        visible={cancelPreview !== null}
        animationType="slide"
        transparent
        onRequestClose={() => {
          if (!cancelSubmitting) setCancelPreview(null);
        }}
      >
        <View style={styles.cancelModalBackdrop}>
          <View style={styles.cancelModalSheet}>
            <Text style={styles.cancelModalTitle}>Cancel Reservation?</Text>
            <Text style={styles.cancelModalBody}>
              {cancelPreview?.message?.trim() ||
                (cancelPreview?.selfServiceAllowed === false || cancelPreview?.cancellable === false
                  ? 'Self-service cancellation is not available for this reservation. Please contact Godwit concierge.'
                  : 'Review the cancellation details below before confirming.')}
            </Text>

            {cancelPreview?.penaltyAmount !== undefined && cancelPreview?.penaltyAmount !== null ? (
              <View style={styles.cancelPreviewRow}>
                <Text style={styles.cancelPreviewLabel}>Cancellation Fee</Text>
                <Text style={styles.cancelPreviewValue}>
                  {formatMoney(cancelPreview.penaltyAmount, cancelPreview.currency || currency)}
                </Text>
              </View>
            ) : null}

            {cancelPreview?.refundAmount !== undefined && cancelPreview?.refundAmount !== null ? (
              <View style={styles.cancelPreviewRow}>
                <Text style={styles.cancelPreviewLabel}>Refund Amount</Text>
                <Text style={styles.cancelPreviewValue}>
                  {formatMoney(cancelPreview.refundAmount, cancelPreview.currency || currency)}
                </Text>
              </View>
            ) : null}

            <View style={styles.cancelModalActions}>
              {cancelPreview?.selfServiceAllowed === true ||
              (cancelPreview?.selfServiceAllowed === undefined &&
                cancelPreview?.cancellable !== false) ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Confirm Cancellation"
                  disabled={cancelSubmitting}
                  onPress={() => void handleConfirmCancel()}
                >
                  <View
                    style={[styles.cancelConfirmBtn, cancelSubmitting && styles.primaryButtonMuted]}
                  >
                    {cancelSubmitting ? (
                      <ActivityIndicator size="small" color="#FFFFFF" />
                    ) : (
                      <Text style={styles.cancelConfirmBtnText}>Confirm Cancellation</Text>
                    )}
                  </View>
                </Pressable>
              ) : null}

              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Keep Reservation"
                disabled={cancelSubmitting}
                onPress={() => setCancelPreview(null)}
              >
                <View style={styles.secondaryButton}>
                  <Text style={styles.secondaryButtonText}>Keep Reservation</Text>
                </View>
              </Pressable>
            </View>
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
  content: {
    paddingTop: 8,
    paddingBottom: 24,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    marginBottom: 8,
  },
  topBarSpacer: {
    flex: 1,
  },
  closeButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroCard: {
    backgroundColor: colors.sand,
    borderRadius: 18,
    paddingHorizontal: 18,
    paddingVertical: 20,
    alignItems: 'center',
  },
  heroCheck: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: colors.forest,
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroEyebrow: {
    marginTop: 12,
    fontFamily: fontFamily.manrope.semibold,
    fontSize: 11,
    letterSpacing: 1,
    color: colors.forest,
  },
  heroLabel: {
    marginTop: 14,
    fontFamily: fontFamily.manrope.semibold,
    fontSize: 11,
    letterSpacing: 0.8,
    color: colors.fieldLabel,
  },
  heroNumberRow: {
    marginTop: 6,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  heroNumber: {
    fontFamily: fontFamily.cormorant.medium,
    fontSize: 28,
    lineHeight: 34,
    color: colors.forest,
  },
  copyButton: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
  },
  card: {
    marginTop: 14,
    backgroundColor: colors.card,
    borderRadius: 18,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    paddingHorizontal: 16,
    paddingVertical: 16,
  },
  hotelImageWrap: {
    borderRadius: 14,
    overflow: 'hidden',
    marginBottom: 14,
  },
  hotelImage: {
    width: '100%',
    height: 148,
    backgroundColor: colors.surface,
  },
  hotelImageFallback: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  hotelImageBadge: {
    position: 'absolute',
    left: 12,
    bottom: 12,
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: colors.sand,
    alignItems: 'center',
    justifyContent: 'center',
  },
  hotelName: {
    fontFamily: fontFamily.cormorant.medium,
    fontSize: 28,
    lineHeight: 32,
    color: colors.forest,
  },
  starRow: {
    marginTop: 8,
    flexDirection: 'row',
    gap: 3,
  },
  address: {
    marginTop: 8,
    fontFamily: fontFamily.manrope.regular,
    fontSize: 13,
    lineHeight: 19,
    color: colors.muted,
  },
  linkRow: {
    marginTop: 12,
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 16,
  },
  linkText: {
    fontFamily: fontFamily.manrope.semibold,
    fontSize: 13,
    color: colors.forest,
    textDecorationLine: 'underline',
  },
  sectionLabel: {
    fontFamily: fontFamily.manrope.semibold,
    fontSize: 11,
    letterSpacing: 0.8,
    color: colors.fieldLabel,
  },
  stayGrid: {
    marginTop: 12,
    flexDirection: 'row',
    gap: 18,
  },
  stayCol: {
    flex: 1,
  },
  stayCaption: {
    fontFamily: fontFamily.manrope.regular,
    fontSize: 12,
    color: colors.muted,
  },
  stayValue: {
    marginTop: 4,
    fontFamily: fontFamily.manrope.semibold,
    fontSize: 15,
    color: colors.forest,
  },
  stayFooter: {
    marginTop: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  nightPill: {
    backgroundColor: colors.sand,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  nightPillText: {
    fontFamily: fontFamily.manrope.semibold,
    fontSize: 12,
    color: colors.forest,
  },
  roomTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  roomName: {
    flex: 1,
    fontFamily: fontFamily.cormorant.medium,
    fontSize: 24,
    lineHeight: 28,
    color: colors.forest,
  },
  rateBadge: {
    backgroundColor: colors.sand,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  rateBadgeText: {
    fontFamily: fontFamily.manrope.semibold,
    fontSize: 11,
    color: colors.forest,
  },
  roomMeta: {
    marginTop: 8,
    fontFamily: fontFamily.manrope.medium,
    fontSize: 14,
    color: colors.forest,
  },
  roomDescription: {
    marginTop: 4,
    fontFamily: fontFamily.manrope.regular,
    fontSize: 13,
    lineHeight: 18,
    color: colors.muted,
  },
  roomRateName: {
    marginTop: 8,
    fontFamily: fontFamily.manrope.regular,
    fontSize: 12,
    color: colors.muted,
  },
  guestLine: {
    marginTop: 10,
    fontFamily: fontFamily.manrope.medium,
    fontSize: 14,
    color: colors.forest,
  },
  contactRow: {
    marginTop: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  contactText: {
    flex: 1,
    fontFamily: fontFamily.manrope.regular,
    fontSize: 13,
    color: colors.muted,
  },
  cancelHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  freeCancelBadge: {
    backgroundColor: '#E4EDE1',
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  freeCancelBadgeText: {
    fontFamily: fontFamily.manrope.semibold,
    fontSize: 11,
    color: colors.forest,
  },
  cancelBody: {
    marginTop: 10,
    fontFamily: fontFamily.manrope.medium,
    fontSize: 14,
    lineHeight: 20,
    color: colors.forest,
  },
  cancelSub: {
    marginTop: 4,
    fontFamily: fontFamily.manrope.regular,
    fontSize: 13,
    color: colors.muted,
  },
  paidRow: {
    marginTop: 12,
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    gap: 12,
  },
  paidLabel: {
    fontFamily: fontFamily.manrope.regular,
    fontSize: 14,
    color: colors.muted,
  },
  paidValue: {
    fontFamily: fontFamily.cormorant.medium,
    fontSize: 30,
    lineHeight: 34,
    color: colors.forest,
  },
  settleLaterNote: {
    marginTop: 10,
    fontFamily: fontFamily.manrope.regular,
    fontSize: 13,
    lineHeight: 18,
    color: colors.muted,
  },
  referenceBlock: {},
  referenceValueRow: {
    marginTop: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  referenceValue: {
    flex: 1,
    fontFamily: fontFamily.manrope.medium,
    fontSize: 13,
    color: colors.forest,
  },
  bottomSpacer: {
    height: 12,
  },
  footer: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
    backgroundColor: colors.background,
    paddingTop: 12,
    paddingBottom: 18,
    gap: 10,
  },
  primaryButton: {
    backgroundColor: colors.forest,
    borderRadius: 999,
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 16,
  },
  primaryButtonMuted: {
    opacity: 0.85,
  },
  primaryButtonText: {
    fontFamily: fontFamily.manrope.semibold,
    fontSize: 15,
    color: colors.sand,
  },
  secondaryButton: {
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.card,
    borderRadius: 999,
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
  },
  secondaryButtonText: {
    fontFamily: fontFamily.manrope.semibold,
    fontSize: 15,
    color: colors.forest,
  },
  cancelLinkPressable: {
    alignItems: 'center',
    paddingVertical: 6,
  },
  cancelLinkText: {
    fontFamily: fontFamily.manrope.medium,
    fontSize: 13,
    color: '#8B2635',
  },
  canceledBadge: {
    alignItems: 'center',
    paddingVertical: 8,
    borderRadius: 12,
    backgroundColor: '#FDECEC',
  },
  canceledBadgeText: {
    fontFamily: fontFamily.manrope.semibold,
    fontSize: 13,
    color: '#8B2635',
  },
  cancelModalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 29, 25, 0.45)',
    justifyContent: 'flex-end',
  },
  cancelModalSheet: {
    backgroundColor: colors.card,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: 22,
    paddingTop: 22,
    paddingBottom: 28,
    gap: 12,
  },
  cancelModalTitle: {
    fontFamily: fontFamily.cormorant.medium,
    fontSize: 26,
    color: colors.forest,
  },
  cancelModalBody: {
    fontFamily: fontFamily.manrope.regular,
    fontSize: 14,
    lineHeight: 20,
    color: colors.muted,
  },
  cancelPreviewRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
  cancelPreviewLabel: {
    fontFamily: fontFamily.manrope.regular,
    fontSize: 14,
    color: colors.muted,
  },
  cancelPreviewValue: {
    fontFamily: fontFamily.manrope.semibold,
    fontSize: 15,
    color: colors.forest,
  },
  cancelModalActions: {
    marginTop: 8,
    gap: 10,
  },
  cancelConfirmBtn: {
    backgroundColor: '#8B2635',
    borderRadius: 999,
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
  },
  cancelConfirmBtnText: {
    fontFamily: fontFamily.manrope.semibold,
    fontSize: 15,
    color: '#FFFFFF',
  },
});
