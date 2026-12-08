/**
 * Create a CRM-native traveller for the logged-in client (direct Firestore).
 *
 * Path: admins/{adminId}/customers/{customerId}
 * Link: forced clientId / clientIds / clientName / clientNames from session client
 * Additive only: createdVia = "client_app"
 *
 * No new collection. No role matrix. No Cloud Function.
 */

import { format } from 'date-fns';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  setDoc,
  Timestamp,
  where,
} from 'firebase/firestore';

import { resolveCrmMobileEncryptionKey } from '@/lib/crypto/crmMobileEncryptionKey';
import { encryptMobile, hashMobile } from '@/lib/crypto/encryptMobile';
import type {
  CreateClientTravellerErrorKind,
  CreateClientTravellerInput,
  CreateClientTravellerResult,
} from '@/lib/firebase/customers/createClientTravellerTypes';
import {
  classifyCreateClientTravellerError,
  mapCreateClientTravellerErrorToMessage,
} from '@/lib/firebase/customers/mapCreateClientTravellerError';
import { getFirebaseAuth } from '@/lib/firebase/firebaseAuth';
import { db } from '@/lib/firebase/firestore';
import { withFirestoreRetry } from '@/lib/firebase/withFirestoreRetry';

class CreateTravellerError extends Error {
  readonly kind: CreateClientTravellerErrorKind;

  constructor(kind: CreateClientTravellerErrorKind, message: string) {
    super(message);
    this.name = 'CreateTravellerError';
    this.kind = kind;
  }
}

function readString(value: unknown): string | null {
  if (typeof value === 'string') {
    const t = value.trim();
    return t.length ? t : null;
  }
  if (typeof value === 'number' && Number.isFinite(value)) {
    return String(value);
  }
  return null;
}

function pickClientName(data: Record<string, unknown>): string {
  return (
    readString(data.name) ||
    readString(data.fullName) ||
    readString(data.clientName) ||
    readString(data.displayName) ||
    ''
  );
}

function isClientActive(data: Record<string, unknown>): boolean {
  if (data.active === false || data.active === 'false' || data.active === 0) return false;
  if (data.status === false || data.status === 'false' || data.status === 0) return false;
  return true;
}

function cleanMobile(value: string): string {
  return String(value || '')
    .replace(/\s+/g, '')
    .trim();
}

function normalizeCountryCode(value: string): string {
  const raw = String(value || '').trim();
  if (!raw) return '';
  return raw.startsWith('+') ? raw : `+${raw.replace(/^\+/, '')}`;
}

function validateInput(input: CreateClientTravellerInput): void {
  const name = input.name?.trim() ?? '';
  if (!name || name.length < 2) {
    throw new CreateTravellerError('validation', 'Full name is required.');
  }

  const mobile = cleanMobile(input.mobile);
  if (!mobile || mobile.length < 6) {
    throw new CreateTravellerError('validation', 'Mobile number is required.');
  }
  if (!/^\d+$/.test(mobile)) {
    throw new CreateTravellerError('validation', 'Enter a valid mobile number (digits only).');
  }

  const countryCode = normalizeCountryCode(input.mobileCountryCode);
  if (!countryCode || !/^\+\d{1,4}$/.test(countryCode)) {
    throw new CreateTravellerError('validation', 'Country code is required.');
  }

  const email = input.email?.trim() ?? '';
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new CreateTravellerError('validation', 'Enter a valid email address.');
  }

  if (input.dob) {
    const t = input.dob.getTime();
    if (!Number.isFinite(t) || t > Date.now()) {
      throw new CreateTravellerError('validation', 'Enter a valid date of birth.');
    }
  }
}

/**
 * Write one CRM customer under the logged-in client's account.
 * Returns the new customerId.
 */
export async function createClientTraveller(
  adminId: string,
  clientId: string,
  input: CreateClientTravellerInput,
): Promise<string> {
  const aid = adminId.trim();
  const cid = clientId.trim();
  if (!aid || !cid) {
    throw new CreateTravellerError('missing_scope', 'Missing adminId or clientId');
  }

  validateInput(input);

  const auth = getFirebaseAuth();
  if (!auth.currentUser) {
    throw new CreateTravellerError('auth', 'Please sign in again.');
  }

  let encryptionKey = '';
  try {
    encryptionKey = await resolveCrmMobileEncryptionKey();
  } catch {
    throw new CreateTravellerError('crypto', 'Mobile encryption key is not configured.');
  }
  if (!encryptionKey) {
    throw new CreateTravellerError('crypto', 'Mobile encryption key is not configured.');
  }

  const formMobile = cleanMobile(input.mobile);
  const mobileCountryCode = normalizeCountryCode(input.mobileCountryCode);
  const mobileHash = hashMobile(formMobile);
  const encryptedMobile = encryptMobile(formMobile, encryptionKey);
  if (!encryptedMobile || !encryptedMobile.startsWith('U2FsdGVkX1')) {
    throw new CreateTravellerError('crypto', 'Couldn’t encrypt mobile number.');
  }

  return withFirestoreRetry('createClientTraveller', async () => {
    const clientRef = doc(db, 'admins', aid, 'clients', cid);
    const clientSnap = await getDoc(clientRef);
    if (!clientSnap.exists()) {
      throw new CreateTravellerError('client_missing', 'Client not found');
    }
    const clientData = clientSnap.data() as Record<string, unknown>;
    if (!isClientActive(clientData)) {
      throw new CreateTravellerError('client_inactive', 'Client is inactive');
    }
    const clientName = pickClientName(clientData);

    if (mobileHash) {
      const customersRef = collection(db, 'admins', aid, 'customers');
      const existing = await getDocs(
        query(customersRef, where('mobileHash', '==', mobileHash), limit(1)),
      );
      if (!existing.empty) {
        throw new CreateTravellerError(
          'duplicate_mobile',
          'A traveller with this mobile number already exists.',
        );
      }
    }

    const customerRef = doc(collection(db, 'admins', aid, 'customers'));
    const customerId = customerRef.id;
    const now = Timestamp.now();

    let dob: Timestamp | null = null;
    let dobString = '';
    if (input.dob && Number.isFinite(input.dob.getTime())) {
      dob = Timestamp.fromDate(input.dob);
      dobString = format(input.dob, 'MMdd');
    }

    // CRM CustomerModel shape + forced client link + createdVia only.
    const payload = {
      adminId: aid,
      customerId,
      points: 0,
      branchIdList: [] as string[],
      address: '',
      email: (input.email ?? '').trim(),
      fatherName: '',
      motherName: '',
      extendedFormData: {},
      dob,
      dobString,
      date: now,
      mobile: encryptedMobile,
      mobileHash,
      mobileCountryCode: formMobile ? mobileCountryCode : '',
      name: input.name.trim().toUpperCase(),
      status: true,
      active: true,
      clientId: cid,
      clientName,
      clientIds: [cid],
      clientNames: [clientName],
      createdVia: 'client_app' as const,
    };

    await setDoc(customerRef, payload);
    return customerId;
  });
}

export async function createClientTravellerSafe(
  adminId: string,
  clientId: string,
  input: CreateClientTravellerInput,
): Promise<CreateClientTravellerResult> {
  try {
    const customerId = await createClientTraveller(adminId, clientId, input);
    return { ok: true, customerId, errorMessage: null };
  } catch (error) {
    const kind = classifyCreateClientTravellerError(error);
    const message = mapCreateClientTravellerErrorToMessage(error);
    console.error('[createClientTraveller]', error);
    return { ok: false, customerId: null, errorMessage: message, errorKind: kind };
  }
}
