import { formatTripDateHeader } from '@/features/trips/utils/upcomingTripsUi';
import type { ChatLinkedContext } from '@/lib/firebase/chat/chatTypes';
import type { ClientSaleTrip } from '@/lib/firebase/sales/getClientUpcomingSales';

type SaleChatSource = Pick<
  ClientSaleTrip,
  | 'saleId'
  | 'confirmationNo'
  | 'displayTitle'
  | 'serviceTypeLabel'
  | 'travelDateKey'
  | 'destinationCity'
>;

/** Same linked record for trip-detail Ask Godwit and the Messages sale picker. */
export function saleChatContext(trip: SaleChatSource): ChatLinkedContext {
  const title = trip.displayTitle.trim() || trip.serviceTypeLabel.trim() || 'Trip';
  const date = trip.travelDateKey ? formatTripDateHeader(trip.travelDateKey) : '';
  const city = trip.destinationCity?.trim() || '';
  const subtitle = [date, city].filter(Boolean).join(' · ');

  return {
    domain: 'sale',
    entityId: trip.saleId.trim(),
    referenceCode: trip.confirmationNo?.trim() || '',
    title,
    ...(subtitle ? { subtitle } : {}),
  };
}
