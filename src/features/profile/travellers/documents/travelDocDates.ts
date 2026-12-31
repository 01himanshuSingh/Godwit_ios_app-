/**
 * Real-world issue / expiry rules for traveller passport and visa uploads.
 */
import {
  addDays,
  addYears,
  isAfter,
  isBefore,
  isSameDay,
  isValid,
  startOfDay,
  subYears,
} from 'date-fns';

export type TravelDocKind = 'passport' | 'visa';

export const TRAVEL_DOC_ISSUE_LOOKBACK_YEARS = 50;

export function travelDocMaxValidityYears(kind: TravelDocKind): number {
  // Adult passports are typically issued for up to 10 years. Visas vary more.
  return kind === 'passport' ? 10 : 15;
}

export function todayDate(now = new Date()): Date {
  return startOfDay(now);
}

export function earliestIssueDate(now = new Date()): Date {
  return startOfDay(subYears(todayDate(now), TRAVEL_DOC_ISSUE_LOOKBACK_YEARS));
}

export function latestIssueDate(now = new Date()): Date {
  return todayDate(now);
}

export function earliestExpiryDate(issueDate: Date): Date {
  return startOfDay(addDays(startOfDay(issueDate), 1));
}

export function latestExpiryDate(kind: TravelDocKind, issueDate: Date): Date {
  return startOfDay(addYears(startOfDay(issueDate), travelDocMaxValidityYears(kind)));
}

export function isIssueDateAllowed(issueDate: Date, now = new Date()): boolean {
  if (!isValid(issueDate)) return false;
  const day = startOfDay(issueDate);
  return !isBefore(day, earliestIssueDate(now)) && !isAfter(day, latestIssueDate(now));
}

export function isExpiryDateAllowed(
  kind: TravelDocKind,
  issueDate: Date,
  expiryDate: Date,
): boolean {
  if (!isValid(issueDate) || !isValid(expiryDate)) return false;
  const expiry = startOfDay(expiryDate);
  return (
    !isBefore(expiry, earliestExpiryDate(issueDate)) &&
    !isAfter(expiry, latestExpiryDate(kind, issueDate))
  );
}

export function clampExpiryForIssue(
  kind: TravelDocKind,
  issueDate: Date | null,
  expiryDate: Date | null,
): Date | null {
  if (!issueDate || !expiryDate) return expiryDate;
  return isExpiryDateAllowed(kind, issueDate, expiryDate) ? startOfDay(expiryDate) : null;
}

export function travelDocDateError(
  kind: TravelDocKind,
  issueDate: Date | null,
  expiryDate: Date | null,
  now = new Date(),
): { issueDate: string | null; expiryEnd: string | null } {
  if (!issueDate || !isValid(issueDate)) {
    return { issueDate: 'Issue date is required.', expiryEnd: null };
  }
  if (!isIssueDateAllowed(issueDate, now)) {
    return {
      issueDate: isAfter(startOfDay(issueDate), latestIssueDate(now))
        ? 'Issue date can’t be in the future.'
        : 'Enter a valid issue date.',
      expiryEnd: null,
    };
  }
  if (!expiryDate || !isValid(expiryDate)) {
    return { issueDate: null, expiryEnd: 'Expiry date is required.' };
  }
  if (isSameDay(startOfDay(expiryDate), startOfDay(issueDate)) || isBefore(expiryDate, issueDate)) {
    return { issueDate: null, expiryEnd: 'Expiry date must be after the issue date.' };
  }
  if (isAfter(startOfDay(expiryDate), latestExpiryDate(kind, issueDate))) {
    return {
      issueDate: null,
      expiryEnd:
        kind === 'passport'
          ? 'Passport expiry can’t be more than 10 years after the issue date.'
          : 'Visa expiry can’t be more than 15 years after the issue date.',
    };
  }
  return { issueDate: null, expiryEnd: null };
}

export function isTravelDocExpired(expiryDate: Date | null, now = new Date()): boolean {
  if (!expiryDate || !isValid(expiryDate)) return false;
  return isBefore(startOfDay(expiryDate), todayDate(now));
}
