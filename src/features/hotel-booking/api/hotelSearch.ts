import { callFn } from '@/lib/firebase/functions';

export interface HotelOccupancy {
  adults: number;
  childAges?: number[];
}

export interface HotelSearchParams {
  destinationId: string;
  checkInDate: string; // YYYY-MM-DD
  checkOutDate: string; // YYYY-MM-DD
  occupancies: HotelOccupancy[];
  page?: number;
  propertyTypes?: ('HOTEL' | 'RESORT')[];
}

export interface HotelAddress {
  line1?: string | null;
  line2?: string | null;
  city?: string | null;
  stateProvinceCode?: string | null;
  postalCode?: string | null;
  countryCode?: string | null;
}

export interface HotelLocation {
  lat: number;
  lng: number;
}

export interface HotelAmenity {
  code: string;
  label: string;
}

export interface HotelBestRate {
  currency?: string;
  total?: string | number | null;
  avgNightly?: string | number | null;
  payNow?: string | number | null;
  payAtProperty?: string | number | null;
  paymentModel?: string | null;
  bookable?: boolean | null;
  checkoutKind?: string | null;
  isRefundable?: boolean;
}

export interface HotelSearchItem {
  hotelId: string;
  id?: string;
  name: string;
  starRating?: number | null;
  address?: HotelAddress | null;
  location?: HotelLocation | null;
  thumbnails?: string[];
  propertyType?: string | null;
  amenities?: HotelAmenity[];
  bestRate?: HotelBestRate | null;
}

export interface HotelSearchResponse {
  requestId?: string;
  page?: number;
  hasMore?: boolean;
  hotels?: HotelSearchItem[];
}

export interface HotelSearchSession {
  destinationLabel: string;
  params: HotelSearchParams;
  response: HotelSearchResponse;
}

const DESTINATION_ID_MAP: Record<string, string> = {
  'Miami, Florida': 'cert_miami',
  'New York, New York': 'cert_new_york',
  'London, United Kingdom': 'cert_london',
  'Paris, France': 'cert_paris',
  'Dubai, United Arab Emirates': 'cert_dubai',
  'Tokyo, Japan': 'cert_tokyo',
  Maldives: 'cert_maldives',
  'Zurich, Switzerland': 'cert_zurich',
};

export function resolveDestinationId(label: string): string {
  const trimmed = label.trim();
  if (DESTINATION_ID_MAP[trimmed]) {
    return DESTINATION_ID_MAP[trimmed];
  }
  const slug = trimmed
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return slug || 'cert_miami';
}

export function parseRateAmount(value: string | number | null | undefined): number | null {
  if (typeof value === 'number' && !Number.isNaN(value)) return value;
  if (typeof value === 'string' && value.trim().length > 0) {
    const parsed = Number.parseFloat(value);
    return Number.isNaN(parsed) ? null : parsed;
  }
  return null;
}

export async function searchHotels(params: HotelSearchParams): Promise<HotelSearchResponse> {
  const fn = callFn<HotelSearchParams, HotelSearchResponse>('searchHotels');
  const { data } = await fn(params);
  return data;
}

let lastHotelSearchSession: HotelSearchSession | null = null;

export function setLastHotelSearchSession(session: HotelSearchSession | null): void {
  lastHotelSearchSession = session;
}

export function getLastHotelSearchSession(): HotelSearchSession | null {
  return lastHotelSearchSession;
}
