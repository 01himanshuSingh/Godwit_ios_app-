/**
 * Create a CRM-native traveller for the logged-in client (direct Firestore).
 *
 * Path: admins/{adminId}/customers/{customerId}
 * Link: forced clientId / clientIds / clientName / clientNames from session client
 * Additive only: createdVia = "client_app"
 *
 * Creates a new document only. Existing travellers and the client document are never modified.
 */
import { format } from 'date-fns';
import {
  collection,
  doc,
  getDocFromServer,
  getDocsFromServer,
  limit,
  query,
  runTransaction,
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
import { isTravellerLinkedToClient } from '@/lib/firebase/customers/travellerClientLink';
import { getFirebaseAuth } from '@/lib/firebase/firebaseAuth';
import { db } from '@/lib/firebase/firestore';
import { withFirestoreRetry } from '@/lib/firebase/withFirestoreRetry';
import { getActiveClientProfileSync } from '@/lib/session/activeClientProfile';

class CreateTravellerError extends Error {
  readonly kind: CreateClientTravellerErrorKind;
  readonly existingCustomerId?: string;

  constructor(kind: CreateClientTravellerErrorKind, message: string, existingCustomerId?: string) {
    super(message);
    this.name = 'CreateTravellerError';
    this.kind = kind;
    this.existingCustomerId = existingCustomerId;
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

function cleanMobile(value: string | undefined): string {
  return String(value || '')
    .replace(/\s+/g, '')
    .trim();
}

function normalizeCountryCode(value: string): string {
  const raw = String(value || '').trim();
  if (!raw) return '';
  return raw.startsWith('+') ? raw : `+${raw}`;
}

function validateInput(input: CreateClientTravellerInput): void {
  const name = input.name?.trim() ?? '';
  if (!name || name.length < 2) {
    throw new CreateTravellerError('validation', 'Full name is required.');
  }

  const mobile = cleanMobile(input.mobile);
  if (!mobile) {
    throw new CreateTravellerError('validation', 'Mobile number is required.');
  }
  if (!/^\d{6,15}$/.test(mobile)) {
    throw new CreateTravellerError('validation', 'Enter a valid mobile number (digits only).');
  }
  const countryCode = normalizeCountryCode(input.mobileCountryCode);
  if (!countryCode || !/^\+\d{1,4}$/.test(countryCode)) {
    throw new CreateTravellerError('validation', 'Country code is required.');
  }

  const altMobile = cleanMobile(input.altMobile);
  if (altMobile && !/^\+?\d{6,15}$/.test(altMobile)) {
    throw new CreateTravellerError('validation', 'Enter a valid alternate mobile number.');
  }

  const email = input.email?.trim() ?? '';
  if (!email) {
    throw new CreateTravellerError('validation', 'Email is required.');
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new CreateTravellerError('validation', 'Enter a valid email address.');
  }

  if (input.dob) {
    const t = input.dob.getTime();
    if (!Number.isFinite(t) || t > Date.now()) {
      throw new CreateTravellerError('validation', 'Enter a valid date of birth.');
    }
  }

  if ((input.address?.trim().length ?? 0) > 120) {
    throw new CreateTravellerError('validation', 'Address must be 120 characters or fewer.');
  }
}

function assertActiveAccount(adminId: string, clientId: string): void {
  if (!getFirebaseAuth().currentUser) {
    throw new CreateTravellerError('auth', 'Please sign in again.');
  }
  const active = getActiveClientProfileSync();
  if (!active || active.adminId.trim() !== adminId || active.clientId.trim() !== clientId) {
    throw new CreateTravellerError(
      'account_changed',
      'Your active account changed. Please reopen Add Traveller.',
    );
  }
}

function readBranches(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.map(readString).filter((v): v is string => Boolean(v)))];
}

/** Read-only branch lookup. Never reads staff data or guesses between multiple branches. */
async function resolveBranches(
  adminId: string,
  clientId: string,
  clientData: Record<string, unknown>,
): Promise<string[]> {
  const clientBranches = readBranches(clientData.branchIdList);
  if (clientBranches.length) return clientBranches;
  const clientBranch = readString(clientData.branchId);
  if (clientBranch) return [clientBranch];

  try {
    const customersRef = collection(db, 'admins', adminId, 'customers');
    const [byArray, byLegacy] = await Promise.all([
      getDocsFromServer(query(customersRef, where('clientIds', 'array-contains', clientId))),
      getDocsFromServer(query(customersRef, where('clientId', '==', clientId))),
    ]);

    const candidates = new Map<string, string[]>();
    for (const snapshot of [...byArray.docs, ...byLegacy.docs]) {
      const data = snapshot.data();
      if (!isTravellerLinkedToClient(data, clientId) || data.deleteUserFlag) continue;
      const branches = readBranches(data.branchIdList);
      if (branches.length) {
        candidates.set([...branches].sort().join('\u0000'), branches);
      }
    }
    if (candidates.size === 1) return [...candidates.values()][0]!;
    if (candidates.size > 1) return [];

    const branchSnap = await getDocsFromServer(collection(db, 'admins', adminId, 'branch'));
    const activeBranches = branchSnap.docs.filter((d) => d.data().status !== false);
    if (activeBranches.length === 1) {
      const branch = activeBranches[0]!;
      return [readString(branch.data().branchId) || branch.id];
    }
  } catch (error) {
    // Branch assignment is optional; CRM lists travellers by their client link.
    console.warn('[createClientTraveller] branch lookup unavailable', error);
  }
  return [];
}

/** Client-generated ID; generating it does not write to Firestore. */
export function createClientTravellerId(adminId: string): string {
  return doc(collection(db, 'admins', adminId.trim(), 'customers')).id;
}

// Serialize submissions on this device so duplicate checks see the previous save.
const creationQueues = new Map<string, Promise<void>>();

async function serializeCreation<T>(adminId: string, task: () => Promise<T>): Promise<T> {
  const previous = creationQueues.get(adminId) ?? Promise.resolve();
  let release!: () => void;
  const current = new Promise<void>((resolve) => {
    release = resolve;
  });
  const tail = previous.then(() => current);
  creationQueues.set(adminId, tail);
  await previous;
  try {
    return await task();
  } finally {
    release();
    if (creationQueues.get(adminId) === tail) creationQueues.delete(adminId);
  }
}

/** Write one new CRM customer under the logged-in client's account. */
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
  assertActiveAccount(aid, cid);

  const customersRef = collection(db, 'admins', aid, 'customers');
  const requestedId = input.customerId?.trim();
  if (requestedId && (requestedId.includes('/') || requestedId === '.' || requestedId === '..')) {
    throw new CreateTravellerError('validation', 'Invalid traveller request.');
  }
  const customerRef = requestedId ? doc(customersRef, requestedId) : doc(customersRef);
  const customerId = customerRef.id;
  const clientRef = doc(db, 'admins', aid, 'clients', cid);

  const formMobile = cleanMobile(input.mobile);
  const mobileCountryCode = normalizeCountryCode(input.mobileCountryCode);
  const mobileHash = hashMobile(formMobile);
  const altMobile = cleanMobile(input.altMobile);
  const name = input.name.trim().toUpperCase();
  const email = input.email.trim();
  const address = (input.address ?? '').trim();
  const relationship = (input.relationship ?? '').trim();
  const nationality = (input.nationality ?? '').trim();
  const dob = input.dob ? Timestamp.fromDate(input.dob) : null;
  const dobString = input.dob ? format(input.dob, 'MMdd') : '';

  /** A retry may find the document created by an earlier attempt. Never overwrite it. */
  const resolveExisting = (data: Record<string, unknown>): string => {
    if (
      data.createdVia !== 'client_app' ||
      data.adminId !== aid ||
      !isTravellerLinkedToClient(data, cid)
    ) {
      throw new CreateTravellerError(
        'validation',
        'Couldn’t save this traveller. Please reopen Add Traveller and try again.',
      );
    }

    const existingExtended =
      data.extendedFormData && typeof data.extendedFormData === 'object'
        ? (data.extendedFormData as Record<string, unknown>)
        : {};
    const existingDob = data.dob as { toMillis?: () => number } | null | undefined;
    const existingDobMillis =
      existingDob && typeof existingDob.toMillis === 'function' ? existingDob.toMillis() : null;

    const same =
      data.name === name &&
      (data.email ?? '') === email &&
      (data.mobileHash ?? '') === mobileHash &&
      (data.mobileCountryCode ?? '') === mobileCountryCode &&
      (data.address ?? '') === address &&
      (existingExtended.altMobile ?? '') === altMobile &&
      (data.relationship ?? '') === relationship &&
      (data.nationality ?? '') === nationality &&
      existingDobMillis === (dob ? dob.toMillis() : null);

    if (!same) {
      throw new CreateTravellerError(
        'already_saved',
        'This traveller was already saved by your previous attempt. The saved details were not changed.',
        customerId,
      );
    }
    return customerId;
  };

  let encryptedMobile: string | null = null;

  const attempt = async (): Promise<string> => {
    assertActiveAccount(aid, cid);

    const [clientSnap, existingTarget] = await Promise.all([
      getDocFromServer(clientRef),
      getDocFromServer(customerRef),
    ]);
    if (existingTarget.exists()) {
      return resolveExisting(existingTarget.data() as Record<string, unknown>);
    }
    if (!clientSnap.exists()) {
      throw new CreateTravellerError('client_missing', 'Client not found');
    }
    const clientData = clientSnap.data() as Record<string, unknown>;
    if (!isClientActive(clientData)) {
      throw new CreateTravellerError('client_inactive', 'Client is inactive');
    }

    const existing = await getDocsFromServer(
      query(customersRef, where('mobileHash', '==', mobileHash), limit(1)),
    );
    if (!existing.empty) {
      const match = existing.docs[0]!;
      if (match.id === customerId) {
        return resolveExisting(match.data() as Record<string, unknown>);
      }
      const linked = isTravellerLinkedToClient(match.data(), cid) && !match.data().deleteUserFlag;
      throw new CreateTravellerError(
        'duplicate_mobile',
        linked
          ? 'A traveller with this mobile number is already in your travellers list.'
          : 'A traveller with this mobile number already exists. Please contact your concierge.',
        linked ? match.id : undefined,
      );
    }

    if (encryptedMobile === null) {
      let encryptionKey = '';
      try {
        encryptionKey = await resolveCrmMobileEncryptionKey();
      } catch {
        throw new CreateTravellerError('crypto', 'Mobile encryption key is not configured.');
      }
      if (!encryptionKey) {
        throw new CreateTravellerError('crypto', 'Mobile encryption key is not configured.');
      }
      const encrypted = encryptMobile(formMobile, encryptionKey);
      if (!encrypted || !encrypted.startsWith('U2FsdGVkX1')) {
        throw new CreateTravellerError('crypto', 'Couldn’t encrypt mobile number.');
      }
      encryptedMobile = encrypted;
    }

    const branchIdList = await resolveBranches(aid, cid, clientData);
    const mobileToSave = encryptedMobile;

    return runTransaction(db, async (transaction) => {
      const [currentClient, currentTarget] = await Promise.all([
        transaction.get(clientRef),
        transaction.get(customerRef),
      ]);
      assertActiveAccount(aid, cid);

      if (currentTarget.exists()) {
        return resolveExisting(currentTarget.data() as Record<string, unknown>);
      }
      if (!currentClient.exists()) {
        throw new CreateTravellerError('client_missing', 'Client not found');
      }
      const currentClientData = currentClient.data() as Record<string, unknown>;
      if (!isClientActive(currentClientData)) {
        throw new CreateTravellerError('client_inactive', 'Client is inactive');
      }
      const clientName = pickClientName(currentClientData);

      const payload = {
        adminId: aid,
        customerId,
        points: 0,
        branchIdList,
        address,
        email,
        fatherName: '',
        motherName: '',
        extendedFormData: altMobile ? { altMobile } : {},
        dob,
        dobString,
        date: Timestamp.now(),
        mobile: mobileToSave,
        mobileHash,
        mobileCountryCode,
        name,
        status: true,
        active: true,
        clientId: cid,
        clientName,
        clientIds: [cid],
        clientNames: [clientName],
        createdVia: 'client_app' as const,
        ...(relationship ? { relationship } : {}),
        ...(nationality ? { nationality } : {}),
      };

      transaction.set(customerRef, payload);
      return customerId;
    });
  };

  return serializeCreation(aid, () => withFirestoreRetry('createClientTraveller', attempt));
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
    return {
      ok: false,
      customerId: null,
      errorMessage: message,
      errorKind: kind,
      ...(error instanceof CreateTravellerError && error.existingCustomerId
        ? { existingCustomerId: error.existingCustomerId }
        : {}),
    };
  }
}
