import { callFn } from '@/lib/firebase/functions';

import type { HotelHolderContact } from './hotelBooking';

export interface PrepareHotelCheckoutGuest {
  type: 'adult' | 'child';
  givenName: string;
  surname: string;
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
  updatedAt?: string | null;
  message?: string | null;
}

export interface PendingHotelOrder {
  orderId: string;
  bookingReference?: string | null;
}

export function hotelConfirmationNumber(
  order: HotelOrderStatusResponse | null | undefined,
): string | null {
  const nested = order?.confirmation?.confirmationNumber?.trim();
  if (nested) return nested;
  const topLevel = order?.confirmationNumber?.trim();
  return topLevel || null;
}

export function isHotelPaymentReceived(
  order: HotelOrderStatusResponse | null | undefined,
): boolean {
  if (!order) return false;
  const paymentStatus = (order.paymentStatus || '').trim().toUpperCase();
  if (paymentStatus === 'FULLY_PAID' || paymentStatus === 'PAID' || paymentStatus === 'COMPLETED') {
    return true;
  }
  return order.state === 'confirmed' || order.state === 'processing';
}

export function isHotelBookingConfirmed(
  order: HotelOrderStatusResponse | null | undefined,
): boolean {
  if (!order) return false;
  const confirmationStatus = (order.confirmation?.status || '').trim().toLowerCase();
  if (order.state === 'confirmed' || confirmationStatus === 'confirmed') return true;
  return Boolean(order.confirmation && hotelConfirmationNumber(order));
}

export function isHotelOrderTerminal(order: HotelOrderStatusResponse): boolean {
  return (
    isHotelBookingConfirmed(order) ||
    order.state === 'refunded' ||
    order.state === 'failed' ||
    order.state === 'canceled'
  );
}

export async function prepareHotelCheckout(
  payload: PrepareHotelCheckoutParams,
): Promise<PrepareHotelCheckoutResponse> {
  const fn = callFn<PrepareHotelCheckoutParams, PrepareHotelCheckoutResponse>(
    'prepareHotelCheckout',
  );
  const { data } = await fn(payload);
  return data;
}

export async function createPaymentSession(orderId: string): Promise<FlywireSessionResponse> {
  const fn = callFn<{ orderId: string }, FlywireSessionResponse>('createPaymentSession');
  const { data } = await fn({ orderId });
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
