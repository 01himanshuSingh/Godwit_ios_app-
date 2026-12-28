import Feather from '@expo/vector-icons/Feather';
import { useQueryClient } from '@tanstack/react-query';
import { differenceInCalendarDays, format, isValid, parseISO } from 'date-fns';
import { Image } from 'expo-image';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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

import { getSelectedHotelForDetails } from '@/features/hotel-booking/api/hotelDetails';
import {
  cancelHotelBooking,
  extractHotelCancelError,
  getCancelHotelContext,
  getConfirmedHotelOrder,
  getHotelOrderStatus,
  previewHotelCancel,
  setConfirmedHotelOrder,
  type CancelHotelBookingResponse,
  type HotelOrderStatusResponse,
  type PreviewHotelCancelResponse,
} from '@/features/hotel-booking/api/hotelPayment';
import { parseRateAmount } from '@/features/hotel-booking/api/hotelSearch';
import { HotelSearchStateCard } from '@/features/hotel-booking/components/HotelSearchStateCard';
import { useHomeTabBarBottomInset } from '@/features/home/components/HomeTabBar';
import { homeContentInset } from '@/features/home/layout/homeContentInset';
import { requestMainTab } from '@/features/home/tabBar/mainTabSelection';
import { ScreenBootLoader } from '@/ui/loading';
import { colors } from '@/ui/tokens/colors';
import { fontFamily } from '@/ui/tokens/typography';

const CANCEL_POLL_INTERVAL_MS = 2500;
const MAX_CANCEL_POLL_ATTEMPTS = 24;

type CancelScreenPhase = 'review' | 'done' | 'pending_retry';

