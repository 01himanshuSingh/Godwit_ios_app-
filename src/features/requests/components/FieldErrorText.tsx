/**
 * Inline validation message under a request form field.
 */
import Feather from '@expo/vector-icons/Feather';
import { memo } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { fontFamily } from '@/ui/tokens/typography';

type FieldErrorTextProps = {
  message?: string | null;
};

function FieldErrorTextComponent({ message }: FieldErrorTextProps) {
  if (!message?.trim()) return null;
  return (
    <View style={styles.row} accessibilityLiveRegion="polite">
      <Feather name="alert-circle" size={13} color="#8F4A3C" style={styles.icon} />
      <Text style={styles.error}>{message.trim()}</Text>
    </View>
  );
}

export const FieldErrorText = memo(FieldErrorTextComponent);

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 6,
    marginTop: 6,
  },
  icon: {
    marginTop: 2,
  },
  error: {
    flex: 1,
    fontFamily: fontFamily.manrope.regular,
    fontSize: 12,
    lineHeight: 17,
    color: '#8F4A3C',
  },
});
