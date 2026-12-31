/**
 * One issue / expiry control for passport and visa uploads.
 * Calendar days scale to screen width; picking follows document date rules.
 */
import Feather from '@expo/vector-icons/Feather';
import {
  addDays,
  addMonths,
  endOfMonth,
  format,
  isAfter,
  isBefore,
  isSameDay,
  isSameMonth,
  isValid,
  startOfDay,
  startOfMonth,
  startOfWeek,
  subMonths,
} from 'date-fns';
import { memo, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import {
  clampExpiryForIssue,
  earliestExpiryDate,
  earliestIssueDate,
  isTravelDocExpired,
  latestExpiryDate,
  latestIssueDate,
  todayDate,
  type TravelDocKind,
} from '@/features/profile/travellers/documents/travelDocDates';
import { FieldErrorText } from '@/features/requests/components/FieldErrorText';
import { requestFormFieldChrome } from '@/features/requests/shared/requestFormFieldChrome';
import { SheetModal } from '@/features/requests/wizard/sheets/SheetModal';
import { colors } from '@/ui/tokens/colors';
import { fontFamily } from '@/ui/tokens/typography';

type TravelDocDatesFieldProps = {
  kind: TravelDocKind;
  issueDate: Date | null;
  expiryDate: Date | null;
  onChange: (next: { issueDate: Date | null; expiryDate: Date | null }) => void;
  issueError?: string | null;
  expiryError?: string | null;
};

type PickStep = 'issue' | 'expiry';

function formatDay(value: Date | null): string {
  if (!value || !isValid(value)) return '';
  return format(value, 'd MMM yyyy');
}

function calendarLayout(width: number) {
  const padH = width < 360 ? 12 : 16;
  const usable = Math.max(252, width - padH * 2);
  const daySize = Math.max(36, Math.floor(usable / 7));
  return {
    padH,
    daySize,
    dayFont: daySize < 40 ? 13 : 15,
    compact: width < 360,
    heightRatio: width < 360 ? 0.94 : 0.9,
  };
}

function monthHasSelectableDay(month: Date, min: Date, max: Date): boolean {
  const start = startOfMonth(month);
  const end = endOfMonth(month);
  return !isAfter(start, max) && !isBefore(end, min);
}

function TravelDocDatesFieldComponent({
  kind,
  issueDate,
  expiryDate,
  onChange,
  issueError,
  expiryError,
}: TravelDocDatesFieldProps) {
  const { width } = useWindowDimensions();
  const chrome = useMemo(() => requestFormFieldChrome(width), [width]);
  const layout = useMemo(() => calendarLayout(width), [width]);
  const compact = width < 360;

  const [open, setOpen] = useState(false);
  const [step, setStep] = useState<PickStep>('issue');
  const [draftIssue, setDraftIssue] = useState<Date | null>(issueDate);
  const [draftExpiry, setDraftExpiry] = useState<Date | null>(expiryDate);
  const [visibleMonth, setVisibleMonth] = useState(() => startOfMonth(todayDate()));
  const [yearOpen, setYearOpen] = useState(false);

  const today = todayDate();
  const error = issueError || expiryError || null;
  const expired = isTravelDocExpired(expiryDate);

  const bounds = useMemo(() => {
    if (step === 'issue') {
      return { min: earliestIssueDate(), max: latestIssueDate() };
    }
    if (!draftIssue) {
      return { min: earliestIssueDate(), max: latestIssueDate() };
    }
    return { min: earliestExpiryDate(draftIssue), max: latestExpiryDate(kind, draftIssue) };
  }, [draftIssue, kind, step]);

  const years = useMemo(() => {
    const list: number[] = [];
    for (let year = bounds.max.getFullYear(); year >= bounds.min.getFullYear(); year -= 1) {
      list.push(year);
    }
    return list;
  }, [bounds.max, bounds.min]);

  const weeks = useMemo(() => {
    const start = startOfWeek(startOfMonth(visibleMonth), { weekStartsOn: 1 });
    const end = endOfMonth(visibleMonth);
    const days: Date[] = [];
    let cursor = start;
    while (cursor <= end || days.length % 7 !== 0) {
      days.push(cursor);
      cursor = addDays(cursor, 1);
      if (days.length > 42) break;
    }
    const rows: Date[][] = [];
    for (let i = 0; i < days.length; i += 7) rows.push(days.slice(i, i + 7));
    return rows;
  }, [visibleMonth]);

  const canGoPrev = monthHasSelectableDay(subMonths(visibleMonth, 1), bounds.min, bounds.max);
  const canGoNext = monthHasSelectableDay(addMonths(visibleMonth, 1), bounds.min, bounds.max);

  function openPicker(nextStep: PickStep) {
    const nextIssue = issueDate ? startOfDay(issueDate) : null;
    const nextExpiry = expiryDate ? startOfDay(expiryDate) : null;
    setDraftIssue(nextIssue);
    setDraftExpiry(nextExpiry);
    const resolvedStep = nextStep === 'expiry' && !nextIssue ? 'issue' : nextStep;
    setStep(resolvedStep);
    if (resolvedStep === 'expiry' && nextIssue) {
      const focus =
        nextExpiry ?? (isAfter(today, nextIssue) ? today : earliestExpiryDate(nextIssue));
      setVisibleMonth(startOfMonth(focus));
    } else {
      setVisibleMonth(startOfMonth(nextIssue ?? today));
    }
    setYearOpen(false);
    setOpen(true);
  }

  function selectDay(day: Date) {
    const selected = startOfDay(day);
    if (step === 'issue') {
      const nextExpiry = clampExpiryForIssue(kind, selected, draftExpiry);
      setDraftIssue(selected);
      setDraftExpiry(nextExpiry);
      setStep('expiry');
      const focus = nextExpiry ?? (isAfter(today, selected) ? today : earliestExpiryDate(selected));
      setVisibleMonth(startOfMonth(focus));
      return;
    }
    setDraftExpiry(selected);
  }

  function applyDates() {
    if (!draftIssue || !draftExpiry) return;
    onChange({ issueDate: draftIssue, expiryDate: draftExpiry });
    setOpen(false);
  }

  const applyLabel = !draftIssue
    ? 'Select issue date'
    : !draftExpiry
      ? 'Select expiry date'
      : 'Apply dates';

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
        Validity
      </Text>

      <View
        style={[
          styles.card,
          error ? styles.cardError : null,
          { borderRadius: chrome.inputRadius, minHeight: chrome.inputHeight + 18 },
        ]}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={
            issueDate ? `Issue date ${formatDay(issueDate)}` : 'Select issue date'
          }
          onPress={() => openPicker('issue')}
          style={styles.colPressable}
        >
          <View style={styles.col}>
            <Text style={styles.colLabel}>Issue date</Text>
            <View style={styles.valueRow}>
              <Feather name="calendar" size={15} color={colors.forest} />
              <Text
                style={[
                  styles.colValue,
                  compact && styles.colValueCompact,
                  !issueDate && styles.placeholder,
                ]}
                numberOfLines={1}
              >
                {formatDay(issueDate) || 'Select'}
              </Text>
            </View>
          </View>
        </Pressable>

        <View style={styles.divider} />

        <Pressable
          accessibilityRole="button"
          accessibilityLabel={
            expiryDate ? `Expiry date ${formatDay(expiryDate)}` : 'Select expiry date'
          }
          onPress={() => openPicker(issueDate ? 'expiry' : 'issue')}
          style={styles.colPressable}
        >
          <View style={[styles.col, styles.colEnd]}>
            <Text style={styles.colLabel}>Expiry date</Text>
            <View style={styles.valueRow}>
              <Feather name="calendar" size={15} color={colors.forest} />
              <Text
                style={[
                  styles.colValue,
                  compact && styles.colValueCompact,
                  !expiryDate && styles.placeholder,
                ]}
                numberOfLines={1}
              >
                {formatDay(expiryDate) || 'Select'}
              </Text>
            </View>
          </View>
        </Pressable>
      </View>

      <FieldErrorText message={error} />
      {!error && expired ? (
        <Text style={styles.helper}>
          This document has already expired. You can still save it for records.
        </Text>
      ) : null}
      {!error && !expired && issueDate && expiryDate ? (
        <Text style={styles.helper}>
          Valid {formatDay(issueDate)} to {formatDay(expiryDate)}
        </Text>
      ) : null}

      <SheetModal
        visible={open}
        onClose={() => setOpen(false)}
        title={kind === 'passport' ? 'Passport dates' : 'Visa dates'}
        leftAction={{ label: 'Close', onPress: () => setOpen(false) }}
        rightAction={{
          label: 'Clear',
          onPress: () => {
            setDraftIssue(null);
            setDraftExpiry(null);
            setStep('issue');
            setVisibleMonth(startOfMonth(today));
            setYearOpen(false);
          },
        }}
        heightRatio={layout.heightRatio}
        fillHeight
        contentStyle={[styles.sheetBody, { paddingHorizontal: layout.padH }]}
        footer={
          <View style={[styles.footer, { paddingHorizontal: layout.padH }]}>
            <Pressable
              accessibilityRole="button"
              disabled={!draftIssue || !draftExpiry}
              onPress={applyDates}
              style={styles.applyPressable}
            >
              <View
                style={[styles.applyBtn, (!draftIssue || !draftExpiry) && styles.applyDisabled]}
              >
                <Text style={styles.applyLabel}>{applyLabel}</Text>
              </View>
            </Pressable>
          </View>
        }
      >
        <View style={styles.stepRow}>
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ selected: step === 'issue' }}
            onPress={() => {
              setStep('issue');
              setYearOpen(false);
              setVisibleMonth(startOfMonth(draftIssue ?? today));
            }}
            style={styles.stepPressable}
          >
            <View style={[styles.step, step === 'issue' && styles.stepActive]}>
              <Text style={styles.stepLabel}>Issue</Text>
              <Text style={styles.stepValue} numberOfLines={1}>
                {formatDay(draftIssue) || 'Select date'}
              </Text>
            </View>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ selected: step === 'expiry', disabled: !draftIssue }}
            disabled={!draftIssue}
            onPress={() => {
              if (!draftIssue) return;
              setStep('expiry');
              setYearOpen(false);
              const focus =
                draftExpiry ??
                (isAfter(today, draftIssue) ? today : earliestExpiryDate(draftIssue));
              setVisibleMonth(startOfMonth(focus));
            }}
            style={styles.stepPressable}
          >
            <View
              style={[
                styles.step,
                step === 'expiry' && styles.stepActive,
                !draftIssue && styles.stepDisabled,
              ]}
            >
              <Text style={styles.stepLabel}>Expiry</Text>
              <Text style={styles.stepValue} numberOfLines={1}>
                {formatDay(draftExpiry) || 'Select date'}
              </Text>
            </View>
          </Pressable>
        </View>

        <View style={styles.monthNav}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Previous month"
            disabled={!canGoPrev}
            onPress={() => setVisibleMonth((prev) => subMonths(prev, 1))}
            style={styles.navPressable}
          >
            <View style={[styles.navBtn, !canGoPrev && styles.navDisabled]}>
              <Feather name="chevron-left" size={20} color={colors.forest} />
            </View>
          </Pressable>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Choose month and year"
            onPress={() => setYearOpen((prev) => !prev)}
            style={styles.monthTitlePressable}
          >
            <Text style={styles.monthTitle}>{format(visibleMonth, 'MMMM yyyy')}</Text>
          </Pressable>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Next month"
            disabled={!canGoNext}
            onPress={() => setVisibleMonth((prev) => addMonths(prev, 1))}
            style={styles.navPressable}
          >
            <View style={[styles.navBtn, !canGoNext && styles.navDisabled]}>
              <Feather name="chevron-right" size={20} color={colors.forest} />
            </View>
          </Pressable>
        </View>

        {yearOpen ? (
          <ScrollView style={styles.yearList} keyboardShouldPersistTaps="handled">
            {years.map((year) => {
              const selected = year === visibleMonth.getFullYear();
              return (
                <Pressable
                  key={year}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                  onPress={() => {
                    const next = startOfMonth(new Date(year, visibleMonth.getMonth(), 1));
                    const clamped = isBefore(endOfMonth(next), bounds.min)
                      ? startOfMonth(bounds.min)
                      : isAfter(next, bounds.max)
                        ? startOfMonth(bounds.max)
                        : next;
                    setVisibleMonth(clamped);
                    setYearOpen(false);
                  }}
                  style={styles.yearPressable}
                >
                  <View style={[styles.yearOption, selected && styles.yearOptionSelected]}>
                    <Text style={[styles.yearLabel, selected && styles.yearLabelSelected]}>
                      {year}
                    </Text>
                  </View>
                </Pressable>
              );
            })}
          </ScrollView>
        ) : (
          <>
            <View style={styles.dowRow}>
              {(layout.compact
                ? ['M', 'T', 'W', 'T', 'F', 'S', 'S']
                : ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
              ).map((label, index) => (
                <Text key={`${label}-${index}`} style={[styles.dow, { width: layout.daySize }]}>
                  {label}
                </Text>
              ))}
            </View>
            <View style={styles.monthBlock}>
              {weeks.map((week, weekIndex) => (
                <View key={weekIndex} style={styles.weekRow}>
                  {week.map((day) => {
                    const dayStart = startOfDay(day);
                    const inMonth = isSameMonth(day, visibleMonth);
                    const disabled =
                      !inMonth || isBefore(dayStart, bounds.min) || isAfter(dayStart, bounds.max);
                    const selected =
                      (step === 'issue' && draftIssue && isSameDay(dayStart, draftIssue)) ||
                      (step === 'expiry' && draftExpiry && isSameDay(dayStart, draftExpiry));
                    const isIssueMark = Boolean(draftIssue && isSameDay(dayStart, draftIssue));
                    const isExpiryMark = Boolean(draftExpiry && isSameDay(dayStart, draftExpiry));

                    return (
                      <Pressable
                        key={`${day.getFullYear()}-${day.getMonth()}-${day.getDate()}`}
                        disabled={disabled}
                        onPress={() => selectDay(dayStart)}
                        accessibilityRole="button"
                        accessibilityState={{ disabled, selected: Boolean(selected) }}
                        style={styles.dayPressable}
                      >
                        <View
                          style={[
                            styles.dayCell,
                            {
                              width: layout.daySize,
                              height: layout.daySize,
                              borderRadius: layout.daySize / 2,
                            },
                            (isIssueMark || isExpiryMark) && !selected && styles.dayMarked,
                            selected && styles.daySelected,
                            !inMonth && styles.dayOutside,
                          ]}
                        >
                          <Text
                            style={[
                              styles.dayText,
                              { fontSize: layout.dayFont },
                              disabled && styles.dayMuted,
                              selected && styles.daySelectedText,
                            ]}
                          >
                            {format(day, 'd')}
                          </Text>
                        </View>
                      </Pressable>
                    );
                  })}
                </View>
              ))}
            </View>
            <Text style={styles.sheetHint}>
              {step === 'issue'
                ? 'Issue date must be today or earlier.'
                : kind === 'passport'
                  ? 'Expiry must be after issue, and within 10 years.'
                  : 'Expiry must be after issue, and within 15 years.'}
            </Text>
          </>
        )}
      </SheetModal>
    </View>
  );
}

