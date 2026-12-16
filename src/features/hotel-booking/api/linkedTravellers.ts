import { callFn } from '@/lib/firebase/functions';
import { getTravellersForClientSafe } from '@/lib/firebase/customers/getTravellersForClient';
import type { ClientTraveller } from '@/lib/firebase/customers/travellerTypes';

export type LinkedTravellerType = 'adult' | 'child';

export interface LinkedTraveller {
  travellerId: string;
  givenName: string;
  surname: string;
  fullName: string;
  type: LinkedTravellerType;
}

export interface ListLinkedTravellersResponse {
  travellers: LinkedTraveller[];
  count: number;
  clientId?: string;
  source?: 'callable' | 'firestore';
}

function splitName(fullName: string): { givenName: string; surname: string } {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return { givenName: 'Traveller', surname: 'Guest' };
  if (parts.length === 1) return { givenName: parts[0], surname: parts[0] };
  return { givenName: parts[0], surname: parts.slice(1).join(' ') };
}

function mapClientTraveller(traveller: ClientTraveller): LinkedTraveller {
  const raw = traveller.raw ?? {};
  const given =
    (typeof raw.givenName === 'string' && raw.givenName.trim()) ||
    (typeof raw.firstName === 'string' && raw.firstName.trim()) ||
    null;
  const surname =
    (typeof raw.surname === 'string' && raw.surname.trim()) ||
    (typeof raw.lastName === 'string' && raw.lastName.trim()) ||
    null;
  const names =
    given && surname
      ? { givenName: given, surname }
      : splitName(traveller.name?.trim() || traveller.customerId);

  return {
    travellerId: traveller.customerId,
    givenName: names.givenName,
    surname: names.surname,
    fullName: traveller.name?.trim() || `${names.givenName} ${names.surname}`.trim(),
    type: traveller.isMinor ? 'child' : 'adult',
  };
}

function isMissingCallableError(error: unknown): boolean {
  const code = String((error as { code?: string } | null)?.code || '').toLowerCase();
  const message = String((error as { message?: string } | null)?.message || '').toLowerCase();
  return (
    code.includes('not-found') ||
    code.includes('unimplemented') ||
    message.includes('not-found') ||
    message.includes('not found') ||
    message.includes('does not exist')
  );
}

export async function listLinkedTravellers(
  params: { limit?: number } = {},
): Promise<ListLinkedTravellersResponse> {
  const fn = callFn<{ limit?: number }, ListLinkedTravellersResponse>('listLinkedTravellers');
  const { data } = await fn(params);
  return {
    travellers: Array.isArray(data?.travellers) ? data.travellers : [],
    count: typeof data?.count === 'number' ? data.count : (data?.travellers?.length ?? 0),
    clientId: data?.clientId,
    source: 'callable',
  };
}

/**
 * Preferred: callable `listLinkedTravellers`.
 * Fallback: existing Firestore travellers query used by Profile/Requests
 * (callable is not deployed on every environment yet).
 */
export async function loadLinkedTravellersForBooking(input: {
  adminId: string;
  clientId: string;
  limit?: number;
}): Promise<ListLinkedTravellersResponse> {
  try {
    return await listLinkedTravellers({ limit: input.limit });
  } catch (error) {
    if (!isMissingCallableError(error)) {
      // Auth / permission / network errors: still try Firestore if we have scope.
      console.warn('[hotel-booking] listLinkedTravellers failed, trying Firestore fallback', {
        code: (error as { code?: string } | null)?.code,
        message: (error as { message?: string } | null)?.message,
      });
    }

    const adminId = input.adminId.trim();
    const clientId = input.clientId.trim();
    if (!adminId || !clientId) {
      throw error instanceof Error
        ? error
        : new Error('Unable to load linked travellers for this client.');
    }

    const result = await getTravellersForClientSafe(adminId, clientId);
    if (result.errorMessage) {
      throw new Error(result.errorMessage);
    }

    const travellers = result.travellers.map(mapClientTraveller);
    return {
      travellers,
      count: travellers.length,
      clientId,
      source: 'firestore',
    };
  }
}

export function linkedTravellerDisplayName(traveller: LinkedTraveller): string {
  const full = traveller.fullName?.trim();
  if (full) return full;
  return `${traveller.givenName} ${traveller.surname}`.trim() || traveller.travellerId;
}
