import * as Crypto from 'expo-crypto';

import { getFirebaseAuth } from '@/lib/firebase/firebaseAuth';
import { callFn } from '@/lib/firebase/functions';

import type { HotelBillingAddress, HotelHolderContact } from './hotelBooking';

export type HotelBookingChannel = 'mobile_app';

export interface ReserveHotelBookingGuest {
  travellerId: string;
  type: 'adult' | 'child';
}

export interface HotelOrderConfirmation {
  bookingId?: string | null;
  confirmationNumber?: string | null;
  status?: string | null;
}

export interface HotelOrderQuoteSummary {
  hotelId?: string | null;
  hotelName?: string | null;
  roomName?: string | null;
  rateName?: string | null;
  checkInDate?: string | null;
  checkOutDate?: string | null;
  currency?: string | null;
  roomPrice?: string | number | null;
  taxesAndFees?: string | number | null;
  payNow?: string | number | null;
  payAtProperty?: string | number | null;
  checkoutKind?: string | null;
  total?: string | number | null;
  amountCents?: number | null;
  expiresAt?: string | null;
  expiresInSeconds?: number | null;
  cancellationPolicy?: unknown | null;
}

export interface HotelOrderRefundSummary {
  status?: string | null;
  reason?: string | null;
}

/** CRM snapshot returned on confirmed hotel orders (when CF presents it). */
export interface HotelOrderCrmSummary {
  syncStatus?: string | null;
  saleId?: string | null;
  invoiceId?: string | null;
  saleCode?: string | null;
  voucherStatus?: string | null;
}

export interface HotelOrderStatusResponse {
  requestId?: string;
  orderId: string;
  state:
    | 'pending'
    | 'quoted'
    | 'frozen'
    | 'payment_pending'
    | 'processing'
    | 'requires_action'
    | 'paid'
    | 'booking'
    | 'confirmed'
    | 'failed_refunding'
    | 'refunded'
    | 'failed'
    | 'canceled'
    | 'cancelled'
    | string;
  provider?: string | null;
  checkoutKind?: string | null;
  shouldPoll?: boolean;
  paymentStatus?: string | null;
  /** 3DS / challenge URL when `state === 'requires_action'`. */
  paymentActionUrl?: string | null;
  quote?: HotelOrderQuoteSummary | null;
  confirmation?: HotelOrderConfirmation | null;
  confirmationNumber?: string | null;
  bookingId?: string | null;
  bookingReference?: string | null;
  hotelName?: string | null;
  checkInDate?: string | null;
  checkOutDate?: string | null;
  total?: string | number | null;
  currency?: string | null;
  refund?: HotelOrderRefundSummary | null;
  /** Instant Sale id when already known on the order. */
  saleId?: string | null;
  /** CRM sync / Instant Sale linkage (saleId → sales/{saleId}.confirmationDoc). */
  crm?: HotelOrderCrmSummary | null;
  updatedAt?: string | null;
  message?: string | null;
}

/**
 * Freeze quote callable (`freezeHotelQuote`) — auth required.
 * Never send uid, clientId, adminId, price, or IP.
 */
export interface FreezeHotelQuoteParams {
  rateToken: string;
  idempotencyKey: string;
  hotelName: string;
  bookingChannel: HotelBookingChannel;
}

export interface FreezeHotelQuoteResponse {
  requestId?: string;
  orderId: string;
  state?: string;
  checkoutKind?: string | null;
  rateToken?: string;
  quote?: HotelOrderQuoteSummary | null;
  expiresAt?: string | null;
  expiresInSeconds?: number | null;
  total?: string | number | null;
  currency?: string | null;
  message?: string | null;
}

/** Pay-at-Property guarantee card — keep in memory only, never log or persist. */
export interface HotelGuaranteeCard {
  cardTypeCode: string; // "VI", "MC", "AX", "DC", "DS"
  cardNumber: string; // digits only
  expiryDate: string; // "YYYY-MM"
  cardSecurityCode: string;
  holderGivenName: string;
  holderSurname: string;
  billingAddress: HotelBillingAddress;
}

/** Client payload for deployed hotel-payment callable `reserveHotelBooking`. */
export interface ReserveHotelBookingParams {
  idempotencyKey: string;
  /** Exact total string from `freezeHotelQuote` (e.g. "230.00"). */
  acceptedTotal: string;
  bookingChannel: HotelBookingChannel;
  holderContact: HotelHolderContact;
  rooms: {
    guests: ReserveHotelBookingGuest[];
  }[];
  card: HotelGuaranteeCard;
}

