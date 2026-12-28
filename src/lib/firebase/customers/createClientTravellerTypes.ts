/**
 * Create traveller (CRM customer) from the Client App.
 * Path: admins/{adminId}/customers/{customerId}
 */

export type CreateClientTravellerInput = {
  name: string;
  email?: string;
  /** Optional bare national number (no dial code), as in the CRM. */
  mobile: string;
  /** Dial code e.g. "+91". */
  mobileCountryCode: string;
  /** Optional date of birth. */
  dob?: Date | null;
  address?: string;
  altMobile?: string;
  relationship?: string;
  nationality?: string;
  /** Stable ID reused when retrying the same submission. */
  customerId?: string;
};

export type CreateClientTravellerResult = {
  ok: boolean;
  customerId: string | null;
  errorMessage: string | null;
  /** Existing traveller, returned only when linked to the current client. */
  existingCustomerId?: string;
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
  | 'account_changed'
  | 'duplicate_mobile'
  | 'already_saved'
  | 'validation'
  | 'crypto'
  | 'unknown';
