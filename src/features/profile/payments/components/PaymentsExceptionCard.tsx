/**
 * Payments load exception — NOTICE card + friendly mapped copy + Retry.
 * Never surfaces adminId, clientId, or raw Firestore/API payloads.
 */

import type { PaymentsLoadErrorKind } from '@/lib/firebase/payments';
import { StyleSheet, Text } from 'react-native';

import { GodwitExceptionCard } from '@/ui/feedback/GodwitExceptionCard';
import { colors } from '@/ui/tokens/colors';
import { fontFamily } from '@/ui/tokens/typography';

export type PaymentsExceptionScope =
  'screen' | 'upcoming' | 'invoices' | 'invoice' | 'received' | 'credits';

type PaymentsExceptionCardProps = {
  kind: PaymentsLoadErrorKind;
  /** Mapped client-facing headline only (never raw). */
  message: string;
  scope?: PaymentsExceptionScope;
  isRetrying?: boolean;
  onRetry?: () => void;
};

function bodyForScope(scope: PaymentsExceptionScope): string {
  switch (scope) {
    case 'upcoming':
      return 'Upcoming payments stay private to your account.';
    case 'invoices':
      return 'Invoice records stay encrypted and safeguarded.';
    case 'invoice':
      return 'This invoice stays private to your account.';
    case 'received':
      return 'Received funds stay private to your ledger.';
    case 'credits':
      return 'Credits and refunds stay private to your ledger.';
    default:
      return 'Your payment ledger remains encrypted and safeguarded.';
  }
}

function headlineForKind(kind: PaymentsLoadErrorKind, message: string): string {
  const mapped = message.trim();
  if (mapped) return mapped;
  switch (kind) {
    case 'missing_scope':
      return 'Account details are missing. Please sign in again.';
    case 'auth':
      return 'Your session has expired. Please sign in again.';
    case 'permission':
      return 'You don’t have access to payments for this account.';
    case 'offline':
      return 'Connection issue. Check your network and try again.';
    default:
      return 'Couldn’t load payments. Please try again.';
  }
}

export function PaymentsExceptionCard({
  kind,
  message,
  scope = 'screen',
  isRetrying,
  onRetry,
}: PaymentsExceptionCardProps) {
  const title = headlineForKind(kind, message);
  const showRetry = typeof onRetry === 'function' && kind !== 'missing_scope' && kind !== 'auth';

  const heading =
    kind === 'offline'
      ? 'You’re Offline'
      : kind === 'missing_scope' || kind === 'auth'
        ? 'Sign In Required'
        : kind === 'permission'
          ? 'Access Unavailable'
          : String(kind) === 'not_found'
            ? 'Payments Not Found'
            : 'Unable to Load Payments';

  return (
    <GodwitExceptionCard
      kind={kind}
      title={heading}
      message={title}
      compact={scope !== 'screen'}
      isRetrying={isRetrying}
      onRetry={showRetry ? onRetry : undefined}
    >
      <Text style={styles.detail}>{bodyForScope(scope)}</Text>
    </GodwitExceptionCard>
  );
}

const styles = StyleSheet.create({
  detail: {
    marginTop: 10,
    fontFamily: fontFamily.manrope.regular,
    fontSize: 12,
    lineHeight: 18,
    color: colors.muted,
    textAlign: 'center',
  },
});