function formatMoney(value: string | number | null | undefined, currency = 'USD'): string | null {
  const numeric = parseRateAmount(value);
  if (numeric === null) return null;
  const symbol = currency === 'USD' ? '$' : `${currency} `;
  return `${symbol}${numeric.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function formatShortDate(raw?: string | null): string | null {
  if (!raw) return null;
  const parsed = parseISO(raw);
  if (isValid(parsed)) {
    return format(parsed, 'd MMM yyyy');
  }
  const fallback = new Date(raw);
  return Number.isNaN(fallback.getTime()) ? raw : format(fallback, 'd MMM yyyy');
}

function formatDateRangeLine(checkIn?: string | null, checkOut?: string | null): string | null {
  const startLabel = formatShortDate(checkIn);
  const endLabel = formatShortDate(checkOut);
  if (!startLabel && !endLabel) return null;

  let nightsSuffix = '';
  if (checkIn && checkOut) {
    const start = parseISO(checkIn);
    const end = parseISO(checkOut);
    if (isValid(start) && isValid(end)) {
      const nights = Math.max(1, differenceInCalendarDays(end, start));
      nightsSuffix = ` · ${nights} ${nights === 1 ? 'night' : 'nights'}`;
    }
  }

  if (startLabel && endLabel) {
    return `${startLabel} → ${endLabel}${nightsSuffix}`;
  }
  return `${startLabel ?? endLabel}${nightsSuffix}`;
}

function shortRef(value: string, keep = 14): string {
  const trimmed = value.trim();
  if (trimmed.length <= keep) return trimmed;
  return `${trimmed.slice(0, keep)}...`;
}

function resolveCancelBadge(preview: PreviewHotelCancelResponse): {
  label: string;
  tone: 'green' | 'amber' | 'rose';
} | null {
  const type = (preview.cancelType ?? '').trim().toLowerCase();
  if (type === 'refundable') {
    return { label: 'Refundable', tone: 'green' };
  }
  if (type === 'partially_refundable') {
    return { label: 'Partially refundable', tone: 'amber' };
  }
  if (type === 'non_refundable') {
    return { label: 'Non-refundable', tone: 'rose' };
  }
  if (preview.isRefundable === true) {
    return { label: 'Refundable', tone: 'green' };
  }
  if (preview.isRefundable === false) {
    return { label: 'Non-refundable', tone: 'rose' };
  }
  return null;
}

function formatRefundStatusLabel(raw?: string | null): string {
  const cleaned = (raw ?? '').trim().toLowerCase();
  if (!cleaned) return 'Processing';
  if (cleaned === 'refunded' || cleaned === 'succeeded' || cleaned === 'completed') {
    return 'Refunded';
  }
  if (cleaned === 'pending' || cleaned === 'processing' || cleaned === 'initiated') {
    return 'Processing';
  }
  if (cleaned === 'none' || cleaned === 'not_applicable' || cleaned === 'no_refund') {
    return 'No refund';
  }
  return cleaned.charAt(0).toUpperCase() + cleaned.slice(1).replace(/_/g, ' ');
}

function isCancelledOrderState(state?: string | null): boolean {
  const s = (state ?? '').trim().toLowerCase();
  return s === 'cancelled' || s === 'canceled';
}

function isCancellingOrderState(state?: string | null): boolean {
  const s = (state ?? '').trim().toLowerCase();
  return s === 'cancelling' || s === 'canceling';
}

export function HotelCancelScreen() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const insets = useSafeAreaInsets();
  const tabBarBottomInset = useHomeTabBarBottomInset();
  const { width } = useWindowDimensions();
  const inset = useMemo(() => homeContentInset(width), [width]);

  const params = useLocalSearchParams<{ orderId?: string | string[] }>();
  const routeOrderId = (Array.isArray(params.orderId) ? params.orderId[0] : params.orderId)?.trim();

  const initialContext = getCancelHotelContext();
  const confirmedOrder = getConfirmedHotelOrder();
  const selectedHotel = getSelectedHotelForDetails();

  const orderId =
    routeOrderId || initialContext?.orderId?.trim() || confirmedOrder?.orderId?.trim() || '';

  const [preview, setPreview] = useState<PreviewHotelCancelResponse | null>(null);
  const [cancelResponse, setCancelResponse] = useState<CancelHotelBookingResponse | null>(null);
  const [orderSnapshot, setOrderSnapshot] = useState<HotelOrderStatusResponse | null>(
    confirmedOrder && confirmedOrder.orderId === orderId ? confirmedOrder : null,
  );
  const [loading, setLoading] = useState(Boolean(orderId));
  const [loadError, setLoadError] = useState<string | null>(null);

  const [phase, setPhase] = useState<CancelScreenPhase>('review');
  const [ackChecked, setAckChecked] = useState(false);
  const [forceAck, setForceAck] = useState(false);
  const [isCancelling, setIsCancelling] = useState(false);
  const [isCheckingAgain, setIsCheckingAgain] = useState(false);
  const [pendingRetryMessage, setPendingRetryMessage] = useState<string | null>(null);
  const [contactSupportMessage, setContactSupportMessage] = useState<string | null>(null);
  const [inlineError, setInlineError] = useState<string | null>(null);

  const mountedRef = useRef(true);
  const pollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const tripsRefreshTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (pollTimerRef.current) clearTimeout(pollTimerRef.current);
      if (tripsRefreshTimerRef.current) clearTimeout(tripsRefreshTimerRef.current);
    };
  }, []);

  const [reloadNonce, setReloadNonce] = useState(0);

  useEffect(() => {
    if (!orderId) return;
    let cancelled = false;

    const hasHotelCardInfo = Boolean(
      (initialContext?.orderId === orderId &&
        initialContext.hotelName &&
        initialContext.checkInDate) ||
      (confirmedOrder?.orderId === orderId &&
        confirmedOrder.quote?.hotelName &&
        confirmedOrder.quote?.checkInDate),
    );

    const run = async () => {
      try {
        const [previewRes, statusRes] = await Promise.all([
          previewHotelCancel(orderId),
          hasHotelCardInfo
            ? Promise.resolve<HotelOrderStatusResponse | null>(null)
            : getHotelOrderStatus(orderId, false).catch(() => null),
        ]);
        if (cancelled || !mountedRef.current) return;
        setPreview(previewRes);
        if (statusRes) {
          setOrderSnapshot(statusRes);
        }
        setLoadError(null);
        setInlineError(null);
        setContactSupportMessage(null);
        setAckChecked(false);
        setForceAck(false);
      } catch (err: unknown) {
        if (cancelled || !mountedRef.current) return;
        const parsed = extractHotelCancelError(err);
        if (parsed.contactSupport) {
          setContactSupportMessage(parsed.message);
        } else {
          setLoadError(parsed.message);
        }
      } finally {
        if (!cancelled && mountedRef.current) {
          setLoading(false);
        }
      }
    };

    void run();
    return () => {
      cancelled = true;
    };
  }, [confirmedOrder, initialContext, orderId, reloadNonce]);

  const handleRetryLoad = () => {
    setLoading(true);
    setLoadError(null);
    setReloadNonce((n) => n + 1);
  };

  const finishCancelled = useCallback(
    (latestOrder?: HotelOrderStatusResponse | null) => {
      if (pollTimerRef.current) clearTimeout(pollTimerRef.current);
      setIsCancelling(false);
      setIsCheckingAgain(false);
      setPhase('done');
      if (latestOrder) {
        setOrderSnapshot(latestOrder);
      }
      const existing = getConfirmedHotelOrder();
      if (existing && existing.orderId === orderId) {
        setConfirmedHotelOrder({
          ...existing,
          ...(latestOrder ?? {}),
          state: 'cancelled',
        });
      }
      // Refresh trips now and again after ~2.5s when async syncHotelCancelToCrm lands.
      void queryClient.invalidateQueries({ queryKey: ['trips'] });
      if (tripsRefreshTimerRef.current) clearTimeout(tripsRefreshTimerRef.current);
      tripsRefreshTimerRef.current = setTimeout(() => {
        void queryClient.invalidateQueries({ queryKey: ['trips'] });
      }, 2500);
    },
    [orderId, queryClient],
  );

  function pollUntilCancelled(attempt: number) {
    if (!mountedRef.current) return;
    if (attempt >= MAX_CANCEL_POLL_ATTEMPTS) {
      setIsCancelling(false);
      setPendingRetryMessage("We're retrying. Your booking is still active until we confirm.");
      setPhase('pending_retry');
      return;
    }

    pollTimerRef.current = setTimeout(() => {
      void (async () => {
        try {
          const status = await getHotelOrderStatus(orderId, true);
          if (!mountedRef.current) return;
          setOrderSnapshot(status);

          if (isCancelledOrderState(status.state)) {
            finishCancelled(status);
            return;
          }
          if (isCancellingOrderState(status.state)) {
            pollUntilCancelled(attempt + 1);
            return;
          }
          if ((status.state ?? '').trim().toLowerCase() === 'confirmed') {
            // VOEJA rejected cancellation and restored confirmed state.
            setIsCancelling(false);
            setPendingRetryMessage(
              status.message?.trim() ||
                "We're retrying. Your booking is still active until we confirm.",
            );
            setPhase('pending_retry');
            return;
          }
          pollUntilCancelled(attempt + 1);
        } catch {
          if (!mountedRef.current) return;
          pollUntilCancelled(attempt + 1);
        }
      })();
    }, CANCEL_POLL_INTERVAL_MS);
  }

  const handleConfirmCancel = async () => {
    if (!orderId || !preview || isCancelling) return;
    if (preview.selfServiceAllowed !== true) return;

    const ackRequired = Boolean(preview.requiresAck || forceAck);
    if (ackRequired && !ackChecked) {
      setInlineError(
        'Please confirm that you understand the cancellation terms before continuing.',
      );
      return;
    }

    setInlineError(null);
    setContactSupportMessage(null);
    setIsCancelling(true);

    try {
      const res = await cancelHotelBooking({
        orderId,
        previewFingerprint: preview.previewFingerprint,
        ack: ackRequired || ackChecked ? true : undefined,
        reason: 'guest_self_cancel',
      });
      if (!mountedRef.current) return;
      setCancelResponse(res);

      if (isCancelledOrderState(res.state) || isCancelledOrderState(res.status)) {
        finishCancelled();
        return;
      }

      // Poll getHotelOrderStatus until state is cancelled (or back to confirmed).
      pollUntilCancelled(0);
    } catch (err: unknown) {
      if (!mountedRef.current) return;
      const parsed = extractHotelCancelError(err);
      setIsCancelling(false);

      if (parsed.reason === 'cancel_ack_required') {
        setForceAck(true);
        setInlineError(parsed.message);
        return;
      }
      if (parsed.reason === 'fee_changed') {
        setAckChecked(false);
        setInlineError(parsed.message);
        try {
          const refreshed = await previewHotelCancel(orderId);
          if (mountedRef.current) {
            setPreview(refreshed);
          }
        } catch {
          // Keep the inline error visible; user can retry.
        }
        return;
      }
      if (parsed.contactSupport) {
        setContactSupportMessage(parsed.message);
        return;
      }
      // Show "We couldn't cancel yet" recovery screen on transient/network failure.
      setPendingRetryMessage("We're retrying. Your booking is still active until we confirm.");
      setPhase('pending_retry');
    }
  };

  const handleCheckAgain = async () => {
    if (!orderId || isCheckingAgain) return;
    setIsCheckingAgain(true);
    try {
      const status = await getHotelOrderStatus(orderId, true);
      if (!mountedRef.current) return;
      setOrderSnapshot(status);

      if (isCancelledOrderState(status.state)) {
        finishCancelled(status);
        return;
      }
      if (isCancellingOrderState(status.state)) {
        setIsCheckingAgain(false);
        setPhase('review');
        setIsCancelling(true);
        pollUntilCancelled(0);
        return;
      }
      // Still confirmed/active: keep user on "We couldn't cancel yet" with option to Contact Godwit.
      setPendingRetryMessage("We're retrying. Your booking is still active until we confirm.");
    } catch {
      if (!mountedRef.current) return;
      setPendingRetryMessage("We're retrying. Your booking is still active until we confirm.");
    } finally {
      if (mountedRef.current) {
        setIsCheckingAgain(false);
      }
    }
  };

  const handleContactSupport = () => {
    requestMainTab('messages');
    router.replace('/');
  };

  const handleDoneToTrips = () => {
    requestMainTab('trips');
    router.replace('/');
  };

  if (loading) {
    return <ScreenBootLoader accessibilityLabel="Loading cancellation terms" />;
  }

  const hotelName =
    (initialContext?.orderId === orderId ? initialContext.hotelName : null) ||
    orderSnapshot?.quote?.hotelName ||
    orderSnapshot?.hotelName ||
    selectedHotel?.name ||
    'Hotel Reservation';

  const checkInDate =
    (initialContext?.orderId === orderId ? initialContext.checkInDate : null) ||
    orderSnapshot?.quote?.checkInDate ||
    orderSnapshot?.checkInDate ||
    null;

  const checkOutDate =
    (initialContext?.orderId === orderId ? initialContext.checkOutDate : null) ||
    orderSnapshot?.quote?.checkOutDate ||
    orderSnapshot?.checkOutDate ||
    null;

  const hotelImage =
    (initialContext?.orderId === orderId ? initialContext.hotelImage : null) ||
    selectedHotel?.thumbnails?.[0] ||
    null;

  const bookingReference =
    preview?.bookingReference?.trim() ||
    (initialContext?.orderId === orderId ? initialContext.bookingReference?.trim() : null) ||
    orderSnapshot?.bookingReference?.trim() ||
    orderId;

  const dateRangeLine = formatDateRangeLine(checkInDate, checkOutDate);
  const badge = preview ? resolveCancelBadge(preview) : null;
  const currency =
    cancelResponse?.currency ||
    preview?.currency ||
    orderSnapshot?.quote?.currency ||
    orderSnapshot?.currency ||
    'USD';
  const cancelByFormatted = formatShortDate(preview?.freeCancellationUntil);

  const penaltyText = (() => {
    if (preview?.policySummary && preview.policySummary.trim().length > 0) {
      return preview.policySummary.trim();
    }
    if (preview?.supplierCancelFee !== undefined && preview?.supplierCancelFee !== null) {
      const formatted = formatMoney(preview.supplierCancelFee, currency);
      if (formatted) return `Supplier cancellation fee: ${formatted}.`;
    }
    return 'No penalty listed.';
  })();

  const estimatedRefundValue = (() => {
    if (preview?.cancelCredit === undefined || preview?.cancelCredit === null) {
      return null;
    }
    return formatMoney(preview.cancelCredit, currency);
  })();

  // Receipt fields for "Booking cancelled" view
  const receiptPenaltyRaw =
    cancelResponse?.penaltyAmount ??
    cancelResponse?.supplierCancelFee ??
    preview?.supplierCancelFee ??
    preview?.penaltyAmount;
  const receiptPenaltyFormatted =
    receiptPenaltyRaw !== undefined && receiptPenaltyRaw !== null
      ? formatMoney(receiptPenaltyRaw, currency)
      : null;

  const receiptRefundRaw =
    cancelResponse?.refundAmount ??
    cancelResponse?.cancelCredit ??
    preview?.cancelCredit ??
    preview?.refundAmount;
  const receiptRefundFormatted =
    receiptRefundRaw !== undefined && receiptRefundRaw !== null
      ? formatMoney(receiptRefundRaw, currency)
      : null;

  const receiptRefundStatus = formatRefundStatusLabel(
    orderSnapshot?.refund?.status ?? cancelResponse?.refundStatus,
  );

  const selfServiceAllowed = preview?.selfServiceAllowed === true;
  const ackRequired = Boolean(preview?.requiresAck || forceAck);
  const canSubmitCancel =
    selfServiceAllowed && (!ackRequired || ackChecked) && !isCancelling && !contactSupportMessage;

  // ── Screen 2: "Booking cancelled" receipt view ───────────────────────────
  if (phase === 'done') {
    return (
      <View style={styles.root}>
        <View
          style={[
            styles.doneContainer,
            { paddingHorizontal: inset, paddingBottom: insets.bottom + 24 },
          ]}
        >
          <View style={styles.doneTopBar}>
            <View style={styles.doneTopSpacer} />
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close"
              onPress={handleDoneToTrips}
              hitSlop={12}
              style={styles.closeIconBtn}
            >
              <Feather name="x" size={20} color={colors.forest} />
            </Pressable>
          </View>

          <View style={styles.doneBody}>
            <View style={styles.doneHeroBanner}>
              <View style={styles.doneCheckCircle}>
                <Feather name="check" size={20} color="#FFFFFF" />
              </View>
              <Text style={styles.doneHeroTitle}>Booking Cancelled</Text>
            </View>

            <View style={styles.doneReceiptCard}>
              <Text style={styles.doneHotelName}>{hotelName}</Text>
              {dateRangeLine ? <Text style={styles.doneDateLine}>{dateRangeLine}</Text> : null}

              <View style={styles.doneRows}>
                <View style={styles.doneRow}>
                  <Text style={styles.doneRowLabel}>Penalty charged</Text>
                  <Text style={styles.doneRowValueMuted}>
                    {receiptPenaltyFormatted ?? 'none reported'}
                  </Text>
                </View>

                <View style={styles.doneRow}>
                  <Text style={styles.doneRowLabel}>Refund</Text>
                  <Text style={styles.doneRefundValue}>
                    {receiptRefundFormatted ?? 'Fee unknown'}
                  </Text>
                </View>

                <View style={styles.doneRow}>
                  <Text style={styles.doneRowLabel}>Refund status</Text>
                  <View style={styles.refundStatusPill}>
                    <Text style={styles.refundStatusPillText}>{receiptRefundStatus}</Text>
                  </View>
                </View>
              </View>
            </View>
          </View>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Back to Trips"
            onPress={handleDoneToTrips}
            style={styles.forestPillBtn}
          >
            <Text style={styles.forestPillBtnText}>Back to Trips</Text>
          </Pressable>
        </View>
      </View>
    );
  }

  // ── Screen 3: "We couldn't cancel yet" recovery view ─────────────────────
  if (phase === 'pending_retry') {
    return (
      <View style={styles.root}>
        <View
          style={[
            styles.retryContainer,
            { paddingHorizontal: inset, paddingBottom: insets.bottom + 24 },
          ]}
        >
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Back"
            disabled={isCheckingAgain}
            onPress={() => router.back()}
            style={styles.backPressable}
          >
            <View style={styles.backRow}>
              <Feather name="arrow-left" size={16} color={colors.forest} />
              <Text style={styles.backLabel}>Back</Text>
            </View>
          </Pressable>

          <View style={styles.retryCenterWrap}>
            <View style={styles.retryCard}>
              <View style={styles.retrySpinnerWell}>
                {isCheckingAgain ? (
                  <ActivityIndicator size="small" color={colors.forest} />
                ) : (
                  <Feather name="refresh-cw" size={18} color={colors.forest} />
                )}
              </View>
              <Text style={styles.retryTitle}>We Couldn&apos;t Cancel Yet</Text>
              <Text style={styles.retrySubtitle}>
                {pendingRetryMessage ||
                  "We're retrying. Your booking is still active until we confirm."}
              </Text>
            </View>
          </View>

          <View style={styles.retryActions}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Check again"
              disabled={isCheckingAgain}
              onPress={() => void handleCheckAgain()}
              style={[styles.forestPillBtn, isCheckingAgain && styles.buttonDisabled]}
            >
              {isCheckingAgain ? (
                <ActivityIndicator size="small" color={colors.sand} />
              ) : (
                <Text style={styles.forestPillBtnText}>Check again</Text>
              )}
            </Pressable>

            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Contact Godwit"
              disabled={isCheckingAgain}
              onPress={handleContactSupport}
              style={styles.keepButton}
            >
              <Text style={styles.keepButtonText}>Contact Godwit</Text>
            </Pressable>
          </View>
        </View>
      </View>
    );
  }

  // ── Screen 1: Review cancellation terms (+ Cancelling overlay modal) ─────
  return (
    <View style={styles.root}>
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={[
          styles.scrollContent,
          {
            paddingHorizontal: inset,
            paddingBottom: Math.max(insets.bottom + 32, tabBarBottomInset),
          },
        ]}
        showsVerticalScrollIndicator={false}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Back"
          disabled={isCancelling}
          onPress={() => router.back()}
          style={styles.backPressable}
        >
          <View style={styles.backRow}>
            <Feather name="arrow-left" size={16} color={colors.forest} />
            <Text style={styles.backLabel}>Back</Text>
          </View>
        </Pressable>

        {!orderId ? (
          <HotelSearchStateCard
            variant="empty"
            title="Reservation Not Found"
            subtitle="Return to your booking and try again."
            buttonLabel="Go Back"
            onChangeSearch={() => router.back()}
          />
        ) : loadError && !preview ? (
          <HotelSearchStateCard
            variant="error"
            title={'We could not load\ncancellation terms'}
            onRetry={handleRetryLoad}
          />
        ) : (
          <>
            <View style={styles.headerBlock}>
              <Text style={styles.title}>Cancel This Booking?</Text>
              <Text style={styles.subtitle}>Please review the terms before you continue.</Text>
            </View>

            {/* Hotel Summary Card */}
            <View style={styles.whiteCard}>
              <View style={styles.hotelRow}>
                {hotelImage ? (
                  <Image
                    source={{ uri: hotelImage }}
                    style={styles.hotelThumb}
                    contentFit="cover"
                  />
                ) : (
                  <View style={styles.hotelThumbFallback}>
                    <Feather name="home" size={20} color={colors.forest} />
                  </View>
                )}
                <View style={styles.hotelInfo}>
                  <Text style={styles.hotelName} numberOfLines={2}>
                    {hotelName}
                  </Text>
                  {dateRangeLine ? <Text style={styles.hotelDates}>{dateRangeLine}</Text> : null}
                  {bookingReference ? (
                    <Text style={styles.bookingRefText}>
                      Booking reference {shortRef(bookingReference)}
                    </Text>
                  ) : null}
                </View>
              </View>
            </View>

            {/* Cancellation Terms Card */}
            {preview ? (
              <View style={styles.whiteCard}>
                <View style={styles.termsHeaderRow}>
                  <Text style={styles.sectionLabel}>CANCELLATION TERMS</Text>
                  {badge ? (
                    <View
                      style={[
                        styles.badgePill,
                        badge.tone === 'green'
                          ? styles.badgeGreen
                          : badge.tone === 'amber'
                            ? styles.badgeAmber
                            : styles.badgeRose,
                      ]}
                    >
                      <Text
                        style={[
                          styles.badgeText,
                          badge.tone === 'green'
                            ? styles.badgeTextGreen
                            : badge.tone === 'amber'
                              ? styles.badgeTextAmber
                              : styles.badgeTextRose,
                        ]}
                      >
                        {badge.label}
                      </Text>
                    </View>
                  ) : null}
                </View>

                {preview.warning?.trim() ? (
                  <Text style={styles.warningText}>{preview.warning.trim()}</Text>
                ) : preview.message?.trim() ? (
                  <Text style={styles.warningText}>{preview.message.trim()}</Text>
                ) : null}

                {cancelByFormatted ? (
                  <>
                    <View style={styles.divider} />
                    <View style={styles.cancelByRow}>
                      <Text style={styles.cancelByLabel}>CANCEL BY</Text>
                      <Text style={styles.cancelByValue}>{cancelByFormatted}</Text>
                    </View>
                  </>
                ) : null}

                <Text style={styles.penaltyText}>{penaltyText}</Text>
              </View>
            ) : null}

            {/* Refund Card */}
            {preview ? (
              <View style={styles.whiteCard}>
                <Text style={styles.sectionLabel}>REFUND</Text>
                <View style={styles.refundRow}>
                  <Text style={styles.refundLabel}>Estimated refund</Text>
                  <Text style={styles.refundAmount}>{estimatedRefundValue ?? 'Fee unknown'}</Text>
                </View>
                <Text style={styles.refundFootnote}>
                  {estimatedRefundValue
                    ? 'Refunds are returned to your original payment method. Timing depends on your bank.'
                    : 'Refund or fee amount is not yet confirmed by the property.'}
                </Text>
                <Text style={styles.refundFootnote}>
                  Final amount is confirmed after cancellation.
                </Text>
              </View>
            ) : null}

            {/* Self-service disabled → Contact Support */}
            {contactSupportMessage || (preview && !selfServiceAllowed) ? (
              <View style={styles.supportCard}>
                <View style={styles.supportHeaderRow}>
                  <Feather name="info" size={16} color={colors.forest} />
                  <Text style={styles.supportTitle}>Contact Godwit Support</Text>
                </View>
                <Text style={styles.supportBody}>
                  {contactSupportMessage ||
                    preview?.warning?.trim() ||
                    preview?.message?.trim() ||
                    'Self-service cancellation is not available for this booking. Our team can assist you directly.'}
                </Text>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Contact Godwit"
                  onPress={handleContactSupport}
                  style={styles.supportBtn}
                >
                  <Text style={styles.supportBtnText}>Contact Godwit</Text>
                </Pressable>
              </View>
            ) : null}

            {/* Acknowledgement Checkbox (always shown when selfServiceAllowed === true) */}
            {preview && selfServiceAllowed && !contactSupportMessage ? (
              <Pressable
                accessibilityRole="checkbox"
                accessibilityState={{ checked: ackChecked }}
                accessibilityLabel="I understand the cancellation terms"
                disabled={isCancelling}
                onPress={() => {
                  setAckChecked((prev) => !prev);
                  if (inlineError) setInlineError(null);
                }}
                style={styles.checkboxRow}
              >
                <View style={[styles.checkboxBox, ackChecked && styles.checkboxBoxChecked]}>
                  {ackChecked ? <Feather name="check" size={14} color="#FFFFFF" /> : null}
                </View>
                <Text style={styles.checkboxLabel}>I understand the cancellation terms</Text>
              </Pressable>
            ) : null}

            {inlineError ? (
              <View style={styles.errorBanner}>
                <Feather name="alert-circle" size={16} color="#80513F" />
                <Text style={styles.errorBannerText}>{inlineError}</Text>
              </View>
            ) : null}

            {/* Action Buttons */}
            <View style={styles.actionsBlock}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Keep my booking"
                disabled={isCancelling}
                onPress={() => router.back()}
                style={[styles.keepButton, isCancelling && styles.buttonDisabled]}
              >
                <Text style={styles.keepButtonText}>Keep my booking</Text>
              </Pressable>

              {preview && selfServiceAllowed && !contactSupportMessage ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={isCancelling ? 'Cancelling' : 'Cancel booking'}
                  disabled={!canSubmitCancel}
                  onPress={() => void handleConfirmCancel()}
                  style={[styles.cancelButton, !canSubmitCancel && styles.cancelButtonDisabled]}
                >
                  <Text style={styles.cancelButtonText}>
                    {isCancelling ? 'Cancelling…' : 'Cancel booking'}
                  </Text>
                </Pressable>
              ) : null}
            </View>
          </>
        )}
      </ScrollView>

      {/* Cancelling Overlay Modal ("Cancelling your booking... / Please keep the app open.") */}
      <Modal
        visible={isCancelling}
        transparent
        animationType="fade"
        onRequestClose={() => {
          // Intentionally non-dismissible while cancellation is in flight.
        }}
      >
        <View style={styles.cancellingBackdrop}>
          <View style={styles.cancellingCard}>
            <ActivityIndicator size="large" color={colors.forest} />
            <Text style={styles.cancellingTitle}>Cancelling Your Booking...</Text>
            <Text style={styles.cancellingSubtitle}>Please keep the app open.</Text>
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
  headerBlock: {
    gap: 4,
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
    borderWidth: 1,
    borderColor: colors.border,
    padding: 16,
    gap: 10,
  },
  hotelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  hotelThumb: {
    width: 64,
    height: 64,
    borderRadius: 12,
    backgroundColor: '#E5E4E0',
  },
  hotelThumbFallback: {
    width: 64,
    height: 64,
    borderRadius: 12,
    backgroundColor: colors.card,
    alignItems: 'center',
    justifyContent: 'center',
  },
  hotelInfo: {
    flex: 1,
    gap: 3,
  },
  hotelName: {
    fontFamily: fontFamily.cormorant.medium,
    fontSize: 20,
    lineHeight: 24,
    color: colors.forest,
  },
  hotelDates: {
    fontFamily: fontFamily.manrope.regular,
    fontSize: 12,
    color: colors.muted,
  },
  bookingRefText: {
    fontFamily: fontFamily.manrope.regular,
    fontSize: 12,
    color: colors.muted,
  },
  termsHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  sectionLabel: {
    fontFamily: fontFamily.manrope.semibold,
    fontSize: 11,
    letterSpacing: 0.9,
    color: colors.muted,
  },
  badgePill: {
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  badgeGreen: {
    backgroundColor: '#DCEBD9',
  },
  badgeAmber: {
    backgroundColor: '#F3E8CE',
  },
  badgeRose: {
    backgroundColor: '#F5DFE2',
  },
  badgeText: {
    fontFamily: fontFamily.manrope.semibold,
    fontSize: 11,
  },
  badgeTextGreen: {
    color: '#25582C',
  },
  badgeTextAmber: {
    color: '#7A5413',
  },
  badgeTextRose: {
    color: '#80513F',
  },
  warningText: {
    fontFamily: fontFamily.manrope.medium,
    fontSize: 15,
    lineHeight: 22,
    color: colors.forest,
  },
  divider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: colors.border,
    marginVertical: 2,
  },
  cancelByRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  cancelByLabel: {
    fontFamily: fontFamily.manrope.semibold,
    fontSize: 11,
    letterSpacing: 0.8,
    color: colors.muted,
  },
  cancelByValue: {
    fontFamily: fontFamily.manrope.semibold,
    fontSize: 14,
    color: colors.forest,
  },
  penaltyText: {
    fontFamily: fontFamily.manrope.regular,
    fontSize: 13,
    lineHeight: 19,
    color: colors.muted,
  },
  refundRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: 12,
  },
  refundLabel: {
    fontFamily: fontFamily.manrope.regular,
    fontSize: 15,
    color: colors.muted,
  },
  refundAmount: {
    fontFamily: fontFamily.cormorant.medium,
    fontSize: 28,
    lineHeight: 32,
    color: colors.forest,
  },
  refundFootnote: {
    fontFamily: fontFamily.manrope.regular,
    fontSize: 12,
    lineHeight: 18,
    color: colors.muted,
  },
  supportCard: {
    backgroundColor: colors.card,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 16,
    gap: 10,
  },
  supportHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  supportTitle: {
    fontFamily: fontFamily.manrope.semibold,
    fontSize: 14,
    color: colors.forest,
  },
  supportBody: {
    fontFamily: fontFamily.manrope.regular,
    fontSize: 13,
    lineHeight: 19,
    color: colors.muted,
  },
  supportBtn: {
    backgroundColor: colors.forest,
    borderRadius: 999,
    minHeight: 46,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 4,
  },
  supportBtnText: {
    fontFamily: fontFamily.manrope.semibold,
    fontSize: 14,
    color: colors.sand,
  },
  checkboxRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 6,
  },
  checkboxBox: {
    width: 22,
    height: 22,
    borderRadius: 5,
    borderWidth: 1.5,
    borderColor: colors.muted,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkboxBoxChecked: {
    backgroundColor: colors.forest,
    borderColor: colors.forest,
  },
  checkboxLabel: {
    flex: 1,
    fontFamily: fontFamily.manrope.regular,
    fontSize: 14,
    color: colors.forest,
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    backgroundColor: '#F7F1E8',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#DDD0BA',
    padding: 12,
  },
  errorBannerText: {
    flex: 1,
    fontFamily: fontFamily.manrope.medium,
    fontSize: 13,
    lineHeight: 19,
    color: '#80513F',
  },
  actionsBlock: {
    gap: 12,
    marginTop: 8,
  },
  keepButton: {
    backgroundColor: '#FFFFFF',
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.border,
    minHeight: 52,
    alignItems: 'center',
    justifyContent: 'center',
  },
  keepButtonText: {
    fontFamily: fontFamily.manrope.semibold,
    fontSize: 15,
    color: colors.forest,
  },
  cancelButton: {
    backgroundColor: '#B53D4B',
    borderRadius: 999,
    minHeight: 52,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancelButtonDisabled: {
    backgroundColor: '#DFA0A6',
  },
  buttonDisabled: {
    opacity: 0.55,
  },
  cancelButtonText: {
    fontFamily: fontFamily.manrope.semibold,
    fontSize: 15,
    color: '#FFFFFF',
  },
  forestPillBtn: {
    backgroundColor: colors.forest,
    borderRadius: 999,
    minHeight: 52,
    alignItems: 'center',
    justifyContent: 'center',
    width: '100%',
  },
  forestPillBtnText: {
    fontFamily: fontFamily.manrope.semibold,
    fontSize: 15,
    color: colors.sand,
  },
  // ── Cancelling overlay modal ──────────────────────────────────────────────
  cancellingBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(27, 41, 21, 0.36)',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 28,
  },
  cancellingCard: {
    width: '100%',
    maxWidth: 340,
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    paddingVertical: 30,
    paddingHorizontal: 24,
    alignItems: 'center',
    gap: 12,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.14,
    shadowRadius: 20,
    elevation: 8,
  },
  cancellingTitle: {
    fontFamily: fontFamily.cormorant.medium,
    fontSize: 25,
    lineHeight: 30,
    color: colors.forest,
    textAlign: 'center',
    marginTop: 4,
  },
  cancellingSubtitle: {
    fontFamily: fontFamily.manrope.regular,
    fontSize: 13,
    color: colors.muted,
    textAlign: 'center',
  },
  // ── Booking cancelled receipt view ────────────────────────────────────────
  doneContainer: {
    flex: 1,
    maxWidth: 560,
    width: '100%',
    alignSelf: 'center',
    paddingTop: 10,
    justifyContent: 'space-between',
  },
  doneTopBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  doneTopSpacer: {
    width: 32,
  },
  closeIconBtn: {
    width: 32,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
  },
  doneBody: {
    flex: 1,
    gap: 16,
  },
  doneHeroBanner: {
    backgroundColor: '#EAE1D0',
    borderRadius: 16,
    paddingVertical: 28,
    paddingHorizontal: 20,
    alignItems: 'center',
    gap: 12,
  },
  doneCheckCircle: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.forest,
    alignItems: 'center',
    justifyContent: 'center',
  },
  doneHeroTitle: {
    fontFamily: fontFamily.cormorant.medium,
    fontSize: 28,
    lineHeight: 32,
    color: colors.forest,
    textAlign: 'center',
  },
  doneReceiptCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 20,
    gap: 6,
  },
  doneHotelName: {
    fontFamily: fontFamily.cormorant.medium,
    fontSize: 24,
    lineHeight: 28,
    color: colors.forest,
  },
  doneDateLine: {
    fontFamily: fontFamily.manrope.regular,
    fontSize: 12,
    color: colors.muted,
    marginBottom: 12,
  },
  doneRows: {
    gap: 14,
    marginTop: 4,
  },
  doneRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  doneRowLabel: {
    fontFamily: fontFamily.manrope.regular,
    fontSize: 13,
    color: colors.muted,
  },
  doneRowValueMuted: {
    fontFamily: fontFamily.manrope.medium,
    fontSize: 13,
    color: colors.forest,
  },
  doneRefundValue: {
    fontFamily: fontFamily.cormorant.medium,
    fontSize: 26,
    lineHeight: 30,
    color: colors.forest,
  },
  refundStatusPill: {
    backgroundColor: '#EAE1D0',
    borderRadius: 6,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  refundStatusPillText: {
    fontFamily: fontFamily.manrope.semibold,
    fontSize: 12,
    color: colors.forest,
  },
  // ── "We couldn't cancel yet" recovery view ────────────────────────────────
  retryContainer: {
    flex: 1,
    maxWidth: 560,
    width: '100%',
    alignSelf: 'center',
    paddingTop: 10,
    justifyContent: 'space-between',
  },
  retryCenterWrap: {
    flex: 1,
    justifyContent: 'center',
  },
  retryCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
    paddingVertical: 32,
    paddingHorizontal: 24,
    alignItems: 'center',
    gap: 12,
  },
  retrySpinnerWell: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: '#EAE1D0',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  retryTitle: {
    fontFamily: fontFamily.cormorant.medium,
    fontSize: 28,
    lineHeight: 32,
    color: colors.forest,
    textAlign: 'center',
  },
  retrySubtitle: {
    fontFamily: fontFamily.manrope.regular,
    fontSize: 14,
    lineHeight: 20,
    color: colors.muted,
    textAlign: 'center',
  },
  retryActions: {
    gap: 12,
  },
});
