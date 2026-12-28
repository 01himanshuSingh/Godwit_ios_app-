/**
 * Map create-traveller failures to short, user-facing copy.
 */
import type { CreateClientTravellerErrorKind } from '@/lib/firebase/customers/createClientTravellerTypes';

export function classifyCreateClientTravellerError(error: unknown): CreateClientTravellerErrorKind {
  if (
    typeof error === 'object' &&
    error !== null &&
    'kind' in error &&
    typeof (error as { kind?: unknown }).kind === 'string'
  ) {
    return (error as { kind: CreateClientTravellerErrorKind }).kind;
  }

  const code =
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    typeof (error as { code?: unknown }).code === 'string'
      ? (error as { code: string }).code.toLowerCase()
      : '';
  const message =
    error instanceof Error ? error.message.toLowerCase() : String(error).toLowerCase();
  const blob = `${code} ${message}`;

  if (
    blob.includes('missing_scope') ||
    blob.includes('missing admin') ||
    blob.includes('missing client') ||
    blob.includes('adminid or clientid')
  ) {
    return 'missing_scope';
  }
  if (
    blob.includes('unauthenticated') ||
    blob.includes('auth/') ||
    blob.includes('session expired') ||
    blob.includes('sign in')
  ) {
    return 'auth';
  }
  if (blob.includes('permission-denied') || blob.includes('insufficient permissions')) {
    return 'permission';
  }
  if (
    blob.includes('unavailable') ||
    blob.includes('deadline-exceeded') ||
    blob.includes('offline') ||
    blob.includes('network')
  ) {
    return 'offline';
  }
  if (blob.includes('duplicate_mobile') || blob.includes('already exists')) {
    return 'duplicate_mobile';
  }
  if (blob.includes('client_inactive') || blob.includes('inactive')) {
    return 'client_inactive';
  }
  if (blob.includes('client_missing') || blob.includes('client not found')) {
    return 'client_missing';
  }
  if (blob.includes('encryption') || blob.includes('crypto')) {
    return 'crypto';
  }
  if (blob.includes('validation') || blob.includes('required') || blob.includes('invalid')) {
    return 'validation';
  }
  return 'unknown';
}

export function mapCreateClientTravellerErrorToMessage(error: unknown): string {
  switch (classifyCreateClientTravellerError(error)) {
    case 'missing_scope':
    case 'auth':
      return 'Account details are missing. Please sign in again.';
    case 'permission':
      return 'You don’t have permission to add travellers for this account.';
    case 'offline':
      return 'Connection issue. Check your network and try again.';
    case 'client_inactive':
      return 'This account is inactive. Please contact your concierge.';
    case 'client_missing':
      return 'Account details are missing. Please sign in again.';
    case 'duplicate_mobile':
      return error instanceof Error && error.message.trim()
        ? error.message.trim()
        : 'A traveller with this mobile number already exists.';
    case 'account_changed':
      return 'Your active account changed. Please reopen Add Traveller.';
    case 'already_saved':
      return 'This traveller was already saved by your previous attempt. The saved details were not changed.';
    case 'crypto':
      return 'Couldn’t secure the mobile number. Please try again.';
    case 'validation':
      return error instanceof Error && error.message.trim()
        ? error.message.trim()
        : 'Please check the form and try again.';
    default:
      return 'Couldn’t add traveller. Please try again.';
  }
}
