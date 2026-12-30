import * as Linking from 'expo-linking';
import { useEffect, useRef } from 'react';

import {
  completeMagicLink,
  isAlreadyUsedMagicLinkError,
  resumeSignupIfAlreadyVerified,
  verifyMagicLinkForSignup,
  type VerifySignupMagicLinkResult,
} from '@/auth/services/magicLink/completeMagicLink';
import {
  beginMagicLinkConsume,
  finishMagicLinkConsume,
} from '@/auth/services/magicLink/magicLinkConsume';
import {
  isConsumableEmailSignInLink,
  isSignupMagicLinkUrl,
} from '@/auth/services/magicLink/magicLinkUrl';
import {
  getPendingAuth,
  isPendingAuthFresh,
  isPendingSignupVerified,
  type PendingAuth,
} from '@/auth/services/pendingAuthStorage';

/**
 * When the user taps the Firebase sign-in/verification link in email, Android/iOS opens the app
 * with that URL. Complete Firebase Auth (+ client entitlement for sign-in, or Step 3 handoff for sign-up).
 */
type UseMagicLinkHandlerOptions = {
  email: string | null;
  onSuccess?: () => void;
  onSignupVerified?: (result: VerifySignupMagicLinkResult) => void;
  onError?: (error: Error) => void;
  onVerifyingChange?: (verifying: boolean) => void;
};

export function useMagicLinkHandler({
  email,
  onSuccess,
  onSignupVerified,
  onError,
  onVerifyingChange,
}: UseMagicLinkHandlerOptions): void {
  const emailRef = useRef(email);
  const onSuccessRef = useRef(onSuccess);
  const onSignupVerifiedRef = useRef(onSignupVerified);
  const onErrorRef = useRef(onError);
  const onVerifyingChangeRef = useRef(onVerifyingChange);

  useEffect(() => {
    emailRef.current = email;
  }, [email]);

  useEffect(() => {
    onSuccessRef.current = onSuccess;
    onSignupVerifiedRef.current = onSignupVerified;
    onErrorRef.current = onError;
    onVerifyingChangeRef.current = onVerifyingChange;
  }, [onError, onSignupVerified, onSuccess, onVerifyingChange]);

  useEffect(() => {
    async function resolvePending(
      url: string,
    ): Promise<{ email: string | null; mode: PendingAuth['mode'] }> {
      const fresh = await isPendingAuthFresh();
      if (fresh?.email) {
        return { email: fresh.email, mode: fresh.mode };
      }
      const pending = await getPendingAuth();
      if (pending?.email) {
        return { email: pending.email, mode: pending.mode };
      }
      if ((await isPendingSignupVerified()) || isSignupMagicLinkUrl(url)) {
        return { email: emailRef.current, mode: 'signup' };
      }
      return { email: emailRef.current, mode: 'signin' };
    }

    async function recoverSignupIfAlreadySignedIn(
      emailHint: string | null,
    ): Promise<VerifySignupMagicLinkResult | null> {
      if (!emailHint?.includes('@')) {
        return null;
      }
      return resumeSignupIfAlreadyVerified(emailHint);
    }

    async function handleUrl(url: string) {
      if (!url) {
        return;
      }

      // Continue URLs such as /finishSignIn?flow=signup only route the app.
      // They are not Firebase action links and must not be consumed.
      if (!isConsumableEmailSignInLink(url)) {
        return;
      }

      if (beginMagicLinkConsume(url) === 'duplicate') {
        const pending = await resolvePending(url);
        if (pending.mode === 'signup') {
          const recovered = await recoverSignupIfAlreadySignedIn(pending.email);
          if (recovered) {
            onSignupVerifiedRef.current?.(recovered);
          }
        }
        return;
      }

      onVerifyingChangeRef.current?.(true);
      let consumed = false;

      try {
        const { email: resolvedEmail, mode } = await resolvePending(url);
        if (!resolvedEmail) {
          onErrorRef.current?.(
            new Error(
              'Open Godwit, enter the same email, request a new link, then tap the email on this phone.',
            ),
          );
          return;
        }

        if (mode === 'signup') {
          const verified = await verifyMagicLinkForSignup({
            email: resolvedEmail,
            linkUrl: url,
          });
          consumed = true;
          onSignupVerifiedRef.current?.(verified);
        } else {
          await completeMagicLink({ email: resolvedEmail, linkUrl: url });
          consumed = true;
          onSuccessRef.current?.();
        }
      } catch (err) {
        const error = err instanceof Error ? err : new Error(String(err));
        if (isAlreadyUsedMagicLinkError(error)) {
          consumed = true;
          const pending = await resolvePending(url);
          if (pending.mode === 'signup') {
            const recovered = await recoverSignupIfAlreadySignedIn(pending.email);
            if (recovered) {
              onSignupVerifiedRef.current?.(recovered);
              return;
            }
          }
        }
        onErrorRef.current?.(error);
      } finally {
        finishMagicLinkConsume(url, consumed);
        onVerifyingChangeRef.current?.(false);
      }
    }

    void Linking.getInitialURL().then((initial) => {
      if (initial) {
        void handleUrl(initial);
      }
    });

    const subscription = Linking.addEventListener('url', ({ url }) => {
      void handleUrl(url);
    });

    return () => subscription.remove();
  }, []);
}
