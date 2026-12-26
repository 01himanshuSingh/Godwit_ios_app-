import { format, isValid, parseISO } from 'date-fns';

import {
  formatHotelCheckoutLabel,
  isCertPrepaidCheckout,
  type HotelRoomOption,
  type HotelRoomRate,
} from '@/features/hotel-booking/api/hotelAvailability';

export function formatHotelMoney(
  value: string | number | null | undefined,
  currency = 'USD',
): string | null {
  const numeric =
    typeof value === 'number'
      ? Number.isFinite(value)
        ? value
        : null
      : typeof value === 'string' && value.trim()
        ? Number.parseFloat(value)
        : null;
  if (numeric === null || Number.isNaN(numeric)) return null;
  const symbol = currency === 'USD' ? '$' : `${currency} `;
  return `${symbol}${numeric.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function formatRateTitle(rate: HotelRoomRate): string {
  const named = (rate.rateName ?? '').trim();
  if (named) {
    if (named === named.toUpperCase()) {
      return named.charAt(0) + named.slice(1).toLowerCase();
    }
    return named;
  }
  if (isCertPrepaidCheckout(rate)) return 'Prepaid';
  if (rate.cancellationPolicy?.isRefundable) return 'Flexible';
  const checkoutLabel = formatHotelCheckoutLabel(rate);
  if (checkoutLabel) return checkoutLabel;
  return 'Standard rate';
}

export function formatCancellationLine(rate: HotelRoomRate): string {
  const policy = rate.cancellationPolicy;
  if (policy?.isRefundable === false && !policy.freeCancellationUntil) {
    return 'Non-refundable';
  }
  if (policy?.freeCancellationUntil) {
    const parsed = parseISO(policy.freeCancellationUntil);
    if (isValid(parsed)) {
      return `Free cancellation until ${format(parsed, 'd MMM yyyy')}`;
    }
  }
  if (policy?.isRefundable) return 'Free cancellation';
  if (policy?.description?.trim()) return policy.description.trim();
  return 'Cancellation terms are confirmed at the next step';
}

function extractRoomSize(description?: string | null): string | null {
  if (!description) return null;
  const match = description.match(/(\d+(?:[.,]\d+)?\s*(?:m²|m2|sqm|sq\.?\s*m|ft²|sq\.?\s*ft))/i);
  return match?.[1]?.replace(/\s+/g, ' ') ?? null;
}

export function formatRoomMeta(room: HotelRoomOption): string {
  return [room.bedding, extractRoomSize(room.roomDescription), room.roomViewName]
    .map((part) => (part ?? '').trim())
    .filter(Boolean)
    .join(' · ');
}
