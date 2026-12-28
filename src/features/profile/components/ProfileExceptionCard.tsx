/**
 * Profile hub exception — first-section load/scope failure.
 * Never invents a guest identity; never surfaces adminId, clientId, or raw DB/error text.
 */
import { StyleSheet, View } from 'react-native';

import { GodwitExceptionCard } from '@/ui/feedback/GodwitExceptionCard';

export type ProfileExceptionVariant = 'missing_scope' | 'load_error' | 'not_found';

type ProfileExceptionCardProps = {
  variant: ProfileExceptionVariant;
  isRetrying?: boolean;
  onRetry?: () => void;
};

function copyForVariant(variant: ProfileExceptionVariant): { title: string; body: string } {
  if (variant === 'missing_scope') {
    return {
      title: 'Sign In Required',
      body: 'Account details are missing. Please sign in again to view your profile.',
    };
  }
  return {
    title: 'Unable to Load Client Profile',
    body: 'Your profile details are currently unavailable. Please try again in a moment.',
  };
}

export function ProfileExceptionCard({ variant, isRetrying, onRetry }: ProfileExceptionCardProps) {
  const copy = copyForVariant(variant);
  const showRetry = typeof onRetry === 'function';

  return (
    <View style={styles.wrap}>
      <GodwitExceptionCard
        kind={variant}
        title={copy.title}
        message={copy.body}
        icon={variant === 'missing_scope' ? 'user' : undefined}
        isRetrying={isRetrying}
        onRetry={showRetry ? onRetry : undefined}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    width: '100%',
  },
});
