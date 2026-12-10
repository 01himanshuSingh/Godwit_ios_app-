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

export interface HotelRoomRate {
  rateToken: string;
  rateName?: string | null;
  rateDescription?: string | null;
  boardTypeCode?: string | null;
  boardTypeName?: string | null;
  availableRooms?: number | null;
  paymentModel?: string | null;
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
  selection: SelectedRoomRateForCheckout | null,
): void {
  selectedRoomRateForCheckout = selection;
}

export function getSelectedRoomRateForCheckout(): SelectedRoomRateForCheckout | null {
  return selectedRoomRateForCheckout;
}
