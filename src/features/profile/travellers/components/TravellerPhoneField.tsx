/**
 * Contact-row phone field: country code + national number on one line.
 */
import Feather from '@expo/vector-icons/Feather';
import { memo, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, useWindowDimensions, View } from 'react-native';

import { FieldErrorText } from '@/features/requests/components/FieldErrorText';
import type { InventoryOption } from '@/features/requests/data/requestInventory';
import { requestFormFieldChrome } from '@/features/requests/shared/requestFormFieldChrome';
import { useWizardScroll } from '@/features/requests/wizard/WizardScrollContext';
import { colors } from '@/ui/tokens/colors';
import { fontFamily } from '@/ui/tokens/typography';

type TravellerPhoneFieldProps = {
  countryCode: string;
  onChangeCountryCode: (next: string) => void;
  phone: string;
  onChangePhone: (next: string) => void;
  options: readonly InventoryOption[];
  error?: string | null;
  helperText?: string;
  editable?: boolean;
};

function TravellerPhoneFieldComponent({
  countryCode,
  onChangeCountryCode,
  phone,
  onChangePhone,
  options,
  error,
  helperText,
  editable = true,
}: TravellerPhoneFieldProps) {
  const { width } = useWindowDimensions();
  const chrome = useMemo(() => requestFormFieldChrome(width), [width]);
  const { scrollFocusedInputIntoView, setInputFocused } = useWizardScroll();
  const [open, setOpen] = useState(false);
  const [focused, setFocused] = useState(false);
  const [fieldY, setFieldY] = useState<number | undefined>(undefined);

  const selected = options.find((option) => option.id === countryCode);
  const codeLabel = selected?.id || countryCode || '+91';
  const codeWidth = width < 360 ? 88 : 98;
  const hasError = Boolean(error?.trim());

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
        Mobile
      </Text>

      <View style={styles.row}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Country code ${selected?.label || codeLabel}`}
          accessibilityState={{ expanded: open, disabled: !editable }}
          disabled={!editable}
          onPress={() => setOpen((prev) => !prev)}
          style={styles.codePressable}
        >
          <View
            style={[
              styles.codeButton,
              hasError ? styles.inputError : null,
              open ? styles.inputFocused : null,
              {
                width: codeWidth,
                minHeight: chrome.inputHeight,
                borderRadius: chrome.inputRadius,
                paddingHorizontal: width < 360 ? 10 : 12,
              },
            ]}
          >
            <Text
              style={[
                styles.codeText,
                { fontSize: chrome.inputSize, lineHeight: chrome.inputLineHeight },
              ]}
              numberOfLines={1}
            >
              {codeLabel}
            </Text>
            <Feather name={open ? 'chevron-up' : 'chevron-down'} size={16} color={colors.forest} />
          </View>
        </Pressable>

        <TextInput
          value={phone}
          onChangeText={onChangePhone}
          editable={editable}
          placeholder="National number"
          placeholderTextColor={colors.muted}
          selectionColor={colors.forest}
          cursorColor={colors.forest}
          keyboardType="phone-pad"
          autoCorrect={false}
          autoCapitalize="none"
          textContentType="telephoneNumber"
          autoComplete="tel"
          returnKeyType="done"
          accessibilityLabel="Mobile number"
          onFocus={() => {
            setOpen(false);
            setFocused(true);
            setInputFocused(true);
            scrollFocusedInputIntoView(fieldY);
          }}
          onBlur={() => {
            setFocused(false);
            setInputFocused(false);
          }}
          style={[
            styles.phoneInput,
            focused && styles.inputFocused,
            hasError ? styles.inputError : null,
            {
              borderRadius: chrome.inputRadius,
              paddingHorizontal: chrome.inputPadH,
              paddingTop: chrome.inputPadV,
              paddingBottom: chrome.inputPadV,
              fontSize: chrome.inputSize,
              lineHeight: chrome.inputLineHeight,
              minHeight: chrome.inputHeight,
            },
          ]}
        />
      </View>

      {open ? (
        <View style={styles.dropdown}>
          {options.map((option) => {
            const isSelected = option.id === countryCode;
            return (
              <Pressable
                key={option.id}
                accessibilityRole="button"
                accessibilityState={{ selected: isSelected }}
                accessibilityLabel={option.label}
                onPress={() => {
                  onChangeCountryCode(option.id);
                  setOpen(false);
                }}
                style={styles.optionPressable}
              >
                <View style={[styles.option, isSelected && styles.optionSelected]}>
                  <Text style={[styles.optionLabel, isSelected && styles.optionLabelSelected]}>
                    {option.label}
                  </Text>
                </View>
              </Pressable>
            );
          })}
        </View>
      ) : null}

      <FieldErrorText message={error} />
      {!hasError && helperText ? (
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

export const TravellerPhoneField = memo(TravellerPhoneFieldComponent);

const styles = StyleSheet.create({
  field: {
    width: '100%',
  },
  label: {
    fontFamily: fontFamily.manrope.medium,
    color: colors.fieldLabel,
    textTransform: 'uppercase',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'stretch',
    gap: 8,
  },
  codePressable: {
    flexShrink: 0,
  },
  codeButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 4,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: '#FAF9F6',
  },
  codeText: {
    fontFamily: fontFamily.manrope.medium,
    color: colors.forest,
  },
  phoneInput: {
    flex: 1,
    minWidth: 0,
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
  dropdown: {
    marginTop: 6,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    backgroundColor: '#FFFFFF',
    overflow: 'hidden',
  },
  optionPressable: {
    width: '100%',
  },
  option: {
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  optionSelected: {
    backgroundColor: '#F4F7F1',
  },
  optionLabel: {
    fontFamily: fontFamily.manrope.medium,
    fontSize: 15,
    color: colors.forest,
  },
  optionLabelSelected: {
    color: colors.accent,
  },
  helper: {
    fontFamily: fontFamily.manrope.regular,
    color: colors.muted,
  },
});
