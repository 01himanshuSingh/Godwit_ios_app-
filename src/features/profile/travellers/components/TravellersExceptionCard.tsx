/**
 * Travellers load exception — NOTICE card + friendly mapped copy + Retry.
 * Never surfaces adminId, clientId, or raw Firestore/API payloads.
 */

import type { TravellersLoadErrorKind } from '@/lib/firebase/customers/mapTravellersLoadError';
import { StyleSheet, Text } from 'react-native';

import { GodwitExceptionCard } from '@/ui/feedback/GodwitExceptionCard';
import { colors } from '@/ui/tokens/colors';
import { fontFamily } from '@/ui/tokens/typography';

type TravellersExceptionCardProps = {
  kind: TravellersLoadErrorKind;
  /** Mapped client-facing headline only (never raw). */
  message: string;
  isRetrying?: boolean;
  onRetry?: () => void;
};

function headlineForKind(kind: TravellersLoadErrorKind, message: string): string {
  const mapped = message.trim();
  if (mapped) return mapped;
  switch (kind) {
    case 'missing_scope':
    case 'auth':
      return 'Account details are missing. Please sign in again.';
    case 'permission':
      return 'You don’t have access to travellers for this account.';
    case 'offline':
      return 'Connection issue. Check your network and try again.';
    default:
      return 'Couldn’t load travellers. Please try again.';
  }
}

export function TravellersExceptionCard({
  kind,
  message,
  isRetrying,
  onRetry,
}: TravellersExceptionCardProps) {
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
            ? 'Travellers Not Found'
            : 'Unable to Load Travellers';

  return (
    <GodwitExceptionCard
      kind={kind}
      title={heading}
      message={title}
      compact={false}
      isRetrying={isRetrying}
      onRetry={showRetry ? onRetry : undefined}
    >
      <Text style={styles.detail}>{'Your private roster remains encrypted and safeguarded.'}</Text>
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
