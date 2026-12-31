/**
 * Signed-in client self-delete. Soft-closes app access only.
 * Body is empty — the function uses request.auth.uid and never reads ids from the app.
 */
import { callFn } from '@/lib/firebase/functions';

export type DeleteMyClientAccountResponse = {
  ok: boolean;
  alreadyDisabled?: boolean;
};

const deleteMyClientAccountFn = callFn<Record<string, never>, DeleteMyClientAccountResponse>(
  'deleteMyClientAccount',
);

export function extractDeleteAccountErrorCode(error: unknown): string {
  if (typeof error === 'object' && error && 'code' in error) {
    return String((error as { code?: unknown }).code ?? '').toLowerCase();
  }
  return '';
}

export function mapDeleteAccountError(error: unknown): string {
  const code = extractDeleteAccountErrorCode(error);
  if (code.includes('unauthenticated')) {
    return 'Please sign in again.';
  }
  if (code.includes('permission-denied')) {
    return 'This account cannot be closed from the app.';
  }
  return 'Couldn’t close this account. Please try again.';
}

export async function deleteMyClientAccount(): Promise<DeleteMyClientAccountResponse> {
  const { data } = await deleteMyClientAccountFn({});
  return data ?? { ok: false };
}
