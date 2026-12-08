/**
 * Labeled date field.
 *
 * - `native` (default): system date picker (request forms).
 * - `dayMonthYear`: Day / Month / Year selectors (birth dates).
 */
import DateTimePicker, { type DateTimePickerEvent } from '@react-native-community/datetimepicker';
import { format, getDaysInMonth, isValid } from 'date-fns';
import { memo, useMemo, useState } from 'react';
import {
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';

import { FieldErrorText } from '@/features/requests/components/FieldErrorText';
import { requestFormFieldChrome } from '@/features/requests/shared/requestFormFieldChrome';
import { colors } from '@/ui/tokens/colors';
import { fontFamily } from '@/ui/tokens/typography';

type DateFieldPickerProps = {
  label: string;
  value: Date | null;
  onChange: (next: Date | null) => void;
  placeholder: string;
  minimumDate?: Date;
  maximumDate?: Date;
  /**
   * `native` — system calendar/spinner.
   * `dayMonthYear` — separate Day, Month, Year controls (best for DOB).
   */
  variant?: 'native' | 'dayMonthYear';
  accessibilityLabel?: string;
  error?: string | null;
};

const MONTH_OPTIONS = [
  { value: 0, label: 'Jan' },
  { value: 1, label: 'Feb' },
  { value: 2, label: 'Mar' },
  { value: 3, label: 'Apr' },
  { value: 4, label: 'May' },
  { value: 5, label: 'Jun' },
  { value: 6, label: 'Jul' },
  { value: 7, label: 'Aug' },
  { value: 8, label: 'Sep' },
  { value: 9, label: 'Oct' },
  { value: 10, label: 'Nov' },
  { value: 11, label: 'Dec' },
] as const;

function formatValue(value: Date | null): string {
  if (!value || !isValid(value)) return '';
  return format(value, 'd MMM yyyy');
}

function clampDay(year: number, month: number, day: number): number {
  const max = getDaysInMonth(new Date(year, month, 1));
  return Math.min(Math.max(1, day), max);
}

function buildDate(year: number, month: number, day: number): Date {
  return new Date(year, month, clampDay(year, month, day), 12, 0, 0, 0);
}

function yearRange(minimumDate?: Date, maximumDate?: Date): number[] {
  const maxYear = maximumDate?.getFullYear() ?? new Date().getFullYear();
  const minYear = minimumDate?.getFullYear() ?? maxYear - 120;
  const years: number[] = [];
  for (let y = maxYear; y >= minYear; y -= 1) {
    years.push(y);
  }
  return years;
}

type PartKey = 'day' | 'month' | 'year';

function DayMonthYearPicker({
  label,
  value,
  onChange,
  placeholder,
  minimumDate,
  maximumDate,
  accessibilityLabel,
  error,
}: Omit<DateFieldPickerProps, 'variant'>) {
  const { width } = useWindowDimensions();
  const chrome = useMemo(() => requestFormFieldChrome(width), [width]);
  const [openPart, setOpenPart] = useState<PartKey | null>(null);

  const years = useMemo(() => yearRange(minimumDate, maximumDate), [minimumDate, maximumDate]);
  const selectedYear = value && isValid(value) ? value.getFullYear() : null;
  const selectedMonth = value && isValid(value) ? value.getMonth() : null;
  const selectedDay = value && isValid(value) ? value.getDate() : null;

  const dayCount =
    selectedYear != null && selectedMonth != null
      ? getDaysInMonth(new Date(selectedYear, selectedMonth, 1))
      : 31;
  const days = Array.from({ length: dayCount }, (_, i) => i + 1);

  const display = formatValue(value);

  function ensureParts(): { year: number; month: number; day: number } {
    const fallback = maximumDate && isValid(maximumDate) ? maximumDate : new Date();
    return {
      year: selectedYear ?? fallback.getFullYear() - 30,
      month: selectedMonth ?? 0,
      day: selectedDay ?? 1,
    };
  }

  function commit(nextYear: number, nextMonth: number, nextDay: number) {
    const next = buildDate(nextYear, nextMonth, nextDay);
    if (minimumDate && next.getTime() < minimumDate.getTime()) return;
    if (maximumDate && next.getTime() > maximumDate.getTime()) return;
    onChange(next);
  }

  function onSelectYear(year: number) {
    const parts = ensureParts();
    commit(year, parts.month, parts.day);
    setOpenPart(null);
  }

  function onSelectMonth(month: number) {
    const parts = ensureParts();
    commit(parts.year, month, parts.day);
    setOpenPart(null);
  }

  function onSelectDay(day: number) {
    const parts = ensureParts();
    commit(parts.year, parts.month, day);
    setOpenPart(null);
  }

  const partChrome = {
    minHeight: chrome.inputHeight,
    borderRadius: chrome.inputRadius,
    paddingHorizontal: Math.max(10, chrome.inputPadH - 4),
  };

  return (
    <View style={styles.field}>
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

      <View style={styles.partsRow}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${accessibilityLabel ?? label} day`}
          onPress={() => setOpenPart((prev) => (prev === 'day' ? null : 'day'))}
          style={[styles.partInput, styles.partDay, error ? styles.inputError : null, partChrome]}
        >
          <Text
            style={[
              selectedDay != null ? styles.value : styles.placeholder,
              { fontSize: chrome.inputSize, lineHeight: chrome.inputLineHeight },
            ]}
          >
            {selectedDay != null ? String(selectedDay).padStart(2, '0') : 'Day'}
          </Text>
        </Pressable>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${accessibilityLabel ?? label} month`}
          onPress={() => setOpenPart((prev) => (prev === 'month' ? null : 'month'))}
          style={[styles.partInput, styles.partMonth, error ? styles.inputError : null, partChrome]}
        >
          <Text
            style={[
              selectedMonth != null ? styles.value : styles.placeholder,
              { fontSize: chrome.inputSize, lineHeight: chrome.inputLineHeight },
            ]}
          >
            {selectedMonth != null ? MONTH_OPTIONS[selectedMonth]?.label : 'Month'}
          </Text>
        </Pressable>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${accessibilityLabel ?? label} year`}
          onPress={() => setOpenPart((prev) => (prev === 'year' ? null : 'year'))}
          style={[styles.partInput, styles.partYear, error ? styles.inputError : null, partChrome]}
        >
          <Text
            style={[
              selectedYear != null ? styles.value : styles.placeholder,
              { fontSize: chrome.inputSize, lineHeight: chrome.inputLineHeight },
            ]}
          >
            {selectedYear != null ? String(selectedYear) : 'Year'}
          </Text>
        </Pressable>
      </View>

      {!error && display ? (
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
          {display}
        </Text>
      ) : null}

      <FieldErrorText message={error} />

      {openPart === 'day' ? (
        <View style={styles.dropdown}>
          <View style={styles.dropdownGrid}>
            {days.map((day) => {
              const selected = day === selectedDay;
              return (
                <Pressable
                  key={day}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                  onPress={() => onSelectDay(day)}
                  style={[styles.gridOption, selected && styles.gridOptionSelected]}
                >
                  <Text
                    style={[styles.gridOptionLabel, selected && styles.gridOptionLabelSelected]}
                  >
                    {String(day).padStart(2, '0')}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>
      ) : null}

      {openPart === 'month' ? (
        <View style={styles.dropdown}>
          <View style={styles.dropdownGrid}>
            {MONTH_OPTIONS.map((month) => {
              const selected = month.value === selectedMonth;
              return (
                <Pressable
                  key={month.value}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                  onPress={() => onSelectMonth(month.value)}
                  style={[
                    styles.gridOption,
                    styles.monthOption,
                    selected && styles.gridOptionSelected,
                  ]}
                >
                  <Text
                    style={[styles.gridOptionLabel, selected && styles.gridOptionLabelSelected]}
                  >
                    {month.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>
      ) : null}

      {openPart === 'year' ? (
        <View style={styles.dropdown}>
          <ScrollView
            style={styles.yearDropdown}
            nestedScrollEnabled
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator
          >
            {years.map((year) => {
              const selected = year === selectedYear;
              return (
                <Pressable
                  key={year}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                  onPress={() => onSelectYear(year)}
                  style={[styles.yearOption, selected && styles.gridOptionSelected]}
                >
                  <Text
                    style={[styles.gridOptionLabel, selected && styles.gridOptionLabelSelected]}
                  >
                    {year}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>
        </View>
      ) : null}

      {!display && !error && placeholder ? (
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
          {placeholder}
        </Text>
      ) : null}
    </View>
  );
}

function NativeDateFieldPicker({
  label,
  value,
  onChange,
  placeholder,
  minimumDate,
  maximumDate,
  accessibilityLabel,
  error,
}: Omit<DateFieldPickerProps, 'variant'>) {
  const { width } = useWindowDimensions();
  const chrome = useMemo(() => requestFormFieldChrome(width), [width]);
  const [open, setOpen] = useState(false);
  const display = formatValue(value);
  const pickerFallback = maximumDate || minimumDate || new Date();

  function onPickerChange(event: DateTimePickerEvent, selected?: Date) {
    if (Platform.OS === 'android') {
      setOpen(false);
    }
    if (event.type === 'dismissed') {
      return;
    }
    if (selected) {
      onChange(selected);
    }
  }

  return (
    <View style={styles.field}>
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
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel ?? label}
        onPress={() => setOpen(true)}
        style={[
          styles.input,
          error ? styles.inputError : null,
          {
            minHeight: chrome.inputHeight,
            borderRadius: chrome.inputRadius,
            paddingHorizontal: chrome.inputPadH,
          },
        ]}
      >
        <Text
          style={[
            display ? styles.value : styles.placeholder,
            { fontSize: chrome.inputSize, lineHeight: chrome.inputLineHeight },
          ]}
        >
          {display || placeholder}
        </Text>
      </Pressable>
      <FieldErrorText message={error} />
      {open ? (
        <DateTimePicker
          value={value && isValid(value) ? value : pickerFallback}
          mode="date"
          display={Platform.OS === 'ios' ? 'spinner' : 'default'}
          minimumDate={minimumDate}
          maximumDate={maximumDate}
          onChange={onPickerChange}
        />
      ) : null}
      {Platform.OS === 'ios' && open ? (
        <Pressable onPress={() => setOpen(false)} style={styles.done}>
          <Text style={styles.doneLabel}>Done</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

function DateFieldPickerComponent({ variant = 'native', ...props }: DateFieldPickerProps) {
  if (variant === 'dayMonthYear') {
    return <DayMonthYearPicker {...props} />;
  }
  return <NativeDateFieldPicker {...props} />;
}

export const DateFieldPicker = memo(DateFieldPickerComponent);

const styles = StyleSheet.create({
  field: {
    width: '100%',
  },
  label: {
    fontFamily: fontFamily.manrope.medium,
    textTransform: 'uppercase',
    color: colors.fieldLabel,
  },
  input: {
    width: '100%',
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: '#FFFFFF',
    justifyContent: 'center',
  },
  partsRow: {
    flexDirection: 'row',
    gap: 8,
    width: '100%',
  },
  partInput: {
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: '#FFFFFF',
    justifyContent: 'center',
  },
  partDay: {
    flex: 0.85,
  },
  partMonth: {
    flex: 1.15,
  },
  partYear: {
    flex: 1.1,
  },
  inputError: {
    borderColor: '#B42318',
  },
  value: {
    fontFamily: fontFamily.manrope.regular,
    color: colors.forest,
  },
  placeholder: {
    fontFamily: fontFamily.manrope.regular,
    color: '#B5B1A8',
  },
  helper: {
    fontFamily: fontFamily.manrope.regular,
    color: colors.muted,
  },
  dropdown: {
    marginTop: 8,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 14,
    backgroundColor: '#FFFFFF',
    overflow: 'hidden',
  },
  dropdownGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    padding: 8,
    gap: 6,
  },
  gridOption: {
    width: '14.5%',
    minHeight: 36,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.card,
  },
  monthOption: {
    width: '23%',
  },
  gridOptionSelected: {
    backgroundColor: colors.forest,
  },
  gridOptionLabel: {
    fontFamily: fontFamily.manrope.medium,
    fontSize: 13,
    lineHeight: 16,
    color: colors.forest,
  },
  gridOptionLabelSelected: {
    color: colors.sand,
  },
  yearDropdown: {
    maxHeight: 220,
  },
  yearOption: {
    minHeight: 40,
    paddingHorizontal: 14,
    justifyContent: 'center',
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  done: {
    alignSelf: 'flex-end',
    paddingVertical: 8,
    paddingHorizontal: 4,
  },
  doneLabel: {
    fontFamily: fontFamily.manrope.semibold,
    fontSize: 14,
    color: colors.accent,
  },
});
