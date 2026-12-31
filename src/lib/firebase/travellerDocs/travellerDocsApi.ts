/**
 * TravellerDocsApi — single repository for Passport / Visa list + upload.
 *
 * Phase A/B: httpsCallable('addTravellerPassport' | 'addTravellerVisa' | 'listTravellerTravelDocs').
 * List falls back to existing Firestore read until the list callable is live.
 *
 * Encryption key never used here for writes — Functions encrypt dates server-side.
 */

import { format, isAfter, startOfDay } from 'date-fns';
import * as FileSystem from 'expo-file-system/legacy';
import * as Crypto from 'expo-crypto';

import { getTravellerTravelDocsSafe, type TravellerTravelDocs } from '@/lib/firebase/customers';
import { callFn } from '@/lib/firebase/functions';
import { mapTravellerDocsErrorToMessage } from '@/lib/firebase/travellerDocs/mapTravellerDocsError';
import type {
  AddTravellerDocCallableResponse,
  AddTravellerDocResult,
  AddTravellerPassportCallableRequest,
  AddTravellerPassportInput,
  AddTravellerVisaCallableRequest,
  AddTravellerVisaInput,
  TravellerDocSummary,
} from '@/lib/firebase/travellerDocs/travellerDocsTypes';

const MAX_BYTES = 20 * 1024 * 1024;
const ALLOWED_MIME = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'application/pdf',
]);

function toIsoDate(d: Date): string {
  return format(d, 'yyyy-MM-dd');
}

function assertFile(file: AddTravellerPassportInput['file']): void {
  if (!file.uri?.trim()) {
    throw new Error('Document file is required.');
  }
  if (!ALLOWED_MIME.has(file.mimeType.trim().toLowerCase())) {
    throw new Error('Use a JPEG, PNG, WebP, or PDF file.');
  }
  if (file.sizeBytes > MAX_BYTES) {
    throw new Error('File must be 20 MB or smaller.');
  }
}

function assertDates(issueDate: Date, expiryEnd: Date): void {
  if (!(issueDate instanceof Date) || Number.isNaN(issueDate.getTime())) {
    throw new Error('Issue date is required.');
  }
  if (!(expiryEnd instanceof Date) || Number.isNaN(expiryEnd.getTime())) {
    throw new Error('Expiry date is required.');
  }
  if (isAfter(startOfDay(issueDate), startOfDay(new Date()))) {
    throw new Error('Issue date can’t be in the future.');
  }
  if (startOfDay(expiryEnd).getTime() <= startOfDay(issueDate).getTime()) {
    throw new Error('Expiry date must be after the issue date.');
  }
}

async function readFileBase64(uri: string): Promise<string> {
  const base64 = await FileSystem.readAsStringAsync(uri, {
    encoding: FileSystem.EncodingType.Base64,
  });
  if (!base64?.trim()) {
    throw new Error('Couldn’t read the selected file.');
  }
  return base64;
}

function normalizeSummary(
  kind: 'passport' | 'visa',
  raw: TravellerDocSummary | undefined,
): TravellerDocSummary | null {
  if (!raw) return null;
  return {
    id: String(raw.id || '').trim() || `${kind}-${Date.now()}`,
    kind,
    country: raw.country ?? null,
    docUrl: raw.docUrl ?? null,
    issueDateLabel: raw.issueDateLabel ?? null,
    expiryEndLabel: raw.expiryEndLabel ?? null,
    status: raw.status ?? 'Unknown',
  };
}

export async function createTravellerDocRequestId(): Promise<string> {
  return Crypto.randomUUID();
}

/**
 * List travel docs for a traveller.
 * Tries `listTravellerTravelDocs` callable; falls back to Firestore profile read.
 */
export async function listTravellerTravelDocs(
  adminId: string,
  customerId: string,
): Promise<{ travelDocs: TravellerTravelDocs | null; errorMessage: string | null }> {
  const cid = customerId.trim();
  if (!cid) {
    return { travelDocs: null, errorMessage: 'Traveller is missing.' };
  }

  try {
    const callable = callFn<{ customerId: string }, { travelDocs?: TravellerTravelDocs }>(
      'listTravellerTravelDocs',
    );
    const result = await callable({ customerId: cid });
    if (result.data?.travelDocs) {
      return { travelDocs: result.data.travelDocs, errorMessage: null };
    }
  } catch {
    // Callable not deployed / unavailable — use existing CRM Firestore read.
  }

  return getTravellerTravelDocsSafe(adminId, cid);
}

export async function addTravellerPassport(
  input: AddTravellerPassportInput,
): Promise<AddTravellerDocResult> {
  try {
    assertFile(input.file);
    assertDates(input.issueDate, input.expiryEnd);

    const fileBase64 = await readFileBase64(input.file.uri);
    const payload: AddTravellerPassportCallableRequest = {
      customerId: input.customerId.trim(),
      issueDate: toIsoDate(input.issueDate),
      expiryEnd: toIsoDate(input.expiryEnd),
      clientRequestId: input.clientRequestId.trim(),
      fileName: input.file.name.trim() || 'passport.jpg',
      mimeType: input.file.mimeType.trim(),
      fileBase64,
    };

    const callable = callFn<AddTravellerPassportCallableRequest, AddTravellerDocCallableResponse>(
      'addTravellerPassport',
    );
    const result = await callable(payload);
    const data = result.data;

    if (data?.ok === false) {
      return {
        ok: false,
        doc: null,
        errorMessage: data.errorMessage || 'Couldn’t save passport. Please try again.',
      };
    }

    return {
      ok: true,
      doc: normalizeSummary('passport', data?.doc),
      errorMessage: null,
    };
  } catch (error) {
    console.error('[addTravellerPassport]', error);
    return {
      ok: false,
      doc: null,
      errorMessage: mapTravellerDocsErrorToMessage(error),
    };
  }
}

export async function addTravellerVisa(
  input: AddTravellerVisaInput,
): Promise<AddTravellerDocResult> {
  try {
    const country = input.country.trim();
    if (!country) {
      throw new Error('Visa country is required.');
    }
    assertFile(input.file);
    assertDates(input.issueDate, input.expiryEnd);

    const fileBase64 = await readFileBase64(input.file.uri);
    const payload: AddTravellerVisaCallableRequest = {
      customerId: input.customerId.trim(),
      country,
      issueDate: toIsoDate(input.issueDate),
      expiryEnd: toIsoDate(input.expiryEnd),
      clientRequestId: input.clientRequestId.trim(),
      fileName: input.file.name.trim() || 'visa.jpg',
      mimeType: input.file.mimeType.trim(),
      fileBase64,
    };

    const callable = callFn<AddTravellerVisaCallableRequest, AddTravellerDocCallableResponse>(
      'addTravellerVisa',
    );
    const result = await callable(payload);
    const data = result.data;

    if (data?.ok === false) {
      return {
        ok: false,
        doc: null,
        errorMessage: data.errorMessage || 'Couldn’t save visa. Please try again.',
      };
    }

    return {
      ok: true,
      doc: normalizeSummary('visa', data?.doc),
      errorMessage: null,
    };
  } catch (error) {
    console.error('[addTravellerVisa]', error);
    return {
      ok: false,
      doc: null,
      errorMessage: mapTravellerDocsErrorToMessage(error),
    };
  }
}

/** Facade used by screens — swap implementation in one place. */
export const TravellerDocsApi = {
  list: listTravellerTravelDocs,
  addPassport: addTravellerPassport,
  addVisa: addTravellerVisa,
  createRequestId: createTravellerDocRequestId,
};