export type ReserveHotelBookingResponse = HotelOrderStatusResponse;

export interface PreviewHotelCancelResponse {
  requestId?: string;
  orderId?: string;
  bookingReference?: string | null;
  previewFingerprint?: string | null;
  selfServiceAllowed?: boolean;
  cancellable?: boolean;
  cancelType?: 'refundable' | 'partially_refundable' | 'non_refundable' | string | null;
  isRefundable?: boolean;
  /** Server-authored primary cancellation terms / warning copy — display verbatim. */
  warning?: string | null;
  freeCancellationUntil?: string | null;
  policySummary?: string | null;
  supplierCancelFee?: string | number | null;
  /** Estimated refund credit; null means unknown (never display $0). */
  cancelCredit?: string | number | null;
  penaltyAmount?: string | number | null;
  refundAmount?: string | number | null;
  currency?: string | null;
  requiresAck?: boolean;
  message?: string | null;
}

export interface CancelHotelBookingParams {
  orderId: string;
  previewFingerprint?: string;
  ack?: boolean;
  reason?: string;
  bookingChannel: HotelBookingChannel;
}

export type HotelCancelErrorReason =
  | 'cancel_ack_required'
  | 'fee_changed'
  | 'non_refundable_staff_only'
  | 'cancel_not_self_service'
  | 'checkin_already_passed'
  | string;

export interface ParsedHotelCancelError {
  reason: HotelCancelErrorReason | null;
  message: string;
  contactSupport: boolean;
}

export interface CancelHotelContext {
  orderId: string;
  hotelName?: string | null;
  checkInDate?: string | null;
  checkOutDate?: string | null;
  hotelImage?: string | null;
  bookingReference?: string | null;
}

export interface CancelHotelBookingResponse {
  requestId?: string;
  ok?: boolean;
  orderId?: string;
  state?: string;
  status?: string;
  cancellationId?: string | null;
  penaltyAmount?: string | number | null;
  supplierCancelFee?: string | number | null;
  refundAmount?: string | number | null;
  cancelCredit?: string | number | null;
  refundStatus?: string | null;
  currency?: string | null;
  message?: string | null;
}

export interface PendingHotelOrder {
  orderId: string;
  bookingReference?: string | null;
}

export type HotelBookingErrorReason =
  | 'payment_model_not_allowed'
  | 'quote_expired'
  | 'quote_expiring_soon'
  | 'price_mismatch'
  | 'occupancy_mismatch'
  | 'linked_traveller_required'
  | string;

export interface ParsedHotelBookingError {
  reason: HotelBookingErrorReason | null;
  message: string;
  updatedTotal?: string | null;
  updatedCurrency?: string | null;
}

export function extractHotelBookingError(err: unknown): ParsedHotelBookingError {
  const errObj = err as {
    code?: string;
    message?: string;
    details?: Record<string, unknown> | null;
  } | null;

  const details = errObj?.details && typeof errObj.details === 'object' ? errObj.details : null;
  const reason =
    typeof details?.reason === 'string' && details.reason.trim()
      ? details.reason.trim().toLowerCase()
      : null;

  const updatedTotalRaw =
    details?.expectedTotal ?? details?.newTotal ?? details?.currentTotal ?? details?.total;
  const updatedTotal =
    typeof updatedTotalRaw === 'string' || typeof updatedTotalRaw === 'number'
      ? String(updatedTotalRaw)
      : null;
  const updatedCurrency =
    typeof details?.currency === 'string' && details.currency.trim()
      ? details.currency.trim()
      : null;

  const rawMessage = (errObj?.message || '').replace(/^FirebaseError:\s*/i, '').trim();

  switch (reason) {
    case 'payment_model_not_allowed':
      return {
        reason,
        message: 'This rate is not currently bookable. Please select another available rate.',
      };
    case 'quote_expired':
    case 'quote_expiring_soon':
      return {
        reason,
        message: 'Your locked price has expired. Return to review to refresh the price.',
      };
    case 'price_mismatch':
      return {
        reason,
        updatedTotal,
        updatedCurrency,
        message: updatedTotal
          ? `The room price updated to ${updatedCurrency ? `${updatedCurrency} ` : ''}${updatedTotal}. Review the updated total before confirming.`
          : 'The room price changed. Please return to review to confirm the updated total.',
      };
    case 'occupancy_mismatch':
      return {
        reason,
        message:
          'Guest counts do not match the selected room occupancy. Please update your guests.',
      };
    case 'linked_traveller_required':
      return {
        reason,
        message: 'Please select guests from your linked travellers list.',
      };
    default:
      return {
        reason,
        updatedTotal,
        updatedCurrency,
        message: rawMessage || 'Unable to complete this action. Please try again.',
      };
  }
}

