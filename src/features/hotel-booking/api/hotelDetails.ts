import { callFn } from '@/lib/firebase/functions';

import type { HotelAddress, HotelAmenity, HotelLocation, HotelSearchItem } from './hotelSearch';

export interface HotelCheckInDetails {
  startTime?: string | null;
  endTime?: string | null;
  instructions?: string | null;
  minAge?: number | string | null;
}

export interface HotelCheckOutDetails {
  time?: string | null;
  instructions?: string | null;
}

export interface HotelDetailsResponse {
  requestId?: string;
  hotelId: string;
  name: string;
  starRating?: number | null;
  propertyType?: string | null;
  address?: HotelAddress | null;
  location?: HotelLocation | null;
  images?: string[] | null;
  descriptions?: Record<string, string | null | undefined> | string | null;
  amenities?: HotelAmenity[] | null;
  checkIn?: HotelCheckInDetails | null;
  checkOut?: HotelCheckOutDetails | null;
  policies?: Record<string, string | null | undefined> | string | null;
  acceptedPaymentMethods?: string[] | null;
}

export async function getHotelDetails(hotelId: string): Promise<HotelDetailsResponse> {
  const fn = callFn<{ hotelId: string }, HotelDetailsResponse>('getHotelDetails');
  const { data } = await fn({ hotelId });
  return data;
}

let selectedHotelForDetails: HotelSearchItem | null = null;

export function setSelectedHotelForDetails(hotel: HotelSearchItem | null): void {
  selectedHotelForDetails = hotel;
}

export function getSelectedHotelForDetails(): HotelSearchItem | null {
  return selectedHotelForDetails;
}
