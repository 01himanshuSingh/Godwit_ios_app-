import NetInfo from '@react-native-community/netinfo';
import type { ReactNode } from 'react';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { AppState } from 'react-native';

import { useMagicLinkHandler } from '@/auth/hooks/useMagicLinkHandler';
import {
  completeMagicLink,
  establishClientSessionFromUser,
  isAlreadyUsedMagicLinkError,
  verifyMagicLinkForSignup,
  type VerifySignupMagicLinkResult,
} from '@/auth/services/magicLink/completeMagicLink';
import { sendMagicLink, sendSignupMagicLink } from '@/auth/services/magicLink/sendMagicLink';
import {
  clearPendingAuth,
  getPendingAuth,
  isPendingAuthFresh,
  isPendingSignupVerified,
  markPendingSignupVerified,
  type PendingAuth,
} from '@/auth/services/pendingAuthStorage';
import {
  getMyRegistrationStatus,
  registerClientAccount,
} from '@/auth/services/signup/clientSignupApi';
import { isSignInNoClientMessage, SIGNUP_ACCOUNT_SETUP_MESSAGE } from '@/lib/firebase/appUsers';
import { signInWithClientEmail } from '@/auth/services/testing/signInWithClientEmail';
import { prepareChatSignOut } from '@/features/messages/chatLifecycle';
import {
  getFirebaseAuth,
  signOutFirebaseUser,
  subscribeFirebaseAuthState,
  type User,
} from '@/lib/firebase/firebaseAuth';
import { isFirebaseNetworkError } from '@/lib/firebase/networkError';
import {
  clearActiveClientProfile,
  getActiveClientProfileSync,
  hydrateActiveClientProfile,
  setActiveClientProfile,
} from '@/lib/session/activeClientProfile';
import { clearStoredSession, getStoredSession, type AuthSession } from '@/lib/session/bffSession';

export type PendingSignupUser = {
  uid: string;
  email: string;
};

export type CompleteClientRegistrationInput = {
  name: string;
  contactPhone: string;
  contactPhoneCountryCode: string;
  termsAccepted: true;
  termsVersion: 'v1';
};

export type CompleteMagicLinkOutcome = {
  nextStep: 'home' | 'signup-details';
};

type AuthContextValue = {
  session: AuthSession | null;
  isLoading: boolean;
  /** Fresh pending magic-link wait state (survives Expo Go reload). */
  pendingAuth: PendingAuth | null;
  pendingMagicLinkEmail: string | null;
  /** Verified Firebase user awaiting Step 3 (`registerClientAccount`) in signup flow. */
  pendingSignupUser: PendingSignupUser | null;
  setPendingMagicLinkEmail: (email: string | null) => void;
  sendMagicLinkEmail: (email: string) => Promise<void>;
  startSignupMagicLink: (email: string) => Promise<void>;
  resendMagicLinkEmail: () => Promise<void>;
  completeMagicLinkSignIn: (linkUrl: string) => Promise<CompleteMagicLinkOutcome>;
  completeClientRegistration: (input: CompleteClientRegistrationInput) => Promise<void>;
  clearPendingMagicLink: () => Promise<void>;
  cancelPendingSignup: () => Promise<void>;
  /** Legacy testing path — CRM email lookup without Firebase Auth. */
  signInWithTestingEmail: (email: string) => Promise<void>;
  signOut: () => Promise<void>;
  magicLinkError: string | null;
  magicLinkVerifying: boolean;
  clearMagicLinkError: () => void;
};

const AuthContext = createContext<AuthContextValue | null>(null);

type AuthProviderProps = {
  children: ReactNode;
};

const REVALIDATE_RETRY_MS = 15_000;
const SIGNUP_PROVISION_ATTEMPTS = 12;
const SIGNUP_PROVISION_DELAY_MS = 500;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Wait for onClientCreated → app_users before opening a signup session. */
function isRetryableSignupSetupError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error ?? '');
  return message === SIGNUP_ACCOUNT_SETUP_MESSAGE || isSignInNoClientMessage(message);
}

