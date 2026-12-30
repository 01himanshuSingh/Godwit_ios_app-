/** Shared detection for Firebase email-link / Hosting URLs that open the app. */

export function isFirebaseAuthDeepLink(path: string): boolean {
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

/** Expo Router path after a magic-link tap. Auth completion still runs in `useMagicLinkHandler`. */
export const MAGIC_LINK_ROUTE = '/(auth)/magic-link';
