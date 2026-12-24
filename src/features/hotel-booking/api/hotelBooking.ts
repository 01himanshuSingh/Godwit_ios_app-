import type { HotelRateCancellationPolicy, HotelRatePriceBreakdown } from './hotelAvailability';
import type { HotelAddress, HotelLocation } from './hotelSearch';

export interface HotelHolderPhone {
  countryCode: string; // digits without "+", e.g. "91" or "1"
  number: string; // digits only
}

export interface HotelHolderContact {
  email: string;
  phone: HotelHolderPhone;
}

export interface HotelBookingGuest {
  travellerId: string;
  type: 'adult' | 'child';
  /** Display-only. Server copies canonical names from CRM for travellerId. */
  givenName?: string;
  surname?: string;
}

export interface HotelBookingRoom {
  guests: HotelBookingGuest[];
}

export interface HotelBillingAddress {
  line1: string;
  city: string;
  stateProvinceCode?: string;
  postalCode: string;
  countryCode: string;
}

export interface HotelBookingConfirmationResponse {
  requestId?: string;
  bookingId: string;
  confirmationNumber?: string | null;
  status: string;
  paymentActionUrl?: string | null;
  hotel: {
    hotelId: string;
    name: string;
    address?: HotelAddress | null;
    location?: HotelLocation | null;
    checkInStartTime?: string | null;
    checkOutTime?: string | null;
  };
  stay: {
    checkInDate: string;
    checkOutDate: string;
  };
  reservation: {
    roomName?: string | null;
    rateName?: string | null;
    boardTypeName?: string | null;
    paymentModel?: string | null;
    specialInstruction?: string | null;
  };
  holderContact: HotelHolderContact;
  priceBreakdown?: HotelRatePriceBreakdown | null;
  cancellationPolicy?: HotelRateCancellationPolicy | null;
  createdAt?: string | null;
}

export interface HotelGuestDetailsDraft {
  holderContact: HotelHolderContact;
  rooms: HotelBookingRoom[];
  acceptedTerms: boolean;
}

let guestDetailsDraft: HotelGuestDetailsDraft | null = null;
let lastBookingConfirmation: HotelBookingConfirmationResponse | null = null;

export function setGuestDetailsDraft(draft: HotelGuestDetailsDraft | null): void {
  guestDetailsDraft = draft;
}

export function getGuestDetailsDraft(): HotelGuestDetailsDraft | null {
  return guestDetailsDraft;
}

export function setLastBookingConfirmation(
  confirmation: HotelBookingConfirmationResponse | null,
): void {
  lastBookingConfirmation = confirmation;
}

export function getLastBookingConfirmation(): HotelBookingConfirmationResponse | null {
  return lastBookingConfirmation;
}