export function extractFrozenTotalString(
  frozen: FreezeHotelQuoteResponse | null | undefined,
  fallbackTotal?: string | number | null,
): string {
  const raw = frozen?.quote?.total ?? frozen?.total ?? fallbackTotal ?? '';
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return raw.toFixed(2);
  }
  return typeof raw === 'string' ? raw.trim() : '';
}

export function hotelConfirmationNumber(
  order: Pick<HotelOrderStatusResponse, 'confirmation' | 'confirmationNumber'> | null | undefined,
): string | null {
  const nested = order?.confirmation?.confirmationNumber?.trim();
  if (nested) return nested;
  const topLevel = order?.confirmationNumber?.trim();
  return topLevel || null;
}

/**
 * Instant Sale id for voucher PDF (`sales/{saleId}.confirmationDoc`).
 * Prefer `crm.saleId` / `saleId`; else deterministic `app_hot_{sha256(orderId)[0..20]}`
 * matching hotel-payment CRM sync.
 */
export async function resolveHotelOrderSaleId(
  order: Pick<HotelOrderStatusResponse, 'orderId' | 'saleId' | 'crm'> | null | undefined,
): Promise<string | null> {
  const fromCrm = order?.crm?.saleId?.trim() || order?.saleId?.trim() || '';
  if (fromCrm) return fromCrm;

  const orderId = order?.orderId?.trim() || '';
  if (!orderId) return null;

  const digest = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, orderId);
  return `app_hot_${digest.slice(0, 20)}`;
}

export function isHotelBookingConfirmed(
  order: HotelOrderStatusResponse | null | undefined,
): boolean {
  if (!order) return false;
  if (order.state === 'canceled' || order.state === 'cancelled') return false;
  const confirmationStatus = (order.confirmation?.status || '').trim().toLowerCase();
  if (order.state === 'confirmed' || confirmationStatus === 'confirmed') return true;
  return Boolean(hotelConfirmationNumber(order));
}

export function isHotelOrderFailed(order: HotelOrderStatusResponse | null | undefined): boolean {
  if (!order) return false;
  return (
    order.state === 'failed' ||
    order.state === 'failed_refunding' ||
    order.state === 'refunded' ||
    order.state === 'canceled' ||
    order.state === 'cancelled'
  );
}

export function isHotelOrderTerminal(order: HotelOrderStatusResponse): boolean {
  return isHotelBookingConfirmed(order) || isHotelOrderFailed(order);
}

/**
 * Poll `getHotelOrderStatus({ orderId, refresh: true })` every 3–5s while `shouldPoll` is true
 * or state is `processing`, `requires_action`, or `booking`.
 */
export function shouldPollHotelReservation(
  order: HotelOrderStatusResponse | null | undefined,
): boolean {
  if (!order) return false;
  if (isHotelOrderTerminal(order)) return false;
  return (
    order.shouldPoll === true ||
    order.state === 'processing' ||
    order.state === 'requires_action' ||
    order.state === 'booking'
  );
}

async function ensureSignedInIdToken(): Promise<void> {
  const currentUser = getFirebaseAuth().currentUser;
  if (!currentUser) {
    throw new Error('Please sign in to continue with your hotel reservation.');
  }
  await currentUser.getIdToken();
}

/**
 * Freeze the reviewed hotel quote with the checkout's `idempotencyKey` (auth required).
 * Same key on freeze + reserve guarantees the same `orderId` (double-tap safe).
 */
export async function freezeHotelQuote(
  payload: Omit<FreezeHotelQuoteParams, 'bookingChannel'>,
): Promise<FreezeHotelQuoteResponse> {
  await ensureSignedInIdToken();
  const fn = callFn<FreezeHotelQuoteParams, FreezeHotelQuoteResponse>('freezeHotelQuote');
  const { data } = await fn({
    rateToken: payload.rateToken,
    idempotencyKey: payload.idempotencyKey,
    hotelName: payload.hotelName,
    bookingChannel: 'mobile_app',
  });
  return data;
}

/**
 * Pay-at-Property hotel reservation with linked travellers + guarantee card (auth required).
 * Calls `reserveHotelBooking` in hotel-payment. Never logs or persists card details.
 */
