import Feather from '@expo/vector-icons/Feather';
import type { ComponentProps, ReactNode } from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';

import { colors } from '@/ui/tokens/colors';
import { fontFamily } from '@/ui/tokens/typography';

export type GodwitExceptionIcon = ComponentProps<typeof Feather>['name'];

type Props = {
  title: string;
  message: string;
  kind?: string;
  eyebrow?: string;
  icon?: GodwitExceptionIcon;
  isRetrying?: boolean;
  onRetry?: () => void;
  retryLabel?: string;
  compact?: boolean;
  children?: ReactNode;
};

export function exceptionAppearance(kind?: string): {
  eyebrow: string;
  icon: GodwitExceptionIcon;
} {
  switch (kind) {
    case 'offline':
      return { eyebrow: 'CONNECTION', icon: 'wifi-off' };
    case 'auth':
    case 'missing_scope':
      return { eyebrow: 'YOUR ACCOUNT', icon: 'user' };
    case 'permission':
      return { eyebrow: 'PRIVATE ACCESS', icon: 'lock' };
    case 'not_found':
      return { eyebrow: 'NOT FOUND', icon: 'search' };
    default:
      return { eyebrow: 'TEMPORARILY UNAVAILABLE', icon: 'cloud-off' };
  }
}

export function GodwitExceptionCard({
  title,
  message,
  kind,
  eyebrow,
  icon,
  isRetrying = false,
  onRetry,
  retryLabel = 'Try Again',
  compact = false,
  children,
}: Props) {
  const { width } = useWindowDimensions();
  const appearance = exceptionAppearance(kind);
  const small = width < 360;

  return (
    <View
      accessibilityLiveRegion="polite"
      style={[styles.card, small && styles.cardSmall, compact && styles.cardCompact]}
    >
      <View style={[styles.iconOuter, compact && styles.iconOuterCompact]}>
        <View style={[styles.iconInner, compact && styles.iconInnerCompact]}>
          <Feather name={icon ?? appearance.icon} size={compact ? 18 : 22} color={colors.forest} />
        </View>
      </View>

      <Text style={styles.eyebrow}>{eyebrow ?? appearance.eyebrow}</Text>
      <Text
        accessibilityRole="header"
        style={[styles.title, (small || compact) && styles.titleSmall]}
      >
        {title}
      </Text>
      <Text style={styles.message}>{message}</Text>
      {children}

      {onRetry ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={isRetrying ? 'Trying again' : retryLabel}
          accessibilityState={{ disabled: isRetrying, busy: isRetrying }}
          disabled={isRetrying}
          onPress={onRetry}
          style={({ pressed }) => [styles.retryPressable, pressed && styles.pressed]}
        >
          <View style={[styles.retry, isRetrying && styles.retryDisabled]}>
            {isRetrying ? (
              <ActivityIndicator size="small" color={colors.sand} />
            ) : (
              <Feather
                name={retryLabel === 'Try Again' ? 'refresh-cw' : 'arrow-left'}
                size={15}
                color={colors.sand}
              />
            )}
            <Text style={styles.retryLabel}>{isRetrying ? 'Trying Again…' : retryLabel}</Text>
          </View>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    width: '100%',
    maxWidth: 560,
    alignSelf: 'center',
    alignItems: 'center',
    borderRadius: 24,
    backgroundColor: '#FAF9F6',
    borderWidth: 1,
    borderColor: '#DDD6C7',
    paddingHorizontal: 24,
    paddingVertical: 28,
    shadowColor: colors.forest,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.06,
    shadowRadius: 16,
    elevation: 2,
  },
  cardSmall: {
    paddingHorizontal: 18,
    paddingVertical: 22,
    borderRadius: 20,
  },
  cardCompact: {
    paddingHorizontal: 18,
    paddingVertical: 20,
    borderRadius: 20,
  },
  iconOuter: {
    width: 64,
    height: 64,
    borderRadius: 32,
    padding: 6,
    backgroundColor: '#F1EDE4',
    marginBottom: 14,
  },
  iconInner: {
    flex: 1,
    borderRadius: 26,
    borderWidth: 1,
    borderColor: colors.sand,
    backgroundColor: '#FAF9F6',
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconOuterCompact: {
    width: 48,
    height: 48,
    borderRadius: 24,
    padding: 4,
    marginBottom: 10,
  },
  iconInnerCompact: {
    borderRadius: 20,
  },
  eyebrow: {
    fontFamily: fontFamily.manrope.semibold,
    fontSize: 10,
    lineHeight: 14,
    letterSpacing: 1.6,
    color: colors.muted,
    textAlign: 'center',
    marginBottom: 6,
  },
  title: {
    fontFamily: fontFamily.cormorant.medium,
    fontSize: 28,
    lineHeight: 32,
    color: colors.forest,
    textAlign: 'center',
    marginBottom: 8,
  },
  titleSmall: {
    fontSize: 24,
    lineHeight: 28,
  },
  message: {
    fontFamily: fontFamily.manrope.regular,
    fontSize: 13,
    lineHeight: 20,
    color: colors.muted,
    textAlign: 'center',
    maxWidth: 400,
  },
  retryPressable: {
    marginTop: 20,
    minWidth: 156,
    maxWidth: '100%',
  },
  retry: {
    minHeight: 46,
    borderRadius: 999,
    backgroundColor: colors.forest,
    paddingHorizontal: 24,
    paddingVertical: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  retryDisabled: {
    opacity: 0.65,
  },
  retryLabel: {
    fontFamily: fontFamily.manrope.semibold,
    fontSize: 14,
    lineHeight: 19,
    color: colors.sand,
  },
  pressed: {
    opacity: 0.84,
  },
});
