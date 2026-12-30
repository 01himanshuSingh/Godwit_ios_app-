import {
  clearPendingAuth,
  savePendingAuth,
  setResendCooldown,
} from '@/auth/services/pendingAuthStorage';
import { checkClientSignupEmail } from '@/auth/services/signup/clientSignupApi';
import { assertRegisteredClientEmail } from '@/lib/firebase/appUsers';
import { sendFirebaseSignInLinkToEmail } from '@/lib/firebase/firebaseAuth';

import { getMagicLinkActionCodeSettings } from './actionCodeSettings';

export type SendMagicLinkInput = {
  email: string;
};

export type SendMagicLinkResult = {
  ok: true;
  email: string;
};

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function normalizeEmailOrThrow(email: string): string {
  const normalized = email.trim().toLowerCase();
  if (!EMAIL_PATTERN.test(normalized)) {
    throw new Error('Enter a valid email address.');
  }
  return normalized;
}

/**
 * Request Firebase passwordless email link for an existing client, then persist pending email.
 * Never send a magic link or store `pending_auth_email` for non-client emails.
 */
export async function sendMagicLink({ email }: SendMagicLinkInput): Promise<SendMagicLinkResult> {
  const normalized = normalizeEmailOrThrow(email);
  const actionCodeSettings = getMagicLinkActionCodeSettings('signin');

  try {
    await assertRegisteredClientEmail(email, normalized);
    await sendFirebaseSignInLinkToEmail(normalized, actionCodeSettings);
    await savePendingAuth(normalized, 'signin');
    await setResendCooldown();
    return { ok: true, email: normalized };
  } catch (error) {
    await clearPendingAuth();
    console.warn('[sendMagicLink] failed:', error);
    throw error;
  }
}

/**
 * Sign-up Step 1 + Step 2 trigger:
 * Verify email availability via `checkClientSignupEmail`, then send Firebase passwordless link
 * and persist `pendingAuth` with `mode: 'signup'`.
 */
export async function sendSignupMagicLink({
  email,
}: SendMagicLinkInput): Promise<SendMagicLinkResult> {
  const normalized = normalizeEmailOrThrow(email);
  const actionCodeSettings = getMagicLinkActionCodeSettings('signup');

  try {
    await checkClientSignupEmail(normalized);
    await sendFirebaseSignInLinkToEmail(normalized, actionCodeSettings);
    await savePendingAuth(normalized, 'signup');
    await setResendCooldown();
    return { ok: true, email: normalized };
  } catch (error) {
    await clearPendingAuth();
    console.warn('[sendSignupMagicLink] failed:', error);
    throw error;
  }
}
