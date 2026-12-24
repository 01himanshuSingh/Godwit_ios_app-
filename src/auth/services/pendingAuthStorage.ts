/**
 * Survives Expo Go reload / iOS kill while waiting for a magic-link paste or
 * completing Step 3 of client signup.
 * Cleared on successful sign-in/registration, logout, "different email", or expiry.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';

const EMAIL_KEY = 'pending_auth_email';
const SENT_AT_KEY = 'pending_auth_sent_at';
const MODE_KEY = 'pending_auth_mode';
const SIGNUP_VERIFIED_KEY = 'pending_signup_verified';
const RESEND_COOLDOWN_KEY = 'resend_cooldown_until';

/** Align with typical Firebase email-link lifetime (~1 hour). */
export const PENDING_AUTH_TTL_MS = 60 * 60 * 1000;
export const DEFAULT_RESEND_COOLDOWN_MS = 60 * 1000;

export type PendingAuthMode = 'signin' | 'signup';

export type PendingAuth = {
  email: string;
  sentAt: number;
  mode: PendingAuthMode;
};

function parseMode(raw: string | null | undefined): PendingAuthMode {
  return raw === 'signup' ? 'signup' : 'signin';
}

export async function savePendingAuth(
  email: string,
  mode: PendingAuthMode = 'signin',
): Promise<PendingAuth> {
  const normalized = email.trim().toLowerCase();
  const sentAt = Date.now();
  await AsyncStorage.multiSet([
    [EMAIL_KEY, normalized],
    [SENT_AT_KEY, String(sentAt)],
    [MODE_KEY, mode],
  ]);
  if (mode === 'signin') {
    await AsyncStorage.removeItem(SIGNUP_VERIFIED_KEY);
  }
  return { email: normalized, sentAt, mode };
}

export async function getPendingAuth(): Promise<PendingAuth | null> {
  const [[, email], [, sentAtRaw], [, modeRaw]] = await AsyncStorage.multiGet([
    EMAIL_KEY,
    SENT_AT_KEY,
    MODE_KEY,
  ]);
  if (!email?.trim()) {
    return null;
  }
  const sentAt = Number(sentAtRaw || 0);
  return {
    email: email.trim().toLowerCase(),
    sentAt: Number.isFinite(sentAt) ? sentAt : 0,
    mode: parseMode(modeRaw),
  };
}

export async function isPendingAuthFresh(now: number = Date.now()): Promise<PendingAuth | null> {
  const pending = await getPendingAuth();
  if (!pending) {
    return null;
  }
  if (!pending.sentAt || now - pending.sentAt >= PENDING_AUTH_TTL_MS) {
    // Keep signup-verified marker intact if user already verified email and is on Step 3.
    const verified = await isPendingSignupVerified();
    if (!verified) {
      await clearPendingAuth();
    }
    return null;
  }
  return pending;
}

export async function markPendingSignupVerified(email: string): Promise<void> {
  const normalized = email.trim().toLowerCase();
  await AsyncStorage.multiSet([
    [EMAIL_KEY, normalized],
    [MODE_KEY, 'signup'],
    [SIGNUP_VERIFIED_KEY, 'true'],
  ]);
}

export async function isPendingSignupVerified(): Promise<boolean> {
  const value = await AsyncStorage.getItem(SIGNUP_VERIFIED_KEY);
  return value === 'true';
}

export async function setResendCooldown(
  durationMs: number = DEFAULT_RESEND_COOLDOWN_MS,
): Promise<number> {
  const until = Date.now() + durationMs;
  await AsyncStorage.setItem(RESEND_COOLDOWN_KEY, String(until));
  return until;
}

export async function getResendCooldownUntil(): Promise<number> {
  const raw = await AsyncStorage.getItem(RESEND_COOLDOWN_KEY);
  const parsed = Number(raw || 0);
  return Number.isFinite(parsed) ? parsed : 0;
}

export async function clearPendingAuth(): Promise<void> {
  await AsyncStorage.multiRemove([
    EMAIL_KEY,
    SENT_AT_KEY,
    MODE_KEY,
    SIGNUP_VERIFIED_KEY,
    RESEND_COOLDOWN_KEY,
  ]);
}
