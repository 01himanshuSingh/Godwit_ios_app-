/**
 * Expo Go / early-dev handoff: paste Firebase magic link after Gmail copy.
 * Production / Dev Client: deep link calls the same complete path; supports both sign-in & sign-up.
 */
import * as Clipboard from 'expo-clipboard';
import { useRouter, type Href } from 'expo-router';
import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  type AppStateStatus,
  KeyboardAvoidingView,
  Linking,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AuthFlowSteps } from '@/auth/components/AuthFlowSteps';
import { useAuth } from '@/auth/providers/AuthProvider';
import { isFirebaseMagicLink } from '@/auth/services/magicLink/completeMagicLink';
import { getResendCooldownUntil } from '@/auth/services/pendingAuthStorage';
import { mapSignupCallableError } from '@/auth/services/signup/clientSignupApi';
import { colors } from '@/ui/tokens/colors';
import { fontFamily } from '@/ui/tokens/typography';

export function CompleteMagicLinkScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const {
    pendingAuth,
    pendingMagicLinkEmail,
    pendingSignupUser,
    completeMagicLinkSignIn,
    resendMagicLinkEmail,
    clearPendingMagicLink,
    magicLinkError,
    clearMagicLinkError,
  } = useAuth();

  const isSignupMode = pendingAuth?.mode === 'signup' || Boolean(pendingSignupUser);
  const email = pendingAuth?.email ?? pendingMagicLinkEmail ?? pendingSignupUser?.email ?? '';
  const [link, setLink] = useState('');
  const [focused, setFocused] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [resending, setResending] = useState(false);
  const [resendMessage, setResendMessage] = useState<string | null>(null);
  const [cooldownSeconds, setCooldownSeconds] = useState(0);
  const [localError, setLocalError] = useState<string | null>(null);

  useEffect(() => {
    if (pendingSignupUser || pendingAuth?.mode === 'signup') {
      router.replace('/(auth)/sign-up' as Href);
    }
  }, [pendingAuth?.mode, pendingSignupUser, router]);

  // Track resend cooldown countdown
  useEffect(() => {
    let active = true;
    let timer: ReturnType<typeof setInterval> | null = null;

    const syncCooldown = async () => {
      const until = await getResendCooldownUntil();
      const remaining = Math.max(0, Math.ceil((until - Date.now()) / 1000));
      if (!active) return;
      setCooldownSeconds(remaining);

      if (remaining > 0) {
        timer = setInterval(() => {
          const next = Math.max(0, Math.ceil((until - Date.now()) / 1000));
          setCooldownSeconds(next);
          if (next <= 0 && timer) {
            clearInterval(timer);
            timer = null;
          }
        }, 1000);
      }
    };

    void syncCooldown();

    return () => {
      active = false;
      if (timer) clearInterval(timer);
    };
  }, [pendingAuth?.sentAt]);

  useEffect(() => {
    if (!__DEV__) {
      return;
    }

    let cancelled = false;
    const readFromClipboard = () => {
      void Clipboard.getStringAsync()
        .then((raw) => {
          const text = raw.trim();
          if (!cancelled && text && isFirebaseMagicLink(text)) {
            setLink(text);
          }
        })
        .catch(() => {
          // Clipboard permission / empty — ignore
        });
    };

    readFromClipboard();

    const onChange = (state: AppStateStatus) => {
      if (state === 'active') {
        readFromClipboard();
      }
    };
    const sub = AppState.addEventListener('change', onChange);
    return () => {
      cancelled = true;
      sub.remove();
    };
  }, []);

  async function onVerify() {
    setLocalError(null);
    setResendMessage(null);
    clearMagicLinkError();
    const trimmed = link.trim();
    if (!trimmed) {
      setLocalError(
        isSignupMode
          ? 'Paste the verification link from your email.'
          : 'Paste the sign-in link from your email.',
      );
      return;
    }

    setSubmitting(true);
    try {
      const outcome = await completeMagicLinkSignIn(trimmed);
      if (outcome.nextStep === 'signup-details') {
        router.replace('/(auth)/sign-up' as Href);
      } else {
        router.replace('/');
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Verification failed.';
      setLocalError(message);
      if (/Request a new link|expired|already used/i.test(message)) {
        router.replace((isSignupMode ? '/(auth)/sign-up' : '/(auth)/sign-in') as Href);
      }
    } finally {
      setSubmitting(false);
    }
  }

  async function onResend() {
    if (resending || cooldownSeconds > 0) return;
    setLocalError(null);
    setResendMessage(null);
    clearMagicLinkError();

    setResending(true);
    try {
      await resendMagicLinkEmail();
      setResendMessage('A fresh link has been sent to your email.');
    } catch (err) {
      setLocalError(
        mapSignupCallableError(err, 'We couldn’t resend the link right now. Please try again.'),
      );
    } finally {
      setResending(false);
    }
  }

  async function onDifferentEmail() {
    await clearPendingMagicLink();
    router.replace((isSignupMode ? '/(auth)/sign-up' : '/(auth)/sign-in') as Href);
  }

  const errorText = localError ?? magicLinkError;

  return (
    <View style={[styles.root, { paddingTop: insets.top }]}>
      <View style={styles.topBand} />

      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <ScrollView
          contentContainerStyle={[
            styles.scroll,
            { paddingBottom: Math.max(insets.bottom, 24) + 16 },
          ]}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.hero}>
            <Text style={styles.brand} accessibilityRole="header">
              GODWIT
            </Text>
            {isSignupMode ? <AuthFlowSteps active={1} /> : null}
            <Text style={styles.eyebrow}>
              {isSignupMode ? 'VERIFY YOUR EMAIL' : 'CHECK YOUR EMAIL'}
            </Text>
            <Text style={styles.title}>
              {isSignupMode ? 'Check Your Inbox' : 'Complete Sign-In'}
            </Text>
            <Text style={styles.subtitle}>
              We sent a {isSignupMode ? 'verification' : 'sign-in'} link to {email || 'your email'}.
              Open that email on this phone and tap the link — Godwit will continue from there.
              {__DEV__
                ? ' In development, paste the full link below instead of opening it in a browser.'
                : ''}
            </Text>
          </View>

          <View style={styles.card}>
            {__DEV__ ? (
              <>
                <Text style={styles.label}>Magic link (Dev)</Text>
                <TextInput
                  style={[styles.input, styles.linkInput, focused && styles.inputFocused]}
                  autoCapitalize="none"
                  autoCorrect={false}
                  multiline
                  value={link}
                  onChangeText={setLink}
                  onFocus={() => setFocused(true)}
                  onBlur={() => setFocused(false)}
                  editable={!submitting}
                  placeholder="Paste the full Firebase link"
                  placeholderTextColor={colors.muted}
                  accessibilityLabel="Magic link"
                />

                {errorText ? (
                  <Text style={styles.error} accessibilityRole="alert">
                    {errorText}
                  </Text>
                ) : resendMessage ? (
                  <Text style={styles.successText}>{resendMessage}</Text>
                ) : (
                  <Text style={styles.hint}>
                    Do not open the link in Safari/Chrome first — long-press → Copy link address,
                    then return here.
                  </Text>
                )}

                <Pressable
                  style={[styles.button, submitting && styles.buttonDisabled]}
                  onPress={() => void onVerify()}
                  disabled={submitting || !link.trim()}
                  accessibilityRole="button"
                  accessibilityLabel={isSignupMode ? 'Verify and Continue' : 'Verify and Sign In'}
                >
                  {submitting ? (
                    <ActivityIndicator color={colors.primaryForeground} />
                  ) : (
                    <Text style={styles.buttonLabel}>
                      {isSignupMode ? 'Verify and Continue' : 'Verify and Sign In'}
                    </Text>
                  )}
                </Pressable>
              </>
            ) : errorText ? (
              <Text style={styles.error} accessibilityRole="alert">
                {errorText}
              </Text>
            ) : resendMessage ? (
              <Text style={styles.successText}>{resendMessage}</Text>
            ) : (
              <Text style={styles.hint}>
                Waiting for you to tap the {isSignupMode ? 'verification' : 'sign-in'} link in your
                email. Keep this app installed and this phone ready.
              </Text>
            )}

            {Platform.OS === 'ios' && !__DEV__ ? (
              <Pressable
                style={styles.button}
                onPress={() => {
                  void Linking.openURL('message://').catch(() => undefined);
                }}
                accessibilityRole="button"
                accessibilityLabel="Open Mail"
              >
                <Text style={styles.buttonLabel}>Open Mail</Text>
              </Pressable>
            ) : null}

            <Pressable
              style={[
                styles.secondary,
                (resending || cooldownSeconds > 0) && styles.secondaryDisabled,
              ]}
              onPress={() => void onResend()}
              disabled={resending || cooldownSeconds > 0 || submitting}
              accessibilityRole="button"
              accessibilityLabel="Resend email link"
            >
              <Text style={styles.secondaryLabel}>
                {resending
                  ? 'Sending New Link…'
                  : cooldownSeconds > 0
                    ? `Resend Link in ${cooldownSeconds}s`
                    : 'Resend Link'}
              </Text>
            </Pressable>

            <Pressable
              style={styles.secondaryCompact}
              onPress={() => void onDifferentEmail()}
              disabled={submitting || resending}
              accessibilityRole="button"
              accessibilityLabel="Use a Different Email"
            >
              <Text style={styles.secondaryMutedLabel}>Use a Different Email</Text>
            </Pressable>
          </View>

          {__DEV__ ? (
            <Text style={styles.footer}>Development handoff — paste replaces automatic open.</Text>
          ) : (
            <Text style={styles.footer}>
              {isSignupMode
                ? 'After you tap the link, Godwit opens and asks for your name and phone.'
                : 'Private access for Godwit clients only.'}
            </Text>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.background,
  },
  flex: {
    flex: 1,
  },
  topBand: {
    height: 6,
    backgroundColor: colors.sand,
  },
  scroll: {
    flexGrow: 1,
    paddingHorizontal: 24,
    paddingTop: 36,
  },
  hero: {
    marginBottom: 28,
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
  card: {
    backgroundColor: colors.card,
    borderRadius: 20,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    paddingHorizontal: 20,
    paddingTop: 22,
    paddingBottom: 22,
    shadowColor: colors.forest,
    shadowOpacity: 0.06,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 6 },
    elevation: 2,
  },
  label: {
    marginBottom: 8,
    fontFamily: fontFamily.manrope.medium,
    fontSize: 13,
    color: colors.accent,
  },
  input: {
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 16,
    paddingVertical: 14,
    fontFamily: fontFamily.manrope.regular,
    fontSize: 16,
    color: colors.forest,
  },
  linkInput: {
    minHeight: 96,
    textAlignVertical: 'top',
    fontSize: 13,
  },
  inputFocused: {
    borderColor: colors.accent,
  },
  hint: {
    marginTop: 12,
    fontFamily: fontFamily.manrope.regular,
    fontSize: 13,
    lineHeight: 18,
    color: colors.muted,
  },
  successText: {
    marginTop: 12,
    fontFamily: fontFamily.manrope.medium,
    fontSize: 13,
    lineHeight: 19,
    color: colors.forest,
  },
  error: {
    marginTop: 12,
    fontFamily: fontFamily.manrope.regular,
    fontSize: 14,
    lineHeight: 20,
    color: '#8B4A3F',
    backgroundColor: '#F7F1E8',
    borderWidth: 1,
    borderColor: '#DDD0BA',
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  button: {
    marginTop: 22,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 52,
    borderRadius: 26,
    backgroundColor: colors.forest,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.accent,
    paddingVertical: 14,
  },
  buttonDisabled: {
    opacity: 0.72,
  },
  buttonLabel: {
    fontFamily: fontFamily.manrope.semibold,
    fontSize: 16,
    color: colors.sand,
  },
  secondary: {
    marginTop: 16,
    alignItems: 'center',
    paddingVertical: 8,
  },
  secondaryDisabled: {
    opacity: 0.55,
  },
  secondaryCompact: {
    marginTop: 4,
    alignItems: 'center',
    paddingVertical: 6,
  },
  secondaryLabel: {
    fontFamily: fontFamily.manrope.semibold,
    fontSize: 14,
    color: colors.forest,
  },
  secondaryMutedLabel: {
    fontFamily: fontFamily.manrope.medium,
    fontSize: 14,
    color: colors.accent,
  },
  footer: {
    marginTop: 28,
    textAlign: 'center',
    fontFamily: fontFamily.manrope.regular,
    fontSize: 12,
    letterSpacing: 0.2,
    color: colors.muted,
  },
});
