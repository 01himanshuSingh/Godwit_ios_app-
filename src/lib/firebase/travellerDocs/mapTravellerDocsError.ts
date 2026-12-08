/**
 * User-facing errors for passport/visa upload — never raw CF codes.
 */

export function mapTravellerDocsErrorToMessage(error: unknown): string {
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
    blob.includes('unauthenticated') ||
    blob.includes('auth/') ||
    blob.includes('sign in') ||
    blob.includes('missing_scope')
  ) {
    return 'Account details are missing. Please sign in again.';
  }
  if (
    blob.includes('permission-denied') ||
    blob.includes('not-linked') ||
    blob.includes('ownership') ||
    blob.includes('does not belong')
  ) {
    return 'You don’t have access to documents for this traveller.';
  }
  if (
    blob.includes('not-found') ||
    blob.includes('functions/not-found') ||
    blob.includes('not-deployed') ||
    blob.includes('does not exist')
  ) {
    return 'Document upload isn’t available yet. Please try again later or contact your concierge.';
  }
  if (
    blob.includes('unavailable') ||
    blob.includes('deadline') ||
    blob.includes('network') ||
    blob.includes('offline')
  ) {
    return 'Connection issue. Check your network and try again.';
  }
  if (
    blob.includes('invalid-argument') ||
    blob.includes('validation') ||
    blob.includes('mime') ||
    blob.includes('too large') ||
    blob.includes('file')
  ) {
    return error instanceof Error && error.message.trim() && !error.message.includes('firebase')
      ? error.message.trim()
      : 'Please check the file and dates, then try again.';
  }
  if (blob.includes('already-exists') || blob.includes('idempotency')) {
    return 'This document was already saved.';
  }
  return 'Couldn’t save document. Please try again.';
}
