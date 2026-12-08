/**
 * Traveller Passport / Visa — App ↔ Cloud Function contract (Phase A/B).
 * Firestore shape matches CRM preferences.passports[] / preferences.visas[].
 */

export type TravellerDocKind = 'passport' | 'visa';

export type TravellerDocFile = {
  uri: string;
  name: string;
  mimeType: string;
  sizeBytes: number;
};

export type AddTravellerPassportInput = {
  customerId: string;
  issueDate: Date;
  expiryEnd: Date;
  file: TravellerDocFile;
  clientRequestId: string;
};

export type AddTravellerVisaInput = {
  customerId: string;
  country: string;
  issueDate: Date;
  expiryEnd: Date;
  file: TravellerDocFile;
  clientRequestId: string;
};

export type TravellerDocSummary = {
  id: string;
  kind: TravellerDocKind;
  country: string | null;
  docUrl: string | null;
  issueDateLabel: string | null;
  expiryEndLabel: string | null;
  status: 'Pending' | 'Valid' | 'ExpiringSoon' | 'Expired' | 'Unknown';
};

export type AddTravellerDocResult = {
  ok: boolean;
  doc: TravellerDocSummary | null;
  errorMessage: string | null;
};

/** Callable request payload (dates as ISO yyyy-MM-dd; file as base64). */
export type AddTravellerPassportCallableRequest = {
  customerId: string;
  issueDate: string;
  expiryEnd: string;
  clientRequestId: string;
  fileName: string;
  mimeType: string;
  fileBase64: string;
};

export type AddTravellerVisaCallableRequest = AddTravellerPassportCallableRequest & {
  country: string;
};

export type AddTravellerDocCallableResponse = {
  ok?: boolean;
  doc?: TravellerDocSummary;
  errorMessage?: string;
};
