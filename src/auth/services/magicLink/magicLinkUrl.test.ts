import { describe, expect, it } from '@jest/globals';

import {
  extractMagicLinkOobCode,
  isConsumableEmailSignInLink,
  isSignupMagicLinkUrl,
  magicLinkConsumeKey,
  unwrapFirebaseEmailLink,
} from '@/auth/services/magicLink/magicLinkUrl';
import {
  beginMagicLinkConsume,
  finishMagicLinkConsume,
  resetMagicLinkConsumeForTests,
} from '@/auth/services/magicLink/magicLinkConsume';

const ACTION_URL =
  'https://debug-godwit-3bd83.firebaseapp.com/__/auth/action?apiKey=key&mode=signIn&oobCode=ABC123&continueUrl=https%3A%2F%2Fdebug-godwit-3bd83.firebaseapp.com%2FfinishSignIn%3Fflow%3Dsignup&lang=en';

const WRAPPED_URL = `https://debug-godwit-3bd83.firebaseapp.com/__/auth/links?link=${encodeURIComponent(ACTION_URL)}`;

describe('magicLinkUrl', () => {
  it('unwraps the Android Firebase links wrapper', () => {
    const unwrapped = unwrapFirebaseEmailLink(WRAPPED_URL);
    expect(unwrapped).toContain('/__/auth/action');
    expect(unwrapped).toContain('oobCode=ABC123');
    expect(extractMagicLinkOobCode(WRAPPED_URL)).toBe('ABC123');
  });

  it('treats only oobCode action URLs as consumable', () => {
    expect(isConsumableEmailSignInLink(ACTION_URL)).toBe(true);
    expect(isConsumableEmailSignInLink(WRAPPED_URL)).toBe(true);
    expect(
      isConsumableEmailSignInLink(
        'https://debug-godwit-3bd83.firebaseapp.com/finishSignIn?flow=signup',
      ),
    ).toBe(false);
  });

  it('detects signup continue URLs, including encoded wrappers', () => {
    expect(isSignupMagicLinkUrl(ACTION_URL)).toBe(true);
    expect(isSignupMagicLinkUrl(WRAPPED_URL)).toBe(true);
    expect(
      isSignupMagicLinkUrl('https://debug-godwit-3bd83.firebaseapp.com/finishSignIn?flow=signin'),
    ).toBe(false);
  });

  it('uses the same consume key for wrapped and unwrapped copies of one link', () => {
    expect(magicLinkConsumeKey(WRAPPED_URL)).toBe(magicLinkConsumeKey(ACTION_URL));
  });
});

describe('magicLinkConsume', () => {
  it('allows one in-flight consume and ignores the duplicate afterwards', () => {
    resetMagicLinkConsumeForTests();
    expect(beginMagicLinkConsume(ACTION_URL)).toBe('start');
    expect(beginMagicLinkConsume(WRAPPED_URL)).toBe('duplicate');
    finishMagicLinkConsume(ACTION_URL, true);
    expect(beginMagicLinkConsume(WRAPPED_URL)).toBe('duplicate');
  });

  it('allows a retry when the first attempt did not consume the code', () => {
    resetMagicLinkConsumeForTests();
    expect(beginMagicLinkConsume(ACTION_URL)).toBe('start');
    finishMagicLinkConsume(ACTION_URL, false);
    expect(beginMagicLinkConsume(ACTION_URL)).toBe('start');
  });
});
