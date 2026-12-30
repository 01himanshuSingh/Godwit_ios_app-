/**
 * Rewrite third-party deep links before Expo Router matches a page.
 * Firebase email magic links open as `godwit:///__/auth/links?link=…`
 * or `https://<authDomain>/finishSignIn?flow=signup&oobCode=…`.
 *
 * Keep this file self-contained — Expo may load it before path aliases.
 * Signup links land on `/(auth)/sign-up`. Sign-in links land on `/(auth)/magic-link`.
 * Auth completion still runs via `useMagicLinkHandler`.
 */
function decodeDeepLinkPath(path: string): string {
  let value = path;
  for (let i = 0; i < 3; i += 1) {
    try {
      const next = decodeURIComponent(value.replace(/\+/g, '%20'));
      if (next === value) break;
      value = next;
    } catch {
      break;
    }
  }
  return value;
}

function isFirebaseAuthDeepLink(path: string): boolean {
  const value = path.trim();
  if (!value) return false;
  const decoded = decodeDeepLinkPath(value);
  return (
    value.includes('__/auth') ||
    value.includes('finishSignIn') ||
    value.includes('oobCode') ||
    value.includes('mode=signIn') ||
    value.includes('auth/action') ||
    value.includes('auth/magic-link') ||
    value.includes('flow=signup') ||
    value.includes('flow=signin') ||
    decoded.includes('__/auth') ||
    decoded.includes('finishSignIn') ||
    decoded.includes('oobCode') ||
    decoded.includes('flow=signup') ||
    decoded.includes('flow=signin')
  );
}

function isSignupMagicLink(path: string): boolean {
  const decoded = decodeDeepLinkPath(path);
  return (
    path.includes('flow=signup') ||
    path.includes('flow%3Dsignup') ||
    path.includes('flow%253Dsignup') ||
    decoded.includes('flow=signup')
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
      // Signup verify stays on Sign up. Sign-in still uses the magic-link wait screen.
      return isSignupMagicLink(path) ? '/(auth)/sign-up' : '/(auth)/magic-link';
    }
    return path;
  } catch {
    return '/(auth)/sign-in';
  }
}
