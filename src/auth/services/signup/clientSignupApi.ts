import { callFn } from '@/lib/firebase/functions';

export type CheckClientSignupEmailInput = {
  email: string;
};

export type CheckClientSignupEmailResponse = {
  ok?: boolean;
  available?: boolean;
  reason?: string;
  message?: string;
};

export type RegisterClientAccountInput = {
  name: string;
  contactPhone: string;
  contactPhoneCountryCode: string;
  termsAccepted: true;
  termsVersion: 'v1';
  registrationChannel: 'mobile_app';
};

export type RegisterClientAccountResponse = {
  ok: boolean;
  alreadyRegistered?: boolean;
  adminId: string;
  clientId: string;
  registrationStatus: string;
  registrationChannel: string;
};

export type MyRegistrationStatusResponse = {
  ok?: boolean;
  registered?: boolean;
  provisioned?: boolean;
  registrationStatus?: string;
  appUserStatus?: string | null;
  adminId?: string;
  clientId?: string;
  email?: string;
};

export class SignupEmailUnavailableError extends Error {
  readonly code = 'functions/already-exists';

  constructor(message = 'An account with this email already exists.') {
    super(message);
    this.name = 'SignupEmailUnavailableError';
  }
}

export function extractCallableErrorCode(error: unknown): string {
  if (typeof error === 'object' && error && 'code' in error) {
    return String((error as { code?: unknown }).code ?? '').toLowerCase();
  }
  return '';
}

export function isAlreadyExistsError(error: unknown): boolean {
  if (error instanceof SignupEmailUnavailableError) {
    return true;
  }
  const code = extractCallableErrorCode(error);
  return code === 'functions/already-exists' || code === 'already-exists';
}

export function mapSignupCallableError(error: unknown, fallback: string): string {
  if (error instanceof SignupEmailUnavailableError) {
    return error.message;
  }

  const code = extractCallableErrorCode(error);
  const rawMessage = error instanceof Error ? error.message.trim() : '';
  // Firebase callable errors sometimes prefix with "FirebaseError: "
  const cleanMessage = rawMessage.replace(/^FirebaseError:\s*/i, '').trim();

  if (code === 'functions/already-exists' || code === 'already-exists') {
    return cleanMessage || 'An account with this email already exists.';
  }
  if (code === 'functions/invalid-argument' || code === 'invalid-argument') {
    return cleanMessage || 'Please check the details you entered and try again.';
  }
  if (code === 'functions/unauthenticated' || code === 'unauthenticated') {
    return cleanMessage || 'Your verification session expired. Please verify your email again.';
  }
  if (code === 'functions/failed-precondition' || code === 'failed-precondition') {
    return cleanMessage || 'Please verify your email link before completing registration.';
  }
  if (code === 'functions/internal' || code === 'internal') {
    return cleanMessage || 'Something went wrong on our end. Please try again shortly.';
  }

  const lower = `${code} ${cleanMessage}`.toLowerCase();
  if (
    lower.includes('unavailable') ||
    lower.includes('network') ||
    lower.includes('offline') ||
    lower.includes('deadline-exceeded') ||
    lower.includes('timed out')
  ) {
    return 'Connection issue right now. Check your internet and try again.';
  }

  if (/no godwit client/i.test(cleanMessage)) {
    return 'We are still setting up your account. Please try again in a moment.';
  }

  return cleanMessage || fallback;
}

const checkSignupEmailFn = callFn<CheckClientSignupEmailInput, CheckClientSignupEmailResponse>(
  'checkClientSignupEmail',
);

const registerClientAccountFn = callFn<RegisterClientAccountInput, RegisterClientAccountResponse>(
  'registerClientAccount',
);

const getMyRegistrationStatusFn = callFn<Record<string, never>, MyRegistrationStatusResponse>(
  'getMyRegistrationStatus',
);

export async function checkClientSignupEmail(
  email: string,
): Promise<CheckClientSignupEmailResponse> {
  const normalized = email.trim().toLowerCase();
  const { data } = await checkSignupEmailFn({ email: normalized });
  if (data && data.available === false) {
    throw new SignupEmailUnavailableError(
      data.message?.trim() || 'An account with this email already exists.',
    );
  }
  return data ?? { available: true };
}

export async function registerClientAccount(
  input: RegisterClientAccountInput,
): Promise<RegisterClientAccountResponse> {
  const { data } = await registerClientAccountFn(input);
  return data;
}

export async function getMyRegistrationStatus(): Promise<MyRegistrationStatusResponse> {
  const { data } = await getMyRegistrationStatusFn({});
  return data ?? {};
}
