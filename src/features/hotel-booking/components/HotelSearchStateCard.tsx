import Feather from '@expo/vector-icons/Feather';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

import { colors } from '@/ui/tokens/colors';
import { fontFamily } from '@/ui/tokens/typography';

type HotelSearchStateCardProps =
  | {
      variant: 'error';
      onRetry: () => void;
      isRetrying?: boolean;
      title?: string;
      buttonLabel?: string;
    }
  | {
      variant: 'empty';
      onChangeSearch: () => void;
      title?: string;
      subtitle?: string;
      buttonLabel?: string;
    };

export function HotelSearchStateCard(props: HotelSearchStateCardProps) {
  const isError = props.variant === 'error';
  const title =
    props.title ?? (isError ? 'We could not load hotels\nright now' : 'No hotels found');
  const subtitle = !isError
    ? (props.subtitle ?? 'Try other dates or a different\ndestination')
    : null;
  const buttonLabel = props.buttonLabel ?? (isError ? 'Retry' : 'Change search');

  return (
    <View style={styles.card}>
      <View style={styles.iconWell}>
        {isError ? (
          <Feather name="info" size={22} color={colors.forest} />
        ) : (
          <MaterialCommunityIcons name="bed-outline" size={24} color={colors.forest} />
        )}
      </View>

      <Text style={styles.title}>{title}</Text>

      {subtitle ? <Text style={styles.subtitle}>{subtitle}</Text> : null}

      <Pressable
        accessibilityRole="button"
        accessibilityLabel={buttonLabel}
        disabled={isError && Boolean(props.isRetrying)}
        onPress={isError ? props.onRetry : props.onChangeSearch}
        style={styles.buttonPressable}
      >
        <View style={[styles.button, isError && props.isRetrying && styles.buttonDisabled]}>
          {isError && props.isRetrying ? (
            <ActivityIndicator size="small" color={colors.sand} />
          ) : (
            <Text style={styles.buttonText}>{buttonLabel}</Text>
          )}
        </View>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    marginTop: 8,
    backgroundColor: colors.card,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 24,
    paddingVertical: 36,
    alignItems: 'center',
  },
  iconWell: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: '#EAE3D5',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 20,
  },
  title: {
    fontFamily: fontFamily.cormorant.medium,
    fontSize: 24,
    lineHeight: 30,
    color: colors.forest,
    textAlign: 'center',
  },
  subtitle: {
    marginTop: 10,
    fontFamily: fontFamily.manrope.regular,
    fontSize: 14,
    lineHeight: 20,
    color: colors.muted,
    textAlign: 'center',
  },
  buttonPressable: {
    marginTop: 22,
  },
  button: {
    backgroundColor: colors.forest,
    borderRadius: 999,
    minHeight: 44,
    minWidth: 112,
    paddingHorizontal: 28,
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonDisabled: {
    opacity: 0.7,
  },
  buttonText: {
    fontFamily: fontFamily.manrope.medium,
    fontSize: 14,
    color: colors.sand,
  },
});
