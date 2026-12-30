/**
 * Landing route for Firebase email deep links (signup and sign-in).
 * Completing the link is handled globally by `useMagicLinkHandler`.
 */
import { useRouter, type Href } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AuthFlowSteps } from '@/auth/components/AuthFlowSteps';
import { useAuth } from '@/auth/providers/AuthProvider';
import { colors } from '@/ui/tokens/colors';
import { fontFamily } from '@/ui/tokens/typography';

const WAIT_MS = 12_000;

export function MagicLinkLandingScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const {
    pendingAuth,
    pendingSignupUser,
    session,
    magicLinkError,
    magicLinkVerifying,
    clearMagicLinkError,
  } = useAuth();
  const isSignup = pendingAuth?.mode === 'signup' || Boolean(pendingSignupUser);
  const [timedOut, setTimedOut] = useState(false);

  useEffect(() => {
    if (session?.clientId) {
      router.replace('/');
      return;
    }
    if (pendingSignupUser || pendingAuth?.mode === 'signup') {
      router.replace('/(auth)/sign-up' as Href);
    }
  }, [pendingAuth?.mode, pendingSignupUser, router, session?.clientId]);

  useEffect(() => {
    const timer = setTimeout(() => setTimedOut(true), WAIT_MS);
    return () => clearTimeout(timer);
  }, []);

  const stuck = timedOut && !pendingSignupUser && !session?.clientId && !magicLinkVerifying;
  const errorText = magicLinkVerifying ? null : magicLinkError;

  return (
    <View style={[styles.root, { paddingTop: insets.top, paddingBottom: insets.bottom + 24 }]}>
      <View style={styles.topBand} />
      <View style={styles.body}>
        <Text style={styles.brand} accessibilityRole="header">
          GODWIT
        </Text>
        {isSignup ? <AuthFlowSteps active={1} /> : null}
        <Text style={styles.eyebrow}>{isSignup ? 'VERIFY YOUR EMAIL' : 'SIGN IN'}</Text>
        <Text style={styles.title}>
          {errorText ? 'Couldn’t Open This Link' : 'Opening Your Email Link'}
        </Text>
        <Text style={styles.subtitle}>
          {errorText
            ? errorText
            : isSignup
              ? 'Confirming your email. Next you’ll add your name and phone.'
              : 'Signing you in. This only takes a moment.'}
        </Text>

        {!errorText && !stuck ? (
          <View style={styles.spinner} accessibilityLabel="Verifying email link">
            <ActivityIndicator color={colors.forest} />
            <Text style={styles.wait}>Please keep Godwit open.</Text>
          </View>
        ) : null}

        {errorText || stuck ? (
          <View style={styles.actions}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Continue from email"
              onPress={() => {
                clearMagicLinkError();
                router.replace((isSignup ? '/(auth)/sign-up' : '/(auth)/complete-login') as Href);
              }}
              style={({ pressed }) => [styles.button, pressed && styles.pressed]}
            >
              <Text style={styles.buttonLabel}>Check Email Again</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                clearMagicLinkError();
                router.replace((isSignup ? '/(auth)/sign-up' : '/(auth)/sign-in') as Href);
              }}
              style={styles.secondary}
            >
              <Text style={styles.secondaryLabel}>Start Over</Text>
            </Pressable>
          </View>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.background,
  },
  topBand: {
    height: 6,
    backgroundColor: colors.sand,
  },
  body: {
    flex: 1,
    paddingHorizontal: 24,
    paddingTop: 36,
  },
  brand: {
    fontFamily: fontFamily.cormorant.medium,
    fontSize: 32,
    lineHeight: 38,
    letterSpacing: 5,
    color: colors.forest,
    marginBottom: 20,
  },
  eyebrow: {
    fontFamily: fontFamily.manrope.medium,
    fontSize: 11,
    letterSpacing: 1.4,
    textTransform: 'uppercase',
    color: colors.muted,
    marginBottom: 10,
  },
  title: {
    fontFamily: fontFamily.cormorant.regular,
    fontSize: 34,
    lineHeight: 40,
    color: colors.forest,
  },
  subtitle: {
    marginTop: 10,
    fontFamily: fontFamily.manrope.regular,
    fontSize: 15,
    lineHeight: 22,
    color: colors.muted,
    maxWidth: 340,
  },
  spinner: {
    marginTop: 32,
    alignItems: 'flex-start',
    gap: 12,
  },
  wait: {
    fontFamily: fontFamily.manrope.regular,
    fontSize: 13,
    color: colors.muted,
  },
  actions: {
    marginTop: 28,
    gap: 12,
  },
  button: {
    minHeight: 50,
    borderRadius: 14,
    backgroundColor: colors.forest,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 20,
  },
  buttonLabel: {
    fontFamily: fontFamily.manrope.semibold,
    fontSize: 15,
    color: colors.primaryForeground,
  },
  secondary: {
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryLabel: {
    fontFamily: fontFamily.manrope.medium,
    fontSize: 14,
    color: colors.forest,
  },
  pressed: {
    opacity: 0.86,
  },
});
