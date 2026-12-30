/**
 * Rewrite third-party deep links before Expo Router matches a page.
 * Firebase email magic links open as `godwit:///__/auth/links?link=…`
 * or `https://<authDomain>/finishSignIn?flow=signup&oobCode=…`.
 *
 * Keep this file self-contained — Expo may load it before path aliases.
 * Auth completion still runs via `useMagicLinkHandler`.
 */
function isFirebaseAuthDeepLink(path: string): boolean {
  const value = path.trim();
  if (!value) return false;
  return (
    value.includes('__/auth') ||
    value.includes('finishSignIn') ||
    value.includes('oobCode') ||
    value.includes('mode=signIn') ||
    value.includes('auth/action') ||
    value.includes('auth/magic-link') ||
    value.includes('flow=signup') ||
    value.includes('flow=signin')
  );
}

export function redirectSystemPath({
  path,
  initial: _initial,
}: {
  path: string;
  initial: boolean;
}): string {
  try {
    if (isFirebaseAuthDeepLink(path)) {
      return '/(auth)/magic-link';
    }
    return path;
  } catch {
    return '/(auth)/sign-in';
  }
}
