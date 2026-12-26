import { callFn } from '@/lib/firebase/functions';

import type { HotelRateCancellationPolicy, HotelRatePriceBreakdown } from './hotelAvailability';
import type { HotelOccupancy } from './hotelSearch';

export interface HotelPriceCheckRefreshPolicy {
  autoRefreshBeforeExpirySeconds?: number;
}

export interface HotelPriceCheckResponse {
  requestId?: string;
  rateToken: string;
  rateName?: string | null;
  rateDescription?: string | null;
  rateCode?: string | null;
  boardTypeCode?: string | null;
  boardTypeName?: string | null;
  availableRooms?: number | null;
  paymentModel?: string | null;
  bookable?: boolean | null;
  checkoutKind?: string | null;
  priceBreakdown?: HotelRatePriceBreakdown | null;
  cancellationPolicy?: HotelRateCancellationPolicy | null;
  paymentPolicy?: string | Record<string, unknown> | null;
  roomName?: string | null;
  roomDescription?: string | null;
  bedding?: string | null;
  roomViewCode?: string | null;
  roomViewName?: string | null;
  hasPriceChanged: boolean;
  hotelId: string;
  checkInDate: string;
  checkOutDate: string;
  occupancies: HotelOccupancy[];
  total: string;
  currency: string;
  quotedAt?: string | null;
  expiresAt?: string | null;
  expiresInSeconds?: number | null;
  refreshPolicy?: HotelPriceCheckRefreshPolicy | null;
}

export async function priceCheckHotel(rateToken: string): Promise<HotelPriceCheckResponse> {
  const fn = callFn<{ rateToken: string }, HotelPriceCheckResponse>('priceCheckHotel');
  const { data } = await fn({ rateToken });
  return data;
}

export function isRateUnavailableError(err: unknown): boolean {
  const code = (err as { code?: string } | null)?.code ?? '';
  return (
    code === 'failed-precondition' ||
    code === 'functions/failed-precondition' ||
    code === 'not-found' ||
    code === 'functions/not-found'
  );
}

export function isTokenExpiredError(err: unknown): boolean {
  const code = (err as { code?: string } | null)?.code ?? '';
  return code === 'invalid-argument' || code === 'functions/invalid-argument';
}

export function friendlyPriceCheckError(err: unknown): { title: string; subtitle: string } {
  const code = (err as { code?: string } | null)?.code ?? '';
  if (code.includes('invalid-argument')) {
    return {
      title: 'This Rate Has Expired',
      subtitle: 'Please return to rooms and select a rate again.',
    };
  }
  if (code.includes('resource-exhausted')) {
    return {
      title: 'Too Many Requests',
      subtitle: 'Please wait a moment and try again.',
    };
  }
  if (code.includes('unavailable')) {
    return {
      title: 'Connection Interrupted',
      subtitle: 'Try again in a moment to confirm your price.',
    };
  }
  return {
    title: 'We Could Not Confirm\nThis Price Right Now',
    subtitle: 'Please try again in a moment.',
  };
}

let activeBookingQuote: HotelPriceCheckResponse | null = null;
let activeQuoteReceivedAtMs = 0;

/**
 * Compute remaining quote lifetime from server-provided `expiresInSeconds`
 * and local elapsed time (immune to device clock skew).
 */
export function computeQuoteSecondsLeft(
  quote: Pick<HotelPriceCheckResponse, 'expiresInSeconds'> | null | undefined,
  receivedAtMs: number,
  nowMs: number = Date.now(),
): number {
  if (!quote) return 0;
  const ttl = quote.expiresInSeconds;
  if (typeof ttl === 'number' && Number.isFinite(ttl) && ttl > 0) {
    const elapsedSeconds = Math.max(0, Math.floor((nowMs - receivedAtMs) / 1000));
    return Math.max(0, Math.floor(ttl) - elapsedSeconds);
  }
  return 0;
}

export function setActiveBookingQuote(
  quote: HotelPriceCheckResponse | null,
  receivedAtMs: number = Date.now(),
): void {
  activeBookingQuote = quote;
  activeQuoteReceivedAtMs = quote ? receivedAtMs : 0;
}

export function getActiveBookingQuote(): HotelPriceCheckResponse | null {
  return activeBookingQuote;
}

export function getActiveQuoteReceivedAtMs(): number {
  return activeQuoteReceivedAtMs;
}

export function getActiveQuoteSecondsLeft(nowMs: number = Date.now()): number {
  return computeQuoteSecondsLeft(activeBookingQuote, activeQuoteReceivedAtMs, nowMs);
}
