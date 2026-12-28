/**
 * Traveller detail load exception — NOTICE card + friendly mapped copy + Retry.
 * Never surfaces adminId, customerId, or raw Firestore/API payloads.
 */

import type { TravellerDetailLoadErrorKind } from '@/lib/firebase/customers/mapTravellerDetailLoadError';
import { StyleSheet, Text } from 'react-native';

import { GodwitExceptionCard } from '@/ui/feedback/GodwitExceptionCard';
import { colors } from '@/ui/tokens/colors';
import { fontFamily } from '@/ui/tokens/typography';

type TravellerDetailExceptionCardProps = {
  kind: TravellerDetailLoadErrorKind;
  /** Mapped client-facing headline only (never raw). */
  message: string;
  isRetrying?: boolean;
  onRetry?: () => void;
};

function headlineForKind(kind: TravellerDetailLoadErrorKind, message: string): string {
  const mapped = message.trim();
  if (mapped) return mapped;
  switch (kind) {
    case 'missing_scope':
    case 'auth':
      return 'Account details are missing. Please sign in again.';
    case 'permission':
      return 'You don’t have access to this traveller.';
    case 'offline':
      return 'Connection issue. Check your network and try again.';
    case 'not_found':
      return 'This traveller couldn’t be found.';
    default:
      return 'Couldn’t load this traveller. Please try again.';
  }
}

function bodyForKind(kind: TravellerDetailLoadErrorKind): string {
  switch (kind) {
    case 'missing_scope':
    case 'auth':
      return 'We won’t show another guest’s details. Sign in to continue.';
    case 'not_found':
      return 'They may have been removed from your roster, or the link is no longer valid.';
    case 'permission':
      return 'Your private roster remains encrypted and safeguarded.';
    default:
      return 'Your private roster remains encrypted and safeguarded.';
  }
}

export function TravellerDetailExceptionCard({
  kind,
  message,
  isRetrying,
  onRetry,
}: TravellerDetailExceptionCardProps) {
  const title = headlineForKind(kind, message);
  const body = bodyForKind(kind);
  const showRetry =
    typeof onRetry === 'function' &&
    kind !== 'missing_scope' &&
    kind !== 'auth' &&
    kind !== 'not_found';

  const heading =
    kind === 'offline'
      ? 'You’re Offline'
      : kind === 'missing_scope' || kind === 'auth'
        ? 'Sign In Required'
        : kind === 'permission'
          ? 'Access Unavailable'
          : String(kind) === 'not_found'
            ? 'Traveller Not Found'
            : 'Unable to Load Traveller';

  return (
    <GodwitExceptionCard
      kind={kind}
      title={heading}
      message={title}
      compact={false}
      isRetrying={isRetrying}
      onRetry={showRetry ? onRetry : undefined}
    >
      <Text style={styles.detail}>{body}</Text>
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
