import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { GodwitExceptionCard } from '@/ui/feedback/GodwitExceptionCard';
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
  const buttonLabel = props.buttonLabel ?? (isError ? 'Try Again' : 'Change Search');

  if (props.variant === 'error') {
    const customAction = Boolean(
      props.buttonLabel && !/^(retry|try again)$/i.test(props.buttonLabel),
    );
    const errorTitle = title
      .replace(/\s*\n\s*/g, ' ')
      .replace(/^We could not load/i, 'Unable to Load')
      .replace(/\s+right now$/i, '')
      .split(' ')
      .map((word, index) =>
        index > 0 && /^(to|is|no|longer)$/i.test(word)
          ? word.toLowerCase()
          : word.charAt(0).toUpperCase() + word.slice(1),
      )
      .join(' ');
    return (
      <View style={styles.errorWrap}>
        <GodwitExceptionCard
          title={errorTitle}
          message={
            customAction
              ? 'Please go back and review your selection to continue.'
              : 'Please check your connection and try again.'
          }
          isRetrying={props.isRetrying}
          onRetry={props.onRetry}
          retryLabel={customAction ? props.buttonLabel : undefined}
        />
      </View>
    );
  }

  return (
    <View style={styles.card}>
      <View style={styles.iconWell}>
        <MaterialCommunityIcons name="bed-outline" size={24} color={colors.forest} />
      </View>

      <Text style={styles.title}>{title}</Text>

      {subtitle ? <Text style={styles.subtitle}>{subtitle}</Text> : null}

      <Pressable
        accessibilityRole="button"
        accessibilityLabel={buttonLabel}
        onPress={props.onChangeSearch}
        style={styles.buttonPressable}
      >
        <View style={styles.button}>
          <Text style={styles.buttonText}>{buttonLabel}</Text>
        </View>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  errorWrap: {
    marginTop: 8,
  },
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
