/**
 * Auth gate: Firebase + validated client session required for app surfaces.
 * - Verified signup user awaiting Step 3 (`registerClientAccount`) → sign-up
 * - Signup wait / verify → sign-up (same page)
 * - Sign-in pending magic-link wait → complete-login (survives Expo Go reload)
 * - Unauthenticated users can navigate freely between sign-in, sign-up, complete-login, and magic-link.
 * Cold-start spinner is handled by GodwitBootGate — keep this surface quiet.
 */
import { useRouter, useSegments, type Href } from 'expo-router';
import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';

import { useAuth } from '@/auth/providers/AuthProvider';
import { useActiveClientProfile } from '@/lib/session/useActiveClientProfile';
import { colors } from '@/ui/tokens/colors';

const COMPLETE_LOGIN_HREF = '/(auth)/complete-login' as Href;
const SIGN_IN_HREF = '/(auth)/sign-in' as Href;
const SIGN_UP_HREF = '/(auth)/sign-up' as Href;

type AuthGateProps = {
  children: React.ReactNode;
};

export function AuthGate({ children }: AuthGateProps) {
  const router = useRouter();
  const segments = useSegments();
  const { session, isLoading: authLoading, pendingAuth, pendingSignupUser } = useAuth();
  const { profile, isHydrating } = useActiveClientProfile();

  const ready = !authLoading && !isHydrating;
  const signedIn = Boolean(
    session?.clientId?.trim() && profile?.clientId?.trim() && profile?.adminId?.trim(),
  );
  const inAuthGroup = segments[0] === '(auth)';
  const authScreen = String(segments[1] ?? '');
  const onCompleteLogin = inAuthGroup && authScreen === 'complete-login';
  const onMagicLink = inAuthGroup && authScreen === 'magic-link';
  const onSignUp = inAuthGroup && authScreen === 'sign-up';
  const waitingForLink = Boolean(pendingAuth?.email) && !pendingSignupUser;

  useEffect(() => {
    if (!ready) return;

    if (signedIn && inAuthGroup) {
      router.replace('/');
      return;
    }

    if (!signedIn && pendingSignupUser && !onSignUp) {
      router.replace(SIGN_UP_HREF);
      return;
    }

    // Signup stays on Sign up: wait, verify, then details. Sign-in still uses complete-login.
    if (!signedIn && waitingForLink && pendingAuth?.mode === 'signup' && !onSignUp) {
      router.replace(SIGN_UP_HREF);
      return;
    }

    if (
      !signedIn &&
      waitingForLink &&
      pendingAuth?.mode !== 'signup' &&
      !onCompleteLogin &&
      !onMagicLink
    ) {
      router.replace(COMPLETE_LOGIN_HREF);
      return;
    }

    if (!signedIn && !waitingForLink && !pendingSignupUser && !inAuthGroup) {
      router.replace(SIGN_IN_HREF);
    }
  }, [
    ready,
    signedIn,
    inAuthGroup,
    waitingForLink,
    pendingAuth?.mode,
    pendingSignupUser,
    onCompleteLogin,
    onMagicLink,
    onSignUp,
    router,
  ]);

  // Boot splash covers first paint; keep a quiet brand surface while redirecting.
  if (!ready || (!signedIn && !inAuthGroup)) {
    return <View style={styles.boot} />;
  }

  return <>{children}</>;
}

const styles = StyleSheet.create({
  boot: {
    flex: 1,
    backgroundColor: colors.background,
  },
});
