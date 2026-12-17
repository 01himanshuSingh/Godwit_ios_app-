import * as Crypto from 'expo-crypto';

import { callFn } from '@/lib/firebase/functions';

import type { HotelHolderContact } from './hotelBooking';

export interface PrepareHotelCheckoutGuest {
  travellerId: string;
  type: 'adult' | 'child';
}

export interface PrepareHotelCheckoutParams {
  rateToken: string;
  hotelName?: string;
  holderContact: HotelHolderContact;
  rooms: {
    guests: PrepareHotelCheckoutGuest[];
  }[];
  language?: string;
}

export interface PrepareHotelCheckoutResponse {
  orderId: string;
  requestId?: string;
  state?: string;
  bookingReference?: string | null;
}

export interface FlywireSessionResponse {
  orderId?: string;
  amountCents: number;
  currency?: string;
  frontendConfig: {
    sdkUrl: string;
    clientId: string;
    portalCode: string;
  };
  session: {
    id: string;
    runId: string;
    runToken: string;
  };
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
  total?: string | number | null;
  amountCents?: number | null;
  expiresAt?: string | null;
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
    | 'payment_pending'
    | 'processing'
    | 'paid'
    | 'booking'
    | 'confirmed'
    | 'failed_refunding'
    | 'refunded'
    | 'failed'
    | 'canceled'
    | string;
  provider?: string | null;
  shouldPoll?: boolean;
  paymentStatus?: string | null;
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

/** Client payload for deployed hotel-payment callable `reserveHotelBooking`. */
export type ReserveHotelBookingGuest = PrepareHotelCheckoutGuest;

export interface ReserveHotelBookingParams {
  rateToken: string;
  hotelName?: string;
  holderContact: HotelHolderContact;
  rooms: {
    guests: ReserveHotelBookingGuest[];
  }[];
  language?: string;
}

export type ReserveHotelBookingResponse = HotelOrderStatusResponse;

export interface PendingHotelOrder {
  orderId: string;
  bookingReference?: string | null;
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
    order.state === 'canceled'
  );
}

export function isHotelOrderTerminal(order: HotelOrderStatusResponse): boolean {
  return isHotelBookingConfirmed(order) || isHotelOrderFailed(order);
}

/** Poll only while hotel is still confirming the reserve. */
export function shouldPollHotelReservation(
  order: HotelOrderStatusResponse | null | undefined,
): boolean {
  if (!order) return false;
  if (isHotelOrderTerminal(order)) return false;
  return order.state === 'booking' || order.shouldPoll === true;
}

/** @deprecated Pay path — kept for non-hotel modules; hotel flow uses reserveHotelBooking. */
export async function prepareHotelCheckout(
  payload: PrepareHotelCheckoutParams,
): Promise<PrepareHotelCheckoutResponse> {
  const fn = callFn<PrepareHotelCheckoutParams, PrepareHotelCheckoutResponse>(
    'prepareHotelCheckout',
  );
  const { data } = await fn(payload);
  return data;
}

/** @deprecated Pay path — hotel Phase 1 does not open Flywire. */
export async function createPaymentSession(orderId: string): Promise<FlywireSessionResponse> {
  const fn = callFn<{ orderId: string }, FlywireSessionResponse>('createPaymentSession');
  const { data } = await fn({ orderId });
  return data;
}

/**
 * Phase 1 hotel reserve (no Flywire).
 * Calls existing Cloud Function `reserveHotelBooking` in hotel-payment.
 */
export async function reserveHotelBooking(
  payload: ReserveHotelBookingParams,
): Promise<ReserveHotelBookingResponse> {
  const fn = callFn<ReserveHotelBookingParams, ReserveHotelBookingResponse>('reserveHotelBooking');
  const { data } = await fn(payload);
  return data;
}

export async function getHotelOrderStatus(
  orderId: string,
  refresh = true,
): Promise<HotelOrderStatusResponse> {
  const fn = callFn<{ orderId: string; refresh: boolean }, HotelOrderStatusResponse>(
    'getHotelOrderStatus',
  );
  const { data } = await fn({ orderId, refresh });
  return data;
}

let confirmedHotelOrder: HotelOrderStatusResponse | null = null;
let pendingHotelOrder: PendingHotelOrder | null = null;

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
