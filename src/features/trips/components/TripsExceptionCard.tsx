/**
 * Trips list / detail exception surface — Godwit card matching TripsEmptyCard.
 * Visual styles on View; Pressable is a plain touch wrapper.
 */
import { StyleSheet, useWindowDimensions, View } from 'react-native';

import { GodwitExceptionCard, type GodwitExceptionIcon } from '@/ui/feedback/GodwitExceptionCard';

export type TripsExceptionVariant = 'load_error' | 'missing_scope' | 'missing_sale' | 'not_found';

type TripsExceptionCardProps = {
  variant: TripsExceptionVariant;
  /** Overrides default Cormorant title (e.g. detail vs list wording). */
  title?: string | null;
  /** Overrides default body when a mapped load-error message is available. */
  message?: string | null;
  isRetrying?: boolean;
  onRetry?: () => void;
  /** Stack inside ScrollView previews without flex-fill. */
  embedded?: boolean;
};

type FeatherIconName = GodwitExceptionIcon;

function copyForVariant(
  variant: TripsExceptionVariant,
  message?: string | null,
): { eyebrow: string; title: string; body: string; icon: FeatherIconName } {
  switch (variant) {
    case 'missing_scope':
      return {
        eyebrow: 'YOUR ACCOUNT',
        title: 'Sign In Required',
        body:
          message?.trim() || 'Account details are missing. Please sign in again to see your trips.',
        icon: 'user',
      };
    case 'missing_sale':
      return {
        eyebrow: 'BOOKING',
        title: 'Missing Reference',
        body:
          message?.trim() ||
          'This booking link is incomplete. Return to itinerary and open the trip again.',
        icon: 'hash',
      };
    case 'not_found':
      return {
        eyebrow: 'BOOKING',
        title: 'Booking Not Found',
        body:
          message?.trim() || 'We couldn’t find this booking. It may have been moved or removed.',
        icon: 'search',
      };
    case 'load_error':
    default:
      return {
        eyebrow: 'ITINERARY',
        title: 'Couldn’t Load Trips',
        body:
          message?.trim() ||
          'Something went wrong while loading. Check your connection and try again.',
        icon: 'alert-circle',
      };
  }
}

export function TripsExceptionCard({
  variant,
  title: titleOverride,
  message,
  isRetrying,
  onRetry,
  embedded = false,
}: TripsExceptionCardProps) {
  const { width } = useWindowDimensions();
  const pagePad = width < 360 ? 16 : width >= 768 ? 32 : 20;
  const copy = copyForVariant(variant, message);
  const title = titleOverride?.trim() || copy.title;
  const showRetry = typeof onRetry === 'function';

  return (
    <View
      style={[
        styles.wrap,
        embedded && styles.wrapEmbedded,
        { paddingHorizontal: embedded ? 0 : pagePad },
      ]}
    >
      <GodwitExceptionCard
        eyebrow={copy.eyebrow}
        title={title}
        message={copy.body}
        icon={copy.icon}
        compact={embedded}
        isRetrying={isRetrying}
        onRetry={showRetry ? onRetry : undefined}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    width: '100%',
    flexGrow: 1,
    justifyContent: 'center',
    paddingVertical: 24,
  },
  wrapEmbedded: {
    flexGrow: 0,
    paddingVertical: 0,
  },
});