async function waitForSignupClientSession(user: User) {
  let lastError: unknown;
  for (let attempt = 0; attempt < SIGNUP_PROVISION_ATTEMPTS; attempt += 1) {
    try {
      return await establishClientSessionFromUser(user, { intent: 'signup' });
    } catch (error) {
      lastError = error;
      if (!isRetryableSignupSetupError(error) || attempt === SIGNUP_PROVISION_ATTEMPTS - 1) {
        break;
      }
      await sleep(SIGNUP_PROVISION_DELAY_MS);
    }
  }
  throw lastError instanceof Error ? lastError : new Error(SIGNUP_ACCOUNT_SETUP_MESSAGE);
}

function isSignupProvisioned(status: {
  provisioned?: boolean;
  clientId?: string;
  adminId?: string;
  appUserStatus?: string | null;
}): boolean {
  return Boolean(
    status.provisioned &&
    status.clientId &&
    status.adminId &&
    (status.appUserStatus == null || status.appUserStatus === 'active'),
  );
}

/** The session saved by an earlier successful check for this same Firebase user. */
async function getRestorableSession(uid: string): Promise<AuthSession | null> {
  try {
    const stored = await getStoredSession();
    const profile = getActiveClientProfileSync();
    if (
      stored &&
      profile &&
      stored.accessToken === `firebase-auth:${uid}` &&
      stored.clientId === profile.clientId &&
      getFirebaseAuth().currentUser?.uid === uid
    ) {
      return stored;
    }
  } catch {
    // Fall through to the normal signed-out path.
  }
  return null;
}

