/**
 * Labeled single-line / multiline request form field (WHERE / WHEN / ROOMS / notes).
 * Visual styles live on View / TextInput StyleSheet — not on Pressable function styles.
 */
import { memo, useEffect, useMemo, useState } from 'react';
import {
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
  type TextInputProps,
} from 'react-native';

import { FieldErrorText } from '@/features/requests/components/FieldErrorText';
import { requestFormFieldChrome } from '@/features/requests/shared/requestFormFieldChrome';
import { useWizardScroll } from '@/features/requests/wizard/WizardScrollContext';
import { colors } from '@/ui/tokens/colors';
import { fontFamily } from '@/ui/tokens/typography';

type RequestFormFieldProps = {
  label: string;
  value: string;
  onChangeText: (text: string) => void;
  placeholder: string;
  helperText?: string;
  multiline?: boolean;
  minHeight?: number;
  autoCapitalize?: TextInputProps['autoCapitalize'];
  keyboardType?: TextInputProps['keyboardType'];
  autoCorrect?: TextInputProps['autoCorrect'];
  returnKeyType?: TextInputProps['returnKeyType'];
  accessibilityLabel?: string;
  error?: string | null;
  editable?: boolean;
  maxLength?: number;
};

function RequestFormFieldComponent({
  label,
  value,
  onChangeText,
  placeholder,
  helperText,
  multiline = false,
  minHeight,
  autoCapitalize = 'sentences',
  keyboardType = 'default',
  autoCorrect,
  returnKeyType = 'done',
  accessibilityLabel,
  error,
  editable = true,
  maxLength,
}: RequestFormFieldProps) {
  const { width } = useWindowDimensions();
  const chrome = useMemo(() => requestFormFieldChrome(width), [width]);
  const { scrollFocusedInputIntoView, setInputFocused } = useWizardScroll();
  const [focused, setFocused] = useState(false);
  const [fieldY, setFieldY] = useState<number | undefined>(undefined);

  useEffect(() => {
    return () => setInputFocused(false);
  }, [setInputFocused]);

  return (
    <View style={styles.field} onLayout={(e) => setFieldY(e.nativeEvent.layout.y)}>
      <Text
        style={[
          styles.label,
          {
            fontSize: chrome.labelSize,
            letterSpacing: chrome.labelLetter,
            marginBottom: chrome.labelMarginBottom,
          },
        ]}
      >
        {label}
      </Text>
      <TextInput
        value={value}
        onChangeText={onChangeText}
        editable={editable}
        maxLength={maxLength}
        placeholder={placeholder}
        placeholderTextColor={colors.muted}
        selectionColor={colors.forest}
        cursorColor={colors.forest}
        multiline={multiline}
        textAlignVertical={multiline ? 'top' : 'center'}
        autoCapitalize={autoCapitalize}
        keyboardType={keyboardType}
        autoCorrect={autoCorrect}
        returnKeyType={multiline ? 'default' : returnKeyType}
        accessibilityLabel={accessibilityLabel ?? label}
        onFocus={() => {
          setFocused(true);
          setInputFocused(true);
          scrollFocusedInputIntoView(fieldY);
        }}
        onBlur={() => {
          setFocused(false);
          setInputFocused(false);
        }}
        style={[
          styles.input,
          focused && styles.inputFocused,
          error ? styles.inputError : null,
          {
            borderRadius: chrome.inputRadius,
            paddingHorizontal: chrome.inputPadH,
            paddingTop: chrome.inputPadV,
            paddingBottom: chrome.inputPadV,
            fontSize: chrome.inputSize,
            lineHeight: chrome.inputLineHeight,
            minHeight: minHeight ?? (multiline ? 116 : chrome.inputHeight),
          },
        ]}
      />
      <FieldErrorText message={error} />
      {!error && helperText ? (
        <Text
          style={[
            styles.helper,
            {
              fontSize: chrome.helperSize,
              lineHeight: chrome.helperLineHeight,
              marginTop: chrome.helperMarginTop,
            },
          ]}
        >
          {helperText}
        </Text>
      ) : null}
    </View>
  );
}

export const RequestFormField = memo(RequestFormFieldComponent);

const styles = StyleSheet.create({
  field: {
    width: '100%',
  },
  label: {
    fontFamily: fontFamily.manrope.medium,
    color: colors.fieldLabel,
    textTransform: 'uppercase',
  },
  input: {
    width: '100%',
    backgroundColor: '#FAF9F6',
    borderWidth: 1,
    borderColor: colors.border,
    fontFamily: fontFamily.manrope.medium,
    color: colors.forest,
    includeFontPadding: false,
  },
  inputFocused: {
    borderColor: colors.forest,
    borderWidth: 1.5,
    backgroundColor: '#FFFFFF',
  },
  inputError: {
    borderColor: '#B42318',
  },
  helper: {
    fontFamily: fontFamily.manrope.regular,
    color: colors.muted,
  },
});
