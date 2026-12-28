/**
 * Documents load exception — NOTICE card + mapped copy + Retry.
 * Never surfaces adminId, clientId, or raw Firestore/API payloads.
 */

import type { DocumentsLoadErrorKind } from '@/lib/firebase/documents';
import { StyleSheet, Text } from 'react-native';

import { GodwitExceptionCard } from '@/ui/feedback/GodwitExceptionCard';
import { colors } from '@/ui/tokens/colors';
import { fontFamily } from '@/ui/tokens/typography';

export type DocumentsExceptionScope = 'trips' | 'personal' | 'screen';

type DocumentsExceptionCardProps = {
  kind: DocumentsLoadErrorKind;
  message: string;
  scope?: DocumentsExceptionScope;
  isRetrying?: boolean;
  onRetry?: () => void;
};

function bodyForScope(scope: DocumentsExceptionScope): string {
  switch (scope) {
    case 'trips':
      return 'Trip vouchers and confirmations stay private to your account.';
    case 'personal':
      return 'Passports, visas and memberships stay encrypted and safeguarded.';
    default:
      return 'Your documents remain encrypted and safeguarded.';
  }
}

function headlineForKind(kind: DocumentsLoadErrorKind, message: string): string {
  const mapped = message.trim();
  if (mapped) return mapped;
  switch (kind) {
    case 'missing_scope':
      return 'Account details are missing. Please sign in again.';
    case 'permission':
      return 'You don’t have access to documents for this account.';
    case 'offline':
      return 'Connection issue. Check your network and try again.';
    default:
      return 'Couldn’t load documents. Please try again.';
  }
}

export function DocumentsExceptionCard({
  kind,
  message,
  scope = 'screen',
  isRetrying,
  onRetry,
}: DocumentsExceptionCardProps) {
  const title = headlineForKind(kind, message);
  const showRetry = typeof onRetry === 'function' && kind !== 'missing_scope';

  const heading =
    kind === 'offline'
      ? 'You’re Offline'
      : kind === 'missing_scope'
        ? 'Sign In Required'
        : kind === 'permission'
          ? 'Access Unavailable'
          : String(kind) === 'not_found'
            ? 'Documents Not Found'
            : 'Unable to Load Documents';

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
