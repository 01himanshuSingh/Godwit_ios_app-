import { isConsumableEmailSignInLink } from '@/auth/services/magicLink/magicLinkUrl';
import { clearPendingAuth, markPendingSignupVerified } from '@/auth/services/pendingAuthStorage';
import { validateClientAccess, type ClientAccessIntent } from '@/lib/firebase/appUsers';
import {
  checkIsFirebaseEmailSignInLink,
  getFirebaseAuth,
  signInWithFirebaseEmailLink,
  type User,
} from '@/lib/firebase/firebaseAuth';
import { setActiveClientProfile } from '@/lib/session/activeClientProfile';
import { storeSession, type AuthSession } from '@/lib/session/bffSession';

export type CompleteMagicLinkInput = {
  email: string;
  linkUrl: string;
};

export type CompleteMagicLinkResult = {
  session: AuthSession;
  uid: string;
  clientId: string;
  adminId: string;
  email: string;
  name: string;
};

export type VerifySignupMagicLinkResult = {
  user: User;
  uid: string;
  email: string;
};

/**
 * App-scoped session markers — Firebase Auth owns real ID/refresh tokens in its RN persistence.
 * Features still read `clientId` from SecureStore / active profile.
 */
function buildAppSession(clientId: string, uid: string): AuthSession {
  return {
    accessToken: `firebase-auth:${uid}`,
    refreshToken: `firebase-auth-refresh:${uid}`,
    clientId,
  };
}

function mapFirebaseAuthError(error: unknown): Error {
  const code =
    typeof error === 'object' && error && 'code' in error
      ? String((error as { code?: string }).code ?? '')
      : '';
  const message = error instanceof Error ? error.message : String(error ?? '');

  if (
    code === 'auth/invalid-action-code' ||
    code === 'auth/expired-action-code' ||
    /invalid-action-code|expired-action-code/i.test(message)
  ) {
    return new Error('This sign-in link has expired or was already used. Request a new link.');
  }
  if (code === 'auth/invalid-email' || /invalid-email/i.test(message)) {
    return new Error('Use the same email address the link was sent to.');
  }
  if (error instanceof Error) {
    return error;
  }
  return new Error(message || 'Sign-in failed.');
}

export function isAlreadyUsedMagicLinkError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error ?? '');
  return /expired|already used|Request a new link/i.test(message);
}

function currentUserMatchingEmail(email: string): User | null {
  const user = getFirebaseAuth().currentUser;
  const currentEmail = user?.email?.trim().toLowerCase() || '';
  if (!user || !currentEmail || currentEmail !== email) {
    return null;
  }
  return user;
}

export async function establishClientSessionFromUser(
  user: User,
  options?: { intent?: ClientAccessIntent },
): Promise<CompleteMagicLinkResult> {
  const profile = await validateClientAccess(user.uid, { intent: options?.intent ?? 'signin' });

  await setActiveClientProfile({
    clientId: profile.clientId,
    adminId: profile.adminId,
    name: profile.name,
    contactEmail: profile.email || user.email || '',
  });

  const session = buildAppSession(profile.clientId, user.uid);
  await storeSession(session);
  await clearPendingAuth();

  return {
    session,
    uid: user.uid,
    clientId: profile.clientId,
    adminId: profile.adminId,
    email: profile.email,
    name: profile.name,
  };
}

/**
 * Complete Firebase email-link sign-in for an existing client (paste in Expo Go, or deep link).
 */
export async function completeMagicLink({
  email,
  linkUrl,
}: CompleteMagicLinkInput): Promise<CompleteMagicLinkResult> {
  const normalizedEmail = email.trim().toLowerCase();
  const link = linkUrl.trim();

  if (!normalizedEmail.includes('@')) {
    throw new Error('Please enter your email again.');
  }
  if (!link) {
    throw new Error('Open the sign-in link from your email in this app.');
  }
  if (!isConsumableEmailSignInLink(link) && !checkIsFirebaseEmailSignInLink(link)) {
    throw new Error('Invalid Firebase sign-in link.');
  }

  const existing = currentUserMatchingEmail(normalizedEmail);
  if (existing) {
    return establishClientSessionFromUser(existing);
  }

  try {
    const credential = await signInWithFirebaseEmailLink(normalizedEmail, link);
    return await establishClientSessionFromUser(credential.user);
  } catch (error) {
    const mapped = mapFirebaseAuthError(error);
    const recovered = currentUserMatchingEmail(normalizedEmail);
    if (recovered && isAlreadyUsedMagicLinkError(mapped)) {
      return establishClientSessionFromUser(recovered);
    }
    throw mapped;
  }
}

/**
 * Complete Firebase email-link verification for Sign Up Step 2.
 * Leaves the verified Firebase Auth user signed in so Step 3 (`registerClientAccount`) can run.
 */
export async function verifyMagicLinkForSignup({
  email,
  linkUrl,
}: CompleteMagicLinkInput): Promise<VerifySignupMagicLinkResult> {
  const normalizedEmail = email.trim().toLowerCase();
  const link = linkUrl.trim();

  if (!normalizedEmail.includes('@')) {
    throw new Error('Please enter your email again.');
  }
  if (!link) {
    throw new Error('Open the verification link from your email in this app.');
  }
  if (!isConsumableEmailSignInLink(link) && !checkIsFirebaseEmailSignInLink(link)) {
    throw new Error('Invalid Firebase verification link.');
  }

  const existing = currentUserMatchingEmail(normalizedEmail);
  if (existing) {
    const verifiedEmail = existing.email?.trim().toLowerCase() || normalizedEmail;
    await markPendingSignupVerified(verifiedEmail);
    return {
      user: existing,
      uid: existing.uid,
      email: verifiedEmail,
    };
  }

  try {
    const credential = await signInWithFirebaseEmailLink(normalizedEmail, link);
    const verifiedEmail = credential.user.email?.trim().toLowerCase() || normalizedEmail;
    await markPendingSignupVerified(verifiedEmail);
    return {
      user: credential.user,
      uid: credential.user.uid,
      email: verifiedEmail,
    };
  } catch (error) {
    const mapped = mapFirebaseAuthError(error);
    const recovered = currentUserMatchingEmail(normalizedEmail);
    if (recovered && isAlreadyUsedMagicLinkError(mapped)) {
      const verifiedEmail = recovered.email?.trim().toLowerCase() || normalizedEmail;
      await markPendingSignupVerified(verifiedEmail);
      return {
        user: recovered,
        uid: recovered.uid,
        email: verifiedEmail,
      };
    }
    throw mapped;
  }
}

/** Resume signup Step 3 when Firebase already has the verified email session. */
export async function resumeSignupIfAlreadyVerified(
  email: string,
): Promise<VerifySignupMagicLinkResult | null> {
  const normalizedEmail = email.trim().toLowerCase();
  const user = currentUserMatchingEmail(normalizedEmail);
  if (!user) {
    return null;
  }
  await markPendingSignupVerified(normalizedEmail);
  return {
    user,
    uid: user.uid,
    email: user.email?.trim().toLowerCase() || normalizedEmail,
  };
}

export function isFirebaseMagicLink(linkUrl: string): boolean {
  return isConsumableEmailSignInLink(linkUrl) || checkIsFirebaseEmailSignInLink(linkUrl);
}
