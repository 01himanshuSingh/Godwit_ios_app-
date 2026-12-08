/**
 * Create traveller (CRM customer) from the Client App.
 * Path: admins/{adminId}/customers/{customerId}
 */

export type CreateClientTravellerInput = {
  name: string;
  email?: string;
  /** Bare national number (no dial code). */
  mobile: string;
  /** Dial code e.g. "+91". */
  mobileCountryCode: string;
  /** Optional date of birth. */
  dob?: Date | null;
};

export type CreateClientTravellerResult = {
  ok: boolean;
  customerId: string | null;
  errorMessage: string | null;
  /** Machine kind for UI — never show raw Firestore codes. */
  errorKind?: CreateClientTravellerErrorKind;
};

export type CreateClientTravellerErrorKind =
  | 'missing_scope'
  | 'auth'
  | 'permission'
  | 'offline'
  | 'client_inactive'
  | 'client_missing'
  | 'duplicate_mobile'
  | 'validation'
  | 'crypto'
  | 'unknown';
