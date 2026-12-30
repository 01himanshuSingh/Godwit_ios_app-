/**
 * Client Sign Up flow, all on this screen:
 * - Step 1: Email availability check (`checkClientSignupEmail`) + send passwordless verification link.
 * - Step 2: Stay here while waiting. `useMagicLinkHandler` verifies the tapped link once.
 * - Step 3: Client details & account activation (`registerClientAccount`), auto-resumed if app closes mid-signup.
 */
import { Ionicons } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';
import { useRouter, type Href } from 'expo-router';
import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  type AppStateStatus,
  KeyboardAvoidingView,
  Linking,
  Modal,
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
import {
  isAlreadyExistsError,
  mapSignupCallableError,
} from '@/auth/services/signup/clientSignupApi';
import { isSignInNoClientMessage, SIGNUP_ACCOUNT_SETUP_MESSAGE } from '@/lib/firebase/appUsers';
import { colors } from '@/ui/tokens/colors';
import { fontFamily } from '@/ui/tokens/typography';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const COUNTRY_CODE_PATTERN = /^\+\d{1,4}$/;

function normalizePhoneDigits(raw: string): string {
  return raw.replace(/[^\d]/g, '');
}

function normalizeCountryCode(raw: string): string {
  const digits = raw.replace(/[^\d]/g, '').slice(0, 4);
  return digits ? `+${digits}` : '+';
}

