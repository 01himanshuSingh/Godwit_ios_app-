/** True only when a Firebase call failed because the device could not reach the server. */
export function isFirebaseNetworkError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const { code, message } = error as { code?: unknown; message?: unknown };
  const normalized = typeof code === 'string' ? code.replace(/^firestore\//, '') : '';
  if (
    normalized === 'auth/network-request-failed' ||
    normalized === 'unavailable' ||
    normalized === 'deadline-exceeded'
  ) {
    return true;
  }
  if (normalized) return false;
  return (
    typeof message === 'string' &&
    /network request failed|network error|client is offline/i.test(message)
  );
}
