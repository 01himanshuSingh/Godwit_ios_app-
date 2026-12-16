import { useQuery } from '@tanstack/react-query';

import {
  loadLinkedTravellersForBooking,
  type LinkedTraveller,
} from '@/features/hotel-booking/api/linkedTravellers';
import { useActiveClientProfile } from '@/lib/session/useActiveClientProfile';

export function useLinkedTravellers() {
  const { profile, isHydrating } = useActiveClientProfile();
  const adminId = profile?.adminId?.trim() ?? '';
  const clientId = profile?.clientId?.trim() ?? '';
  const enabled = Boolean(adminId && clientId) && !isHydrating;

  const query = useQuery({
    queryKey: ['hotel-booking', 'linked-travellers', adminId, clientId],
    queryFn: () => loadLinkedTravellersForBooking({ adminId, clientId }),
    enabled,
  });

  const travellers: LinkedTraveller[] = query.data?.travellers ?? [];
  const waitingForScope = isHydrating || (!enabled && !query.isError);

  return {
    travellers,
    count: query.data?.count ?? travellers.length,
    source: query.data?.source,
    isLoading: waitingForScope || (enabled && query.isPending),
    isFetching: query.isFetching,
    isError:
      Boolean(query.isError) || (enabled === false && !isHydrating && (!adminId || !clientId)),
    errorMessage:
      !isHydrating && (!adminId || !clientId)
        ? 'Sign in with an active client to load linked travellers.'
        : query.error instanceof Error
          ? query.error.message
          : query.isError
            ? 'Unable to load linked travellers.'
            : null,
    refetch: query.refetch,
  };
}
