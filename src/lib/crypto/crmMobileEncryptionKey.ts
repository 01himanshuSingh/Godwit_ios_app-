/**
 * Same secret CRM uses for customer.mobile AES.
 *
 * Resolve order:
 *   1. EXPO_PUBLIC_CRM_MOBILE_ENCRYPTION_KEY (.env) — optional local override
 *   2. Callable Cloud Function `getEncryptionKey` — same as CRM CryptoService
 *
 * Cache in memory for the app session (never log the key).
 */
import { callFn } from '@/lib/firebase/functions';

type GetEncryptionKeyResponse = {
  key?: string;
};

let cachedKey: string | null = null;
let loadingPromise: Promise<string> | null = null;

/** Sync env-only read (legacy decrypt helpers). Prefer `resolveCrmMobileEncryptionKey`. */
export function getCrmMobileEncryptionKey(): string {
  if (cachedKey) return cachedKey;
  return (process.env.EXPO_PUBLIC_CRM_MOBILE_ENCRYPTION_KEY ?? '').trim();
}

async function fetchKeyFromCallable(): Promise<string> {
  const callable = callFn<Record<string, never>, GetEncryptionKeyResponse>('getEncryptionKey');
  const result = await callable({});
  const key = String(result.data?.key ?? '').trim();
  if (!key) {
    throw new Error('Encryption key response was empty.');
  }
  return key;
}

/**
 * Resolve CRM AES key for encrypt/decrypt.
 * Throws when neither env nor callable can provide a key.
 */
export async function resolveCrmMobileEncryptionKey(): Promise<string> {
  if (cachedKey) return cachedKey;

  const fromEnv = (process.env.EXPO_PUBLIC_CRM_MOBILE_ENCRYPTION_KEY ?? '').trim();
  if (fromEnv) {
    cachedKey = fromEnv;
    return cachedKey;
  }

  if (loadingPromise) return loadingPromise;

  loadingPromise = (async () => {
    try {
      const key = await fetchKeyFromCallable();
      cachedKey = key;
      return key;
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unable to fetch encryption key';
      throw new Error(`Mobile encryption key is not configured. ${message}`.trim());
    } finally {
      loadingPromise = null;
    }
  })();

  return loadingPromise;
}
