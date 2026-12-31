import { describe, expect, it } from '@jest/globals';

import {
  clampExpiryForIssue,
  isExpiryDateAllowed,
  isIssueDateAllowed,
  travelDocDateError,
} from '@/features/profile/travellers/documents/travelDocDates';

const now = new Date(2026, 11, 31, 12, 0, 0, 0);

describe('travelDocDates', () => {
  it('rejects a future issue date', () => {
    expect(isIssueDateAllowed(new Date(2027, 0, 1), now)).toBe(false);
    expect(
      travelDocDateError('passport', new Date(2027, 0, 1), new Date(2028, 0, 1), now).issueDate,
    ).toBe('Issue date can’t be in the future.');
  });

  it('requires expiry after the issue date', () => {
    const issue = new Date(2020, 2, 12);
    expect(isExpiryDateAllowed('passport', issue, issue)).toBe(false);
    expect(travelDocDateError('passport', issue, issue, now).expiryEnd).toBe(
      'Expiry date must be after the issue date.',
    );
  });

  it('caps passport validity at 10 years', () => {
    const issue = new Date(2020, 2, 12);
    expect(isExpiryDateAllowed('passport', issue, new Date(2030, 2, 12))).toBe(true);
    expect(isExpiryDateAllowed('passport', issue, new Date(2030, 2, 13))).toBe(false);
  });

  it('clears an expiry that no longer fits a new issue date', () => {
    expect(clampExpiryForIssue('passport', new Date(2024, 0, 1), new Date(2023, 0, 1))).toBeNull();
  });
});
