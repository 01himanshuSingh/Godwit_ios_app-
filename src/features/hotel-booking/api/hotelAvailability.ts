import * as Crypto from 'expo-crypto';

import { callFn } from '@/lib/firebase/functions';

import type { HotelOccupancy } from './hotelSearch';

export interface HotelAvailabilityParams {
  hotelId: string;
  checkInDate: string; // YYYY-MM-DD
  checkOutDate: string; // YYYY-MM-DD
  occupancies: HotelOccupancy[];
}

export interface HotelRatePriceBreakdown {
  currency?: string;
  total?: string | number | null;
  avgNightly?: string | number | null;
  baseRate?: string | number | null;
  taxes?: string | number | null;
  fees?: string | number | null;
  payNow?: string | number | null;
  payAtProperty?: string | number | null;
  dailyPrices?: (string | number)[];
}

export interface HotelRateCancellationPolicy {
  isRefundable?: boolean;
  description?: string | null;
  freeCancellationUntil?: string | null;
  cancelPenalties?: unknown[];
}

export type HotelCheckoutKind = 'pay_at_property' | 'cert_prepaid';

export interface HotelRoomRate {
  rateToken: string;
  rateName?: string | null;
  rateDescription?: string | null;
  boardTypeCode?: string | null;
  boardTypeName?: string | null;
  availableRooms?: number | null;
  paymentModel?: string | null;
  /** Server-authoritative bookability flag (true for pay_at_property and enabled cert_prepaid). */
  bookable?: boolean | null;
  /** Server-authoritative checkout flow kind ("pay_at_property" | "cert_prepaid"). */
  checkoutKind?: HotelCheckoutKind | string | null;
  priceBreakdown?: HotelRatePriceBreakdown | null;
  cancellationPolicy?: HotelRateCancellationPolicy | null;
}

export interface HotelRoomOption {
  roomKey: string;
  roomName: string;
  roomDescription?: string | null;
  bedding?: string | null;
  roomViewCode?: string | null;
  roomViewName?: string | null;
  images?: string[] | null;
  rates: HotelRoomRate[];
}

export interface HotelAvailabilityResponse {
  requestId?: string;
  hotelId: string;
  hasAvailability: boolean;
  rooms: HotelRoomOption[];
}

export interface SelectedRoomRateForCheckout {
  hotelId: string;
  hotelName: string;
  room: HotelRoomOption;
  rate: HotelRoomRate;
  /** One UUID v4 per checkout attempt; regenerated whenever the user picks a new rate. */
  idempotencyKey: string;
}

export function isPayAtPropertyRate(rate: Pick<HotelRoomRate, 'paymentModel'>): boolean {
  return (rate.paymentModel ?? '').trim().toLowerCase() === 'pay_at_property';
}

/**
 * Determine whether a rate can be booked in the mobile V2 checkout flow.
 * Trusts server-provided `bookable` when present (so `bookable: false` is always rejected),
 * and falls back to `paymentModel === 'pay_at_property'` if `bookable` is omitted.
 */
export function isBookableHotelRate(
  rate: Pick<HotelRoomRate, 'bookable' | 'paymentModel'>,
): boolean {
  if (typeof rate.bookable === 'boolean') {
    return rate.bookable;
  }
  return isPayAtPropertyRate(rate);
}

export function isCertPrepaidCheckout(
  source: { checkoutKind?: string | null } | null | undefined,
): boolean {
  return (source?.checkoutKind ?? '').trim().toLowerCase() === 'cert_prepaid';
}

export function formatHotelCheckoutLabel(
  source: { checkoutKind?: string | null; paymentModel?: string | null } | null | undefined,
): string {
  if (isCertPrepaidCheckout(source)) {
    return 'Pay now (test)';
  }
  const kind = (source?.checkoutKind ?? '').trim().toLowerCase();
  const model = (source?.paymentModel ?? '').trim().toLowerCase();
  if (kind === 'pay_at_property' || model === 'pay_at_property') {
    return 'Pay at property';
  }
  if (model) {
    const cleaned = model.replace(/_/g, ' ');
    return cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
  }
  return '';
}

export async function getHotelAvailability(
  params: HotelAvailabilityParams,
): Promise<HotelAvailabilityResponse> {
  const fn = callFn<HotelAvailabilityParams, HotelAvailabilityResponse>('getHotelAvailability');
  const { data } = await fn(params);
  return data;
}

let selectedRoomRateForCheckout: SelectedRoomRateForCheckout | null = null;

export function setSelectedRoomRateForCheckout(
  selection: Omit<SelectedRoomRateForCheckout, 'idempotencyKey'> | null,
): SelectedRoomRateForCheckout | null {
  if (!selection) {
    selectedRoomRateForCheckout = null;
    return null;
  }
  // Always mint a fresh UUID v4 idempotencyKey when a rate is picked.
  selectedRoomRateForCheckout = {
    ...selection,
    idempotencyKey: Crypto.randomUUID(),
  };
  return selectedRoomRateForCheckout;
}

export function getSelectedRoomRateForCheckout(): SelectedRoomRateForCheckout | null {
  return selectedRoomRateForCheckout;
}

export function getCheckoutIdempotencyKey(): string {
  if (selectedRoomRateForCheckout?.idempotencyKey) {
    return selectedRoomRateForCheckout.idempotencyKey;
  }
  return Crypto.randomUUID();
}

/** Mint a brand-new UUID v4 when a frozen quote expires (`quote_expired` / `quote_expiring_soon`). */
export function regenerateCheckoutIdempotencyKey(): string {
  const nextKey = Crypto.randomUUID();
  if (selectedRoomRateForCheckout) {
    selectedRoomRateForCheckout = {
      ...selectedRoomRateForCheckout,
      idempotencyKey: nextKey,
    };
  }
  return nextKey;
}