export function SignUpScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const {
    pendingAuth,
    pendingMagicLinkEmail,
    pendingSignupUser,
    startSignupMagicLink,
    completeMagicLinkSignIn,
    resendMagicLinkEmail,
    clearPendingMagicLink,
    completeClientRegistration,
    cancelPendingSignup,
    magicLinkError,
    magicLinkVerifying,
    clearMagicLinkError,
  } = useAuth();

  // Step 1 state
  const [email, setEmail] = useState('');
  const [emailFocused, setEmailFocused] = useState(false);
  const [alreadyExistsEmail, setAlreadyExistsEmail] = useState<string | null>(null);

  // Step 3 state
  const [name, setName] = useState('');
  const [countryCode, setCountryCode] = useState('+91');
  const [phone, setPhone] = useState('');
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [termsModalOpen, setTermsModalOpen] = useState(false);
  const [focusedField, setFocusedField] = useState<'name' | 'code' | 'phone' | null>(null);

  // Shared state
  const [submitting, setSubmitting] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [link, setLink] = useState('');
  const [linkFocused, setLinkFocused] = useState(false);
  const [resending, setResending] = useState(false);
  const [resendMessage, setResendMessage] = useState<string | null>(null);
  const [cooldownSeconds, setCooldownSeconds] = useState(0);

  const isDetailsStep = Boolean(pendingSignupUser);
  const waitingEmail = pendingAuth?.email || pendingMagicLinkEmail || '';
  const isWaitingStep = !isDetailsStep && pendingAuth?.mode === 'signup' && Boolean(waitingEmail);
  const rawErrorText = localError ?? magicLinkError;
  // Sign-in denial must never appear on the signup / registration screens.
  const errorText =
    rawErrorText && isSignInNoClientMessage(rawErrorText)
      ? SIGNUP_ACCOUNT_SETUP_MESSAGE
      : rawErrorText;

  async function onCheckEmailAndSendLink() {
    setLocalError(null);
    setAlreadyExistsEmail(null);
    clearMagicLinkError();

    const normalized = email.trim().toLowerCase();
    if (!EMAIL_PATTERN.test(normalized)) {
      setLocalError('Enter a valid email address.');
      return;
    }

    setSubmitting(true);
    try {
      await startSignupMagicLink(normalized);
    } catch (err) {
      if (isAlreadyExistsError(err)) {
        setAlreadyExistsEmail(normalized);
        setLocalError(mapSignupCallableError(err, 'An account with this email already exists.'));
      } else {
        setLocalError(
          mapSignupCallableError(err, 'We couldn’t send a verification link. Please try again.'),
        );
      }
    } finally {
      setSubmitting(false);
    }
  }

  function onSwitchToSignIn(prefillEmail?: string) {
    clearMagicLinkError();
    if (prefillEmail) {
      router.replace({
        pathname: '/(auth)/sign-in',
        params: { email: prefillEmail },
      });
    } else {
      router.replace('/(auth)/sign-in' as Href);
    }
  }

  const trimmedName = name.trim();
  const normalizedCode = countryCode.trim();
  const phoneDigits = normalizePhoneDigits(phone);
  const canSubmitDetails =
    !submitting &&
    trimmedName.length >= 2 &&
    COUNTRY_CODE_PATTERN.test(normalizedCode) &&
    phoneDigits.length >= 6 &&
    termsAccepted;

  async function onSubmitRegistration() {
    setLocalError(null);
    clearMagicLinkError();

    if (trimmedName.length < 2) {
      setLocalError('Enter your full name (at least 2 characters).');
      return;
    }
    if (!COUNTRY_CODE_PATTERN.test(normalizedCode)) {
      setLocalError('Enter a valid country code (e.g. +91).');
      return;
    }
    if (phoneDigits.length < 6) {
      setLocalError('Enter a valid phone number.');
      return;
    }
    if (!termsAccepted) {
      setLocalError('Please accept the Terms & Conditions to create your account.');
      return;
    }

    setSubmitting(true);
    try {
      await completeClientRegistration({
        name: trimmedName,
        contactPhone: phoneDigits,
        contactPhoneCountryCode: normalizedCode,
        termsAccepted: true,
        termsVersion: 'v1',
      });
      router.replace('/');
    } catch (err) {
      setLocalError(
        mapSignupCallableError(err, 'We couldn’t finish creating your account. Please try again.'),
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function onCancelDetailsStep() {
    setLocalError(null);
    setSubmitting(true);
    try {
      await cancelPendingSignup();
    } finally {
      setSubmitting(false);
    }
  }

  async function onResendLink() {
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
    setLocalError(null);
    setResendMessage(null);
    clearMagicLinkError();
    setLink('');
    await clearPendingMagicLink();
  }

  async function onPasteVerify() {
    setLocalError(null);
    clearMagicLinkError();
    const trimmed = link.trim();
    if (!trimmed) {
      setLocalError('Paste the verification link from your email.');
      return;
    }
    setSubmitting(true);
    try {
      await completeMagicLinkSignIn(trimmed);
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Verification failed.');
    } finally {
      setSubmitting(false);
    }
  }

  useEffect(() => {
    if (!isWaitingStep) return;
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
  }, [isWaitingStep, pendingAuth?.sentAt]);

  useEffect(() => {
    if (!__DEV__ || !isWaitingStep) return;
    let cancelled = false;
    const readFromClipboard = () => {
      void Clipboard.getStringAsync()
        .then((raw) => {
          const text = raw.trim();
          if (!cancelled && text && isFirebaseMagicLink(text)) setLink(text);
        })
        .catch(() => undefined);
    };
    readFromClipboard();
    const onChange = (state: AppStateStatus) => {
      if (state === 'active') readFromClipboard();
    };
    const sub = AppState.addEventListener('change', onChange);
    return () => {
      cancelled = true;
      sub.remove();
    };
  }, [isWaitingStep]);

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
            { paddingBottom: Math.max(insets.bottom, 24) + 20 },
          ]}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.hero}>
            <Text style={styles.brand} accessibilityRole="header">
              GODWIT
            </Text>
            <AuthFlowSteps active={isDetailsStep ? 2 : isWaitingStep ? 1 : 0} />
            <Text style={styles.eyebrow}>
              {isDetailsStep
                ? 'YOUR DETAILS'
                : isWaitingStep
                  ? 'VERIFY YOUR EMAIL'
                  : 'CREATE ACCOUNT'}
            </Text>
            <Text style={styles.title}>
              {isDetailsStep
                ? 'Almost There'
                : isWaitingStep
                  ? magicLinkVerifying
                    ? 'Confirming Your Email'
                    : 'Check Your Inbox'
                  : 'Join Godwit'}
            </Text>
            <Text style={styles.subtitle}>
              {isDetailsStep
                ? 'Your email is verified. Add your name and phone so your Godwit team can reach you.'
                : isWaitingStep
                  ? magicLinkVerifying
                    ? 'Hold on while Godwit confirms the link from your email.'
                    : `We sent one link to ${waitingEmail}. Tap it on this phone. Godwit verifies it here and continues. You do not need a second email.`
                  : 'No password. Enter your email and we’ll send a one-time link. Tapping it on this phone opens Godwit and continues automatically.'}
            </Text>
          </View>

          {isWaitingStep ? (
            <View style={styles.card}>
              {magicLinkVerifying ? (
                <View style={styles.verifyingRow}>
                  <ActivityIndicator color={colors.forest} />
                  <Text style={styles.verifyingHint}>Confirming your email link…</Text>
                </View>
              ) : errorText ? (
                <Text style={styles.error} accessibilityRole="alert">
                  {errorText}
                </Text>
              ) : resendMessage ? (
                <Text style={styles.hint}>{resendMessage}</Text>
              ) : (
                <Text style={styles.hint}>
                  Waiting for you to tap the link. Keep Godwit installed on this phone.
                </Text>
              )}

              {__DEV__ ? (
                <>
                  <Text style={[styles.label, styles.fieldSpacing]}>Magic link (Dev)</Text>
                  <TextInput
                    style={[styles.input, styles.linkInput, linkFocused && styles.inputFocused]}
                    autoCapitalize="none"
                    autoCorrect={false}
                    multiline
                    value={link}
                    onChangeText={setLink}
                    onFocus={() => setLinkFocused(true)}
                    onBlur={() => setLinkFocused(false)}
                    editable={!submitting}
                    placeholder="Paste the full Firebase link"
                    placeholderTextColor={colors.muted}
                    accessibilityLabel="Magic link"
                  />
                  <Pressable
                    style={[styles.button, (submitting || !link.trim()) && styles.buttonDisabled]}
                    onPress={() => void onPasteVerify()}
                    disabled={submitting || !link.trim()}
                    accessibilityRole="button"
                    accessibilityLabel="Verify and Continue"
                  >
                    {submitting ? (
                      <ActivityIndicator color={colors.primaryForeground} />
                    ) : (
                      <Text style={styles.buttonLabel}>Verify and Continue</Text>
                    )}
                  </Pressable>
                </>
              ) : Platform.OS === 'ios' ? (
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
                  (resending || cooldownSeconds > 0) && styles.buttonDisabled,
                ]}
                onPress={() => void onResendLink()}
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
                style={styles.secondary}
                onPress={() => void onDifferentEmail()}
                disabled={submitting || resending}
                accessibilityRole="button"
                accessibilityLabel="Use a Different Email"
              >
                <Text style={styles.secondaryLabel}>Use a Different Email</Text>
              </Pressable>
            </View>
          ) : !isDetailsStep ? (
            <View style={styles.card}>
              <Text style={styles.label}>Email</Text>
              <TextInput
                style={[styles.input, emailFocused && styles.inputFocused]}
                autoCapitalize="none"
                autoComplete="email"
                autoCorrect={false}
                keyboardType="email-address"
                textContentType="emailAddress"
                value={email}
                onChangeText={(text) => {
                  setEmail(text);
                  if (alreadyExistsEmail) setAlreadyExistsEmail(null);
                  if (localError) setLocalError(null);
                }}
                onFocus={() => setEmailFocused(true)}
                onBlur={() => setEmailFocused(false)}
                editable={!submitting}
                placeholder="you@example.com"
                placeholderTextColor={colors.muted}
                accessibilityLabel="Email address"
                onSubmitEditing={() => void onCheckEmailAndSendLink()}
                returnKeyType="go"
              />

              {errorText ? (
                <Text style={styles.error} accessibilityRole="alert">
                  {errorText}
                </Text>
              ) : (
                <Text style={styles.hint}>
                  Use the email you want Godwit to write to. We’ll check it, then send a link.
                </Text>
              )}

              {alreadyExistsEmail ? (
                <Pressable
                  style={styles.inlineSwitchButton}
                  onPress={() => onSwitchToSignIn(alreadyExistsEmail)}
                  accessibilityRole="button"
                  accessibilityLabel="Sign In With This Email"
                >
                  <Text style={styles.inlineSwitchText}>Sign In With {alreadyExistsEmail} →</Text>
                </Pressable>
              ) : null}

              <Pressable
                style={[styles.button, submitting && styles.buttonDisabled]}
                onPress={() => void onCheckEmailAndSendLink()}
                disabled={submitting}
                accessibilityRole="button"
                accessibilityLabel="Verify email"
              >
                {submitting ? (
                  <ActivityIndicator color={colors.primaryForeground} />
                ) : (
                  <Text style={styles.buttonLabel}>Email Me a Link</Text>
                )}
              </Pressable>

              <View style={styles.switchRow}>
                <Text style={styles.switchPrompt}>Already have an account? </Text>
                <Pressable
                  onPress={() => onSwitchToSignIn()}
                  disabled={submitting}
                  accessibilityRole="button"
                  accessibilityLabel="Sign In"
                >
                  <Text style={styles.switchLink}>Sign In</Text>
                </Pressable>
              </View>
            </View>
          ) : (
            <View style={styles.card}>
              <View style={styles.verifiedPill}>
                <Ionicons name="checkmark-circle" size={18} color={colors.forest} />
                <Text style={styles.verifiedEmail} numberOfLines={1}>
                  {pendingSignupUser?.email || 'Email verified'}
                </Text>
              </View>

              <Text style={styles.label}>Full name</Text>
              <TextInput
                style={[styles.input, focusedField === 'name' && styles.inputFocused]}
                autoCapitalize="words"
                autoComplete="name"
                textContentType="name"
                value={name}
                onChangeText={(text) => {
                  setName(text);
                  if (localError) setLocalError(null);
                }}
                onFocus={() => setFocusedField('name')}
                onBlur={() => setFocusedField(null)}
                editable={!submitting}
                placeholder="John Doe"
                placeholderTextColor={colors.muted}
                accessibilityLabel="Full name"
                returnKeyType="next"
              />

              <Text style={[styles.label, styles.fieldSpacing]}>Phone number</Text>
              <View style={styles.phoneRow}>
                <TextInput
                  style={[
                    styles.input,
                    styles.countryCodeInput,
                    focusedField === 'code' && styles.inputFocused,
                  ]}
                  keyboardType="phone-pad"
                  value={countryCode}
                  onChangeText={(text) => {
                    setCountryCode(normalizeCountryCode(text));
                    if (localError) setLocalError(null);
                  }}
                  onFocus={() => setFocusedField('code')}
                  onBlur={() => setFocusedField(null)}
                  editable={!submitting}
                  placeholder="+91"
                  placeholderTextColor={colors.muted}
                  accessibilityLabel="Country code"
                  maxLength={5}
                />
                <TextInput
                  style={[
                    styles.input,
                    styles.phoneInput,
                    focusedField === 'phone' && styles.inputFocused,
                  ]}
                  keyboardType="phone-pad"
                  autoComplete="tel"
                  textContentType="telephoneNumber"
                  value={phone}
                  onChangeText={(text) => {
                    setPhone(normalizePhoneDigits(text));
                    if (localError) setLocalError(null);
                  }}
                  onFocus={() => setFocusedField('phone')}
                  onBlur={() => setFocusedField(null)}
                  editable={!submitting}
                  placeholder="9876543210"
                  placeholderTextColor={colors.muted}
                  accessibilityLabel="Phone number"
                  returnKeyType="done"
                />
              </View>

              <View style={styles.termsRow}>
                <Pressable
                  style={[styles.checkbox, termsAccepted && styles.checkboxChecked]}
                  onPress={() => {
                    setTermsAccepted((prev) => !prev);
                    if (localError) setLocalError(null);
                  }}
                  disabled={submitting}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: termsAccepted }}
                  accessibilityLabel="Accept Terms and Conditions"
                >
                  {termsAccepted ? (
                    <Ionicons name="checkmark" size={14} color={colors.sand} />
                  ) : null}
                </Pressable>
                <Text style={styles.termsText}>
                  I agree to the{' '}
                  <Text
                    style={styles.termsLink}
                    onPress={() => setTermsModalOpen(true)}
                    accessibilityRole="link"
                  >
                    Terms & Conditions
                  </Text>{' '}
                  (v1).
                </Text>
              </View>

              {errorText ? (
                <Text style={styles.error} accessibilityRole="alert">
                  {errorText}
                </Text>
              ) : null}

              <Pressable
                style={[styles.button, !canSubmitDetails && styles.buttonDisabled]}
                onPress={() => void onSubmitRegistration()}
                disabled={!canSubmitDetails}
                accessibilityRole="button"
                accessibilityLabel="Create Account"
              >
                {submitting ? (
                  <ActivityIndicator color={colors.primaryForeground} />
                ) : (
                  <Text style={styles.buttonLabel}>Create Account</Text>
                )}
              </Pressable>

              <Pressable
                style={styles.secondary}
                onPress={() => void onCancelDetailsStep()}
                disabled={submitting}
                accessibilityRole="button"
                accessibilityLabel="Use a Different Email"
              >
                <Text style={styles.secondaryLabel}>Use a Different Email</Text>
              </Pressable>
            </View>
          )}

          <Text style={styles.footer}>Private travel concierge by Godwit.</Text>
        </ScrollView>
      </KeyboardAvoidingView>

      <Modal
        visible={termsModalOpen}
        animationType="slide"
        transparent
        onRequestClose={() => setTermsModalOpen(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalSheet, { paddingBottom: Math.max(insets.bottom, 20) + 8 }]}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Terms & Conditions (v1)</Text>
              <Pressable
                onPress={() => setTermsModalOpen(false)}
                accessibilityRole="button"
                accessibilityLabel="Close terms"
                hitSlop={10}
              >
                <Ionicons name="close" size={22} color={colors.forest} />
              </Pressable>
            </View>
            <ScrollView style={styles.modalBody} showsVerticalScrollIndicator={false}>
              <Text style={styles.modalCopy}>
                By creating a Godwit client account, you confirm that the contact details you
                provide are accurate and belong to you. Godwit uses your name, verified email
                address, and phone number to coordinate travel bookings, vouchers, invoices, and
                concierge requests.
              </Text>
              <Text style={[styles.modalCopy, styles.modalParagraph]}>
                All bookings, cancellations, and supplier confirmations remain subject to the
                applicable airline, hotel, charter, and partner terms communicated at the time of
                reservation.
              </Text>
            </ScrollView>
            <Pressable
              style={styles.button}
              onPress={() => {
                setTermsAccepted(true);
                setTermsModalOpen(false);
              }}
              accessibilityRole="button"
              accessibilityLabel="Accept and close terms"
            >
              <Text style={styles.buttonLabel}>Accept & Continue</Text>
            </Pressable>
          </View>
        </View>
      </Modal>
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
    paddingTop: 32,
  },
  hero: {
    marginBottom: 24,
  },
  brand: {
    fontFamily: fontFamily.cormorant.medium,
    fontSize: 32,
    lineHeight: 38,
    letterSpacing: 5,
    color: colors.forest,
    marginBottom: 18,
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
  verifiedPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#F3EFE6',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginBottom: 18,
  },
  verifiedEmail: {
    flex: 1,
    fontFamily: fontFamily.manrope.medium,
    fontSize: 14,
    color: colors.forest,
  },
  label: {
    marginBottom: 8,
    fontFamily: fontFamily.manrope.medium,
    fontSize: 13,
    color: colors.accent,
  },
  fieldSpacing: {
    marginTop: 16,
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
  inputFocused: {
    borderColor: colors.accent,
  },
  linkInput: {
    minHeight: 96,
    textAlignVertical: 'top',
    fontSize: 13,
  },
  phoneRow: {
    flexDirection: 'row',
    gap: 10,
  },
  countryCodeInput: {
    width: 84,
    textAlign: 'center',
    paddingHorizontal: 10,
  },
  phoneInput: {
    flex: 1,
  },
  termsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginTop: 18,
  },
  checkbox: {
    width: 22,
    height: 22,
    borderRadius: 6,
    borderWidth: 1.5,
    borderColor: colors.accent,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkboxChecked: {
    backgroundColor: colors.forest,
    borderColor: colors.forest,
  },
  termsText: {
    flex: 1,
    fontFamily: fontFamily.manrope.regular,
    fontSize: 13,
    lineHeight: 19,
    color: colors.muted,
  },
  termsLink: {
    fontFamily: fontFamily.manrope.semibold,
    color: colors.forest,
    textDecorationLine: 'underline',
  },
  hint: {
    marginTop: 12,
    fontFamily: fontFamily.manrope.regular,
    fontSize: 13,
    lineHeight: 18,
    color: colors.muted,
  },
  verifyingRow: {
    marginTop: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  verifyingHint: {
    fontFamily: fontFamily.manrope.regular,
    fontSize: 13,
    lineHeight: 18,
    color: colors.muted,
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
  inlineSwitchButton: {
    marginTop: 10,
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: 12,
    backgroundColor: '#F3EFE6',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  inlineSwitchText: {
    fontFamily: fontFamily.manrope.semibold,
    fontSize: 14,
    color: colors.forest,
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
    opacity: 0.5,
  },
  buttonLabel: {
    fontFamily: fontFamily.manrope.semibold,
    fontSize: 16,
    color: colors.sand,
  },
  switchRow: {
    marginTop: 18,
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
  },
  switchPrompt: {
    fontFamily: fontFamily.manrope.regular,
    fontSize: 14,
    color: colors.muted,
  },
  switchLink: {
    fontFamily: fontFamily.manrope.semibold,
    fontSize: 14,
    color: colors.forest,
  },
  secondary: {
    marginTop: 14,
    alignItems: 'center',
    paddingVertical: 8,
  },
  secondaryLabel: {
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
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 29, 25, 0.45)',
    justifyContent: 'flex-end',
  },
  modalSheet: {
    backgroundColor: colors.card,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: 24,
    paddingTop: 20,
    maxHeight: '75%',
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 14,
  },
  modalTitle: {
    fontFamily: fontFamily.cormorant.medium,
    fontSize: 24,
    color: colors.forest,
  },
  modalBody: {
    maxHeight: 260,
  },
  modalCopy: {
    fontFamily: fontFamily.manrope.regular,
    fontSize: 14,
    lineHeight: 21,
    color: colors.forest,
  },
  modalParagraph: {
    marginTop: 12,
    color: colors.muted,
  },
});
