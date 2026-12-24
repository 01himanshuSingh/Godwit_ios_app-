import * as Linking from 'expo-linking';
import { useEffect, useRef } from 'react';

import {
  completeMagicLink,
  isFirebaseMagicLink,
  verifyMagicLinkForSignup,
  type VerifySignupMagicLinkResult,
} from '@/auth/services/magicLink/completeMagicLink';
import {
  getPendingAuth,
  isPendingAuthFresh,
  type PendingAuth,
} from '@/auth/services/pendingAuthStorage';

/**
 * When the user taps the Firebase sign-in/verification link in email, Android/iOS opens the app
 * with that URL. Complete Firebase Auth (+ client entitlement for sign-in, or Step 3 handoff for sign-up).
 */
function isMagicLinkUrl(url: string): boolean {
  if (isFirebaseMagicLink(url)) {
    return true;
  }
  const parsed = Linking.parse(url);
  const path = parsed.path ?? '';
  return (
    path.includes('auth/magic-link') ||
    path.includes('finishSignIn') ||
    path.includes('__/auth') ||
    url.includes('oobCode') ||
    url.includes('mode=signIn')
  );
}

type UseMagicLinkHandlerOptions = {
  email: string | null;
  onSuccess?: () => void;
  onSignupVerified?: (result: VerifySignupMagicLinkResult) => void;
  onError?: (error: Error) => void;
};

export function useMagicLinkHandler({
  email,
  onSuccess,
  onSignupVerified,
  onError,
}: UseMagicLinkHandlerOptions): void {
  const emailRef = useRef(email);
  const handlingUrlRef = useRef<string | null>(null);

  useEffect(() => {
    emailRef.current = email;
  }, [email]);

  useEffect(() => {
    async function resolvePending(): Promise<{ email: string | null; mode: PendingAuth['mode'] }> {
      const fresh = await isPendingAuthFresh();
      if (fresh?.email) {
        return { email: fresh.email, mode: fresh.mode };
      }
      const pending = await getPendingAuth();
      if (pending?.email) {
        return { email: pending.email, mode: pending.mode };
      }
      return { email: emailRef.current, mode: 'signin' };
    }

    async function handleUrl(url: string) {
      if (!url || !isMagicLinkUrl(url)) {
        return;
      }
      if (handlingUrlRef.current === url) {
        return;
      }
      handlingUrlRef.current = url;

      try {
        const { email: resolvedEmail, mode } = await resolvePending();
        if (!resolvedEmail) {
          onError?.(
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
          onSignupVerified?.(verified);
        } else {
          await completeMagicLink({ email: resolvedEmail, linkUrl: url });
          onSuccess?.();
        }
      } catch (err) {
        onError?.(err instanceof Error ? err : new Error(String(err)));
      } finally {
        handlingUrlRef.current = null;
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
  }, [onError, onSignupVerified, onSuccess]);
}
