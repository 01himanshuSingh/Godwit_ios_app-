/**
 * Home greeting exception — shown when session client name is missing.
 * Never invents a static person/family identity.
 */
import { useWindowDimensions, View } from 'react-native';

import { homeContentInset } from '@/features/home/layout/homeContentInset';
import { greetingForLocalTime } from '@/lib/session/activeClientProfile';
import { GodwitExceptionCard } from '@/ui/feedback/GodwitExceptionCard';

type GreetingUnavailableCardProps = {
  isRetrying?: boolean;
  onRetry?: () => void;
};

export function GreetingUnavailableCard({ isRetrying, onRetry }: GreetingUnavailableCardProps) {
  const { width } = useWindowDimensions();
  const inset = homeContentInset(width);

  return (
    <View style={{ paddingHorizontal: inset }}>
      <GodwitExceptionCard
        eyebrow="YOUR ACCOUNT"
        icon="user"
        title={greetingForLocalTime()}
        message="We couldn’t load your profile details. Please try again or sign in again."
        isRetrying={isRetrying}
        onRetry={onRetry}
      />
    </View>
  );
}