export function AuthProvider({ children }: AuthProviderProps) {
  const [session, setSession] = useState<AuthSession | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [pendingAuth, setPendingAuth] = useState<PendingAuth | null>(null);
  const [pendingMagicLinkEmail, setPendingMagicLinkEmail] = useState<string | null>(null);
  const [pendingSignupUser, setPendingSignupUser] = useState<PendingSignupUser | null>(null);
  const [magicLinkError, setMagicLinkError] = useState<string | null>(null);
  const [magicLinkVerifying, setMagicLinkVerifying] = useState(false);
  const pendingSignupUserRef = useRef<PendingSignupUser | null>(null);
  /** UID of a session restored offline that still needs an online access check. */
  const [unverifiedUid, setUnverifiedUid] = useState<string | null>(null);

  useEffect(() => {
    pendingSignupUserRef.current = pendingSignupUser;
  }, [pendingSignupUser]);

  useEffect(() => {
    let cancelled = false;

    const unsubscribe = subscribeFirebaseAuthState((user) => {
      setUnverifiedUid(null);
      void (async () => {
        try {
          await hydrateActiveClientProfile();
          const [freshPending, rawPending, signupVerified] = await Promise.all([
            isPendingAuthFresh(),
            getPendingAuth(),
            isPendingSignupVerified(),
          ]);

          if (!cancelled) {
            setPendingAuth(freshPending);
            setPendingMagicLinkEmail(freshPending?.email ?? null);
          }

          if (user) {
            const isSignupInProgress =
              signupVerified || freshPending?.mode === 'signup' || rawPending?.mode === 'signup';

            if (isSignupInProgress) {
              // Check if backend already registered this user; otherwise keep them on Step 3.
              let alreadyActive = false;
              try {
                const status = await getMyRegistrationStatus();
                // `registered` alone is not enough — client doc can exist before app_users.
                alreadyActive = isSignupProvisioned(status);
              } catch {
                alreadyActive = false;
              }

              if (!alreadyActive) {
                const verifiedEmail = (user.email || freshPending?.email || rawPending?.email || '')
                  .trim()
                  .toLowerCase();
                await markPendingSignupVerified(verifiedEmail);
                await clearStoredSession();
                await clearActiveClientProfile();
                if (!cancelled) {
                  setSession(null);
                  setPendingSignupUser({ uid: user.uid, email: verifiedEmail });
                  setMagicLinkError(null);
                  setMagicLinkVerifying(false);
                }
                return;
              }
            }

            try {
              const result = isSignupInProgress
                ? await waitForSignupClientSession(user)
                : await establishClientSessionFromUser(user, { intent: 'signin' });
              if (!cancelled) {
                setSession(result.session);
                setPendingSignupUser(null);
                setPendingAuth(null);
                setPendingMagicLinkEmail(null);
                setMagicLinkError(null);
              }
            } catch (error) {
              // Losing the network at startup must not sign the client out.
              const restored = isFirebaseNetworkError(error)
                ? await getRestorableSession(user.uid)
                : null;
              if (restored) {
                if (!cancelled) {
                  setSession(restored);
                  setUnverifiedUid(user.uid);
                  setPendingSignupUser(null);
                  setMagicLinkError(null);
                }
                return;
              }
              const message = error instanceof Error ? error.message : String(error);
              if (isSignupInProgress) {
                const verifiedEmail = (user.email || freshPending?.email || rawPending?.email || '')
                  .trim()
                  .toLowerCase();
                await markPendingSignupVerified(verifiedEmail);
                await clearStoredSession();
                await clearActiveClientProfile();
                if (!cancelled) {
                  setSession(null);
                  setPendingSignupUser({ uid: user.uid, email: verifiedEmail });
                  setMagicLinkError(isSignInNoClientMessage(message) ? null : message);
                }
                return;
              }
              await clearStoredSession();
              await clearActiveClientProfile();
              if (!cancelled) {
                setSession(null);
                setPendingSignupUser(null);
                setMagicLinkError(message);
              }
            }
            return;
          }

          // No Firebase user — do not restore stub SecureStore sessions as "signed in".
          await clearStoredSession();
          await clearActiveClientProfile();
          if (!cancelled) {
            setSession(null);
            setPendingSignupUser(null);
          }
        } finally {
          if (!cancelled) {
            setIsLoading(false);
          }
        }
      })();
    });

    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (!unverifiedUid) return;
    let cancelled = false;
    let checking = false;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const revalidate = async () => {
      if (cancelled || checking) return;
      const user = getFirebaseAuth().currentUser;
      if (!user || user.uid !== unverifiedUid) return;
      if (timer) clearTimeout(timer);
      timer = null;
      checking = true;
      const before = getActiveClientProfileSync();

      try {
        const result = await establishClientSessionFromUser(user);
        if (cancelled || getFirebaseAuth().currentUser?.uid !== unverifiedUid) return;
        const after = getActiveClientProfileSync();
        // Keep the name already shown while offline.
        if (
          before?.name &&
          after &&
          !after.name &&
          after.clientId === before.clientId &&
          after.adminId === before.adminId
        ) {
          await setActiveClientProfile({ ...after, name: before.name });
        }
        if (cancelled) return;
        setSession((prev) =>
          prev && prev.clientId === result.session.clientId ? prev : result.session,
        );
        setUnverifiedUid(null);
      } catch (error) {
        if (cancelled) return;
        if (isFirebaseNetworkError(error)) {
          timer = setTimeout(() => void revalidate(), REVALIDATE_RETRY_MS);
          return;
        }
        setUnverifiedUid(null);
        await clearStoredSession();
        await clearActiveClientProfile();
        setSession(null);
        setPendingSignupUser(null);
        setMagicLinkError(error instanceof Error ? error.message : String(error));
      } finally {
        checking = false;
      }
    };

    const unsubscribe = NetInfo.addEventListener((state) => {
      if (state.isConnected !== false && state.isInternetReachable !== false) void revalidate();
    });
    const appState = AppState.addEventListener('change', (state) => {
      if (state === 'active') void revalidate();
    });

    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
      unsubscribe();
      appState.remove();
    };
  }, [unverifiedUid]);

  const handleDeepLinkSuccess = useCallback(() => {
    setUnverifiedUid(null);
    void getStoredSession().then((next) => {
      setSession(next);
      setPendingSignupUser(null);
      setPendingMagicLinkEmail(null);
      setPendingAuth(null);
      setMagicLinkError(null);
    });
  }, []);

  const handleDeepLinkSignupVerified = useCallback((result: VerifySignupMagicLinkResult) => {
    setPendingSignupUser({ uid: result.uid, email: result.email });
    setMagicLinkError(null);
    setMagicLinkVerifying(false);
  }, []);

  const handleDeepLinkError = useCallback((error: Error) => {
    // A duplicate consume after a successful signup verify must not flash an error.
    if (pendingSignupUserRef.current && isAlreadyUsedMagicLinkError(error)) {
      return;
    }
    setMagicLinkError(error.message);
    setMagicLinkVerifying(false);
  }, []);

  const handleMagicLinkVerifyingChange = useCallback((verifying: boolean) => {
    setMagicLinkVerifying(verifying);
    if (verifying) {
      setMagicLinkError(null);
    }
  }, []);

  useMagicLinkHandler({
    email: pendingMagicLinkEmail,
    onSuccess: handleDeepLinkSuccess,
    onSignupVerified: handleDeepLinkSignupVerified,
    onError: handleDeepLinkError,
    onVerifyingChange: handleMagicLinkVerifyingChange,
  });

  const sendMagicLinkEmail = useCallback(async (email: string) => {
    const result = await sendMagicLink({ email });
    const pending = await getPendingAuth();
    setPendingAuth(pending);
    setPendingMagicLinkEmail(result.email);
    setPendingSignupUser(null);
    setMagicLinkError(null);
  }, []);

  const startSignupMagicLink = useCallback(async (email: string) => {
    const result = await sendSignupMagicLink({ email });
    const pending = await getPendingAuth();
    setPendingAuth(pending);
    setPendingMagicLinkEmail(result.email);
    setPendingSignupUser(null);
    setMagicLinkError(null);
  }, []);

  const resendMagicLinkEmail = useCallback(async () => {
    const pending = (await isPendingAuthFresh()) ?? (await getPendingAuth());
    const email = pending?.email ?? pendingMagicLinkEmail;
    if (!email) {
      throw new Error('Please enter your email again.');
    }
    if (pending?.mode === 'signup') {
      await startSignupMagicLink(email);
    } else {
      await sendMagicLinkEmail(email);
    }
  }, [pendingMagicLinkEmail, sendMagicLinkEmail, startSignupMagicLink]);

  const completeMagicLinkSignIn = useCallback(
    async (linkUrl: string): Promise<CompleteMagicLinkOutcome> => {
      const pending = (await isPendingAuthFresh()) ?? (await getPendingAuth());
      const email = pending?.email ?? pendingMagicLinkEmail;
      if (!email) {
        throw new Error('Please enter your email again.');
      }

      try {
        if (pending?.mode === 'signup') {
          const verified = await verifyMagicLinkForSignup({ email, linkUrl });
          setPendingSignupUser({ uid: verified.uid, email: verified.email });
          setMagicLinkError(null);
          return { nextStep: 'signup-details' };
        }

        const result = await completeMagicLink({ email, linkUrl });
        setSession(result.session);
        setPendingSignupUser(null);
        setPendingAuth(null);
        setPendingMagicLinkEmail(null);
        setMagicLinkError(null);
        return { nextStep: 'home' };
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        const signupAlreadyVerified =
          pending?.mode === 'signup' &&
          ((await isPendingSignupVerified()) || Boolean(getFirebaseAuth().currentUser));
        if (/expired|already used|Request a new link/i.test(message) && !signupAlreadyVerified) {
          await clearPendingAuth();
          setPendingAuth(null);
          setPendingMagicLinkEmail(null);
        }
        setMagicLinkError(message);
        throw error instanceof Error ? error : new Error(message);
      }
    },
    [pendingMagicLinkEmail],
  );

  const completeClientRegistration = useCallback(async (input: CompleteClientRegistrationInput) => {
    const currentUser = getFirebaseAuth().currentUser;
    if (!currentUser) {
      throw new Error('Your verification session expired. Please verify your email again.');
    }

    await registerClientAccount({
      name: input.name.trim(),
      contactPhone: input.contactPhone.trim(),
      contactPhoneCountryCode: input.contactPhoneCountryCode.trim(),
      termsAccepted: true,
      termsVersion: input.termsVersion,
      registrationChannel: 'mobile_app',
    });

    // Force token refresh so custom claims provisioned by `registerClientAccount` are active.
    await currentUser.getIdTokenResult(true);
    // `registerClientAccount` writes the CRM client first; app_users arrives from onClientCreated.
    const result = await waitForSignupClientSession(currentUser);

    setSession(result.session);
    setPendingSignupUser(null);
    setPendingAuth(null);
    setPendingMagicLinkEmail(null);
    setMagicLinkError(null);
  }, []);

  const clearPendingMagicLink = useCallback(async () => {
    await clearPendingAuth();
    setPendingAuth(null);
    setPendingMagicLinkEmail(null);
    setMagicLinkError(null);
  }, []);

  const cancelPendingSignup = useCallback(async () => {
    try {
      await signOutFirebaseUser();
    } catch {
      // ignore — still clear local state
    }
    await Promise.all([clearStoredSession(), clearActiveClientProfile(), clearPendingAuth()]);
    setSession(null);
    setPendingSignupUser(null);
    setPendingAuth(null);
    setPendingMagicLinkEmail(null);
    setMagicLinkError(null);
  }, []);

  const signInWithTestingEmail = useCallback(async (email: string) => {
    // Dev-only CRM stub login — never available in staging/production APKs.
    if (!__DEV__) {
      throw new Error('Use the email sign-in link to access Godwit.');
    }
    const result = await signInWithClientEmail(email);
    setSession(result.session);
    setPendingSignupUser(null);
    setMagicLinkError(null);
    setPendingMagicLinkEmail(null);
    setPendingAuth(null);
    await clearPendingAuth();
  }, []);

  const signOut = useCallback(async () => {
    const proceed = await prepareChatSignOut();
    if (!proceed) return;
    setUnverifiedUid(null);
    try {
      await signOutFirebaseUser();
    } catch {
      // ignore — still clear local state
    }
    await Promise.all([clearStoredSession(), clearActiveClientProfile(), clearPendingAuth()]);
    setSession(null);
    setPendingSignupUser(null);
    setPendingAuth(null);
    setPendingMagicLinkEmail(null);
    setMagicLinkError(null);
  }, []);

  const clearMagicLinkError = useCallback(() => {
    setMagicLinkError(null);
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      session,
      isLoading,
      pendingAuth,
      pendingMagicLinkEmail,
      pendingSignupUser,
      setPendingMagicLinkEmail,
      sendMagicLinkEmail,
      startSignupMagicLink,
      resendMagicLinkEmail,
      completeMagicLinkSignIn,
      completeClientRegistration,
      clearPendingMagicLink,
      cancelPendingSignup,
      signInWithTestingEmail,
      signOut,
      magicLinkError,
      magicLinkVerifying,
      clearMagicLinkError,
    }),
    [
      session,
      isLoading,
      pendingAuth,
      pendingMagicLinkEmail,
      pendingSignupUser,
      sendMagicLinkEmail,
      startSignupMagicLink,
      resendMagicLinkEmail,
      completeMagicLinkSignIn,
      completeClientRegistration,
      clearPendingMagicLink,
      cancelPendingSignup,
      signInWithTestingEmail,
      signOut,
      magicLinkError,
      magicLinkVerifying,
      clearMagicLinkError,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used within AuthProvider');
  }
  return ctx;
}