export async function reserveHotelBooking(
  payload: Omit<ReserveHotelBookingParams, 'bookingChannel'>,
): Promise<ReserveHotelBookingResponse> {
  await ensureSignedInIdToken();
  const fn = callFn<ReserveHotelBookingParams, ReserveHotelBookingResponse>('reserveHotelBooking');
  const { data } = await fn({
    idempotencyKey: payload.idempotencyKey,
    acceptedTotal: payload.acceptedTotal,
    bookingChannel: 'mobile_app',
    holderContact: payload.holderContact,
    rooms: payload.rooms,
    card: payload.card,
  });
  return data;
}

export async function getHotelOrderStatus(
  orderId: string,
  refresh = true,
): Promise<HotelOrderStatusResponse> {
  await ensureSignedInIdToken();
  const fn = callFn<{ orderId: string; refresh: boolean }, HotelOrderStatusResponse>(
    'getHotelOrderStatus',
  );
  const { data } = await fn({ orderId, refresh });
  return data;
}

export async function previewHotelCancel(orderId: string): Promise<PreviewHotelCancelResponse> {
  await ensureSignedInIdToken();
  const fn = callFn<{ orderId: string }, PreviewHotelCancelResponse>('previewHotelCancel');
  const { data } = await fn({ orderId });
  return data;
}

export function extractHotelCancelError(err: unknown): ParsedHotelCancelError {
  const errObj = err as {
    message?: string;
    details?: Record<string, unknown> | null;
  } | null;

  const details = errObj?.details && typeof errObj.details === 'object' ? errObj.details : null;
  const reason =
    typeof details?.reason === 'string' && details.reason.trim()
      ? details.reason.trim().toLowerCase()
      : null;
  const rawMessage = (errObj?.message || '').replace(/^FirebaseError:\s*/i, '').trim();

  switch (reason) {
    case 'cancel_ack_required':
      return {
        reason,
        message: 'Please confirm that you understand the cancellation terms before continuing.',
        contactSupport: false,
      };
    case 'fee_changed':
      return {
        reason,
        message:
          'Cancellation terms or refund amounts just updated. Please review the refreshed terms and confirm again.',
        contactSupport: false,
      };
    case 'non_refundable_staff_only':
    case 'cancel_not_self_service':
    case 'checkin_already_passed':
      return {
        reason,
        message:
          rawMessage ||
          'Self-service cancellation is not available for this booking. Please contact Godwit support.',
        contactSupport: true,
      };
    default:
      return {
        reason,
        message: rawMessage || 'Unable to complete cancellation right now. Please try again.',
        contactSupport: false,
      };
  }
}

export async function cancelHotelBooking(params: {
  orderId: string;
  previewFingerprint?: string | null;
  ack?: boolean;
  reason?: string;
}): Promise<CancelHotelBookingResponse> {
  await ensureSignedInIdToken();
  const fn = callFn<CancelHotelBookingParams, CancelHotelBookingResponse>('cancelHotelBooking');
  // Strict schema on server: send only the allowed keys.
  const payload: CancelHotelBookingParams = {
    orderId: params.orderId,
    ...(params.previewFingerprint?.trim()
      ? { previewFingerprint: params.previewFingerprint.trim() }
      : {}),
    ...(params.ack === true ? { ack: true } : {}),
    reason: params.reason ?? 'guest_self_cancel',
    bookingChannel: 'mobile_app',
  };
  const { data } = await fn(payload);
  return data;
}

let frozenHotelQuote: FreezeHotelQuoteResponse | null = null;
let confirmedHotelOrder: HotelOrderStatusResponse | null = null;
let pendingHotelOrder: PendingHotelOrder | null = null;
let cancelHotelContext: CancelHotelContext | null = null;

export function setCancelHotelContext(ctx: CancelHotelContext | null): void {
  cancelHotelContext = ctx;
}

export function getCancelHotelContext(): CancelHotelContext | null {
  return cancelHotelContext;
}

export function setFrozenHotelQuote(quote: FreezeHotelQuoteResponse | null): void {
  frozenHotelQuote = quote;
}

export function getFrozenHotelQuote(): FreezeHotelQuoteResponse | null {
  return frozenHotelQuote;
}

export function setPendingHotelOrder(order: PendingHotelOrder | null): void {
  pendingHotelOrder = order;
}

export function getPendingHotelOrder(): PendingHotelOrder | null {
  return pendingHotelOrder;
}

export function setConfirmedHotelOrder(order: HotelOrderStatusResponse | null): void {
  confirmedHotelOrder = order;
}

export function getConfirmedHotelOrder(): HotelOrderStatusResponse | null {
  return confirmedHotelOrder;
}