export const TravelDocDatesField = memo(TravelDocDatesFieldComponent);

const styles = StyleSheet.create({
  field: {
    width: '100%',
  },
  label: {
    fontFamily: fontFamily.manrope.medium,
    textTransform: 'uppercase',
    color: colors.fieldLabel,
  },
  card: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'stretch',
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: '#FFFFFF',
    overflow: 'hidden',
  },
  cardError: {
    borderColor: '#B42318',
  },
  colPressable: {
    flex: 1,
    minWidth: 0,
  },
  col: {
    flex: 1,
    paddingHorizontal: 12,
    paddingVertical: 10,
    gap: 4,
    justifyContent: 'center',
  },
  colEnd: {
    alignItems: 'flex-end',
  },
  colLabel: {
    fontFamily: fontFamily.manrope.medium,
    fontSize: 10,
    letterSpacing: 0.6,
    textTransform: 'uppercase',
    color: colors.muted,
  },
  valueRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    maxWidth: '100%',
  },
  colValue: {
    flexShrink: 1,
    fontFamily: fontFamily.manrope.semibold,
    fontSize: 14,
    lineHeight: 18,
    color: colors.forest,
  },
  colValueCompact: {
    fontSize: 13,
  },
  placeholder: {
    fontFamily: fontFamily.manrope.regular,
    color: '#B5B1A8',
  },
  divider: {
    width: StyleSheet.hairlineWidth,
    backgroundColor: colors.border,
    marginVertical: 10,
  },
  helper: {
    marginTop: 6,
    fontFamily: fontFamily.manrope.regular,
    fontSize: 12,
    lineHeight: 16,
    color: colors.muted,
  },
  sheetBody: {
    flex: 1,
    minHeight: 0,
    paddingTop: 2,
  },
  stepRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 12,
  },
  stepPressable: {
    flex: 1,
    minWidth: 0,
  },
  step: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 8,
    backgroundColor: '#FBFAF8',
    gap: 2,
  },
  stepActive: {
    borderColor: colors.forest,
    backgroundColor: '#F4F7F1',
  },
  stepDisabled: {
    opacity: 0.45,
  },
  stepLabel: {
    fontFamily: fontFamily.manrope.medium,
    fontSize: 10,
    letterSpacing: 0.6,
    textTransform: 'uppercase',
    color: colors.muted,
  },
  stepValue: {
    fontFamily: fontFamily.manrope.semibold,
    fontSize: 13,
    color: colors.forest,
  },
  monthNav: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  navPressable: {
    width: 44,
    height: 44,
  },
  navBtn: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  navDisabled: {
    opacity: 0.3,
  },
  monthTitlePressable: {
    flex: 1,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  monthTitle: {
    fontFamily: fontFamily.manrope.semibold,
    fontSize: 16,
    color: colors.forest,
  },
  yearList: {
    flex: 1,
    minHeight: 0,
  },
  yearPressable: {
    width: '100%',
  },
  yearOption: {
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  yearOptionSelected: {
    backgroundColor: '#F4F7F1',
  },
  yearLabel: {
    fontFamily: fontFamily.manrope.medium,
    fontSize: 15,
    color: colors.forest,
  },
  yearLabelSelected: {
    color: colors.accent,
  },
  dowRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingBottom: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  dow: {
    textAlign: 'center',
    fontFamily: fontFamily.manrope.medium,
    fontSize: 12,
    color: colors.muted,
  },
  monthBlock: {
    paddingTop: 8,
    gap: 4,
  },
  weekRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  dayPressable: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  dayCell: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  dayMarked: {
    backgroundColor: '#EAE3D5',
  },
  daySelected: {
    backgroundColor: colors.forest,
  },
  dayOutside: {
    opacity: 0.25,
  },
  dayText: {
    fontFamily: fontFamily.manrope.medium,
    color: colors.forest,
  },
  dayMuted: {
    color: colors.muted,
  },
  daySelectedText: {
    color: colors.sand,
    fontFamily: fontFamily.manrope.semibold,
  },
  sheetHint: {
    marginTop: 12,
    fontFamily: fontFamily.manrope.regular,
    fontSize: 12,
    lineHeight: 16,
    color: colors.muted,
  },
  footer: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
    paddingTop: 12,
  },
  applyPressable: {
    width: '100%',
  },
  applyBtn: {
    minHeight: 52,
    borderRadius: 14,
    backgroundColor: colors.forest,
    alignItems: 'center',
    justifyContent: 'center',
  },
  applyDisabled: {
    opacity: 0.4,
  },
  applyLabel: {
    fontFamily: fontFamily.manrope.semibold,
    fontSize: 16,
    color: colors.sand,
  },
});
