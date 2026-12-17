/**
 * Hotel-style stay date range sheet (Booking.com / Expedia pattern).
 * Tap check-in → tap check-out → Apply. Simple calendar, large day targets.
 */
import {
  addDays,
  addMonths,
  differenceInCalendarDays,
  endOfMonth,
  format,
  isBefore,
  isSameDay,
  isSameMonth,
  isWithinInterval,
  startOfDay,
  startOfMonth,
  startOfWeek,
} from 'date-fns';
import { useEffect, useMemo, useRef, useState, type ElementRef } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import { SheetModal } from '@/features/requests/wizard/sheets/SheetModal';
import { colors } from '@/ui/tokens/colors';
import { fontFamily } from '@/ui/tokens/typography';

type DateRangeSheetProps = {
  visible: boolean;
  checkIn: Date | null;
  checkOut: Date | null;
  onClose: () => void;
  onApply: (checkIn: Date, checkOut: Date | null) => void;
  /** `range` requires start+end; `single` confirms on one date. */
  mode?: 'range' | 'single';
  /** When true in range mode, end date is optional (Done with start only). */
  optionalEnd?: boolean;
  title?: string;
  footerHint?: string | null;
  nightsLabel?: boolean;
  /** How many months ahead to show (including current). */
  monthCount?: number;
};

function nightsBetween(a: Date | null, b: Date | null): number {
  if (!a || !b) return 0;
  return Math.max(0, differenceInCalendarDays(startOfDay(b), startOfDay(a)));
}

function useCalendarLayout(width: number) {
  const narrow = width < 360;
  const padH = narrow ? 12 : 16;
  const usable = Math.max(280, width - padH * 2);
  const daySize = Math.min(48, Math.max(40, Math.floor(usable / 7)));
  return {
    narrow,
    padH,
    daySize,
    dayFont: daySize >= 46 ? 15 : 14,
    heightRatio: narrow ? 0.94 : 0.9,
  };
}

function MonthGrid({
  month,
  today,
  rangeStart,
  rangeEnd,
  daySize,
  dayFont,
  onSelect,
  onLayoutY,
}: {
  month: Date;
  today: Date;
  rangeStart: Date | null;
  rangeEnd: Date | null;
  daySize: number;
  dayFont: number;
  onSelect: (day: Date) => void;
  onLayoutY?: (y: number) => void;
}) {
  const weeks = useMemo(() => {
    const start = startOfWeek(startOfMonth(month), { weekStartsOn: 1 });
    const end = endOfMonth(month);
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
  }, [month]);

  return (
    <View style={styles.monthBlock} onLayout={(e) => onLayoutY?.(e.nativeEvent.layout.y)}>
      <Text style={styles.monthTitle}>{format(month, 'MMMM yyyy')}</Text>
      {weeks.map((week, wi) => (
        <View key={wi} style={styles.weekRow}>
          {week.map((day) => {
            const dayStart = startOfDay(day);
            const inMonth = day.getMonth() === month.getMonth();
            const past = isBefore(dayStart, today);
            const disabled = !inMonth || past;
            const isStart = Boolean(rangeStart && isSameDay(dayStart, rangeStart));
            const isEnd = Boolean(rangeEnd && isSameDay(dayStart, rangeEnd));
            const inRange =
              Boolean(rangeStart && rangeEnd) &&
              isWithinInterval(dayStart, { start: rangeStart as Date, end: rangeEnd as Date }) &&
              !isStart &&
              !isEnd;

            return (
              <Pressable
                key={`${month.getFullYear()}-${month.getMonth()}-${day.getDate()}-${inMonth ? 'in' : 'out'}`}
                disabled={disabled}
                onPress={() => onSelect(dayStart)}
                accessibilityRole="button"
                accessibilityState={{ disabled, selected: isStart || isEnd }}
                style={[
                  styles.dayCell,
                  {
                    width: daySize,
                    height: daySize,
                    borderRadius: daySize / 2,
                  },
                  inRange && styles.dayInRange,
                  (isStart || isEnd) && styles.dayEndpoint,
                  !inMonth && styles.dayOutside,
                ]}
              >
                <Text
                  style={[
                    styles.dayText,
                    { fontSize: dayFont },
                    disabled && styles.dayMuted,
                    (isStart || isEnd) && styles.dayEndpointText,
                  ]}
                >
                  {format(day, 'd')}
                </Text>
              </Pressable>
            );
          })}
        </View>
      ))}
    </View>
  );
}

export function DateRangeSheet({
  visible,
  checkIn,
  checkOut,
  onClose,
  onApply,
  mode = 'range',
  optionalEnd = false,
  title = 'Select dates',
  footerHint = null,
  nightsLabel = true,
  monthCount = 12,
}: DateRangeSheetProps) {
  const { width } = useWindowDimensions();
  const layout = useCalendarLayout(width);
  const today = useMemo(() => startOfDay(new Date()), []);
  const [start, setStart] = useState<Date | null>(checkIn);
  const [end, setEnd] = useState<Date | null>(checkOut);
  const openSyncKey = visible
    ? `open:${checkIn?.getTime() ?? 'x'}:${checkOut?.getTime() ?? 'x'}`
    : 'closed';
  const [syncedKey, setSyncedKey] = useState(openSyncKey);
  const scrollRef = useRef<ElementRef<typeof ScrollView>>(null);
  const monthY = useRef<Record<string, number>>({});

  if (syncedKey !== openSyncKey) {
    setSyncedKey(openSyncKey);
    if (visible) {
      setStart(checkIn ? startOfDay(checkIn) : null);
      setEnd(checkOut ? startOfDay(checkOut) : null);
    }
  }

  const months = useMemo(() => {
    const first = startOfMonth(today);
    const count = Math.min(Math.max(monthCount, 2), 18);
    return Array.from({ length: count }, (_, i) => addMonths(first, i));
  }, [monthCount, today]);

  const nights = nightsBetween(start, end);

  useEffect(() => {
    if (!visible) return;
    const focus = start || checkIn || today;
    const month = months.find((m) => isSameMonth(m, focus));
    if (!month) return;
    const key = `${month.getFullYear()}-${month.getMonth()}`;
    const y = monthY.current[key];
    if (typeof y !== 'number') return;
    requestAnimationFrame(() => {
      scrollRef.current?.scrollTo({ y: Math.max(0, y - 6), animated: false });
    });
  }, [visible, start, checkIn, today, months]);

  function onSelect(day: Date) {
    const d = startOfDay(day);
    if (mode === 'single') {
      setStart(d);
      setEnd(null);
      return;
    }

    // Industry pattern: first tap = check-in; second later tap = check-out;
    // tap again after a full range (or on/before start) = restart check-in.
    if (!start || (start && end) || isBefore(d, start) || isSameDay(d, start)) {
      setStart(d);
      setEnd(null);
      return;
    }
    setEnd(d);
  }

  const canApply =
    mode === 'single' ? Boolean(start) : optionalEnd ? Boolean(start) : Boolean(start && end);

  const handleApply = () => {
    if (mode === 'single' && start) {
      onApply(start, null);
      return;
    }
    if (start && end) {
      onApply(start, end);
      return;
    }
    if (start && optionalEnd) {
      onApply(start, end);
    }
  };

  const applyLabel =
    mode === 'range' && start && !end
      ? 'Select check-out date'
      : nightsLabel && nights > 0
        ? `Apply · ${nights} night${nights === 1 ? '' : 's'}`
        : 'Apply';

  return (
    <SheetModal
      visible={visible}
      onClose={onClose}
      title={title}
      leftAction={{ label: 'Close', onPress: onClose }}
      rightAction={{
        label: 'Clear',
        onPress: () => {
          setStart(null);
          setEnd(null);
        },
      }}
      heightRatio={layout.heightRatio}
      fillHeight
      contentStyle={[styles.sheetBody, { paddingHorizontal: layout.padH }]}
      footer={
        <View style={[styles.footer, { paddingHorizontal: layout.padH }]}>
          {footerHint ? <Text style={styles.footerHint}>{footerHint}</Text> : null}
          <Pressable
            accessibilityRole="button"
            disabled={!canApply}
            onPress={handleApply}
            style={[styles.applyBtn, !canApply && styles.applyDisabled]}
          >
            <Text style={styles.applyLabel}>{applyLabel}</Text>
          </Pressable>
        </View>
      }
    >
      {/* Booking-style summary strip */}
      <View style={styles.summaryRow}>
        <View style={styles.summaryCol}>
          <Text style={styles.summaryLabel}>Check-in</Text>
          <Text style={styles.summaryValue} numberOfLines={1}>
            {start ? format(start, 'EEE d MMM') : 'Add date'}
          </Text>
        </View>
        <View style={styles.summaryMid}>
          <View style={styles.summaryDash} />
          {nights > 0 ? <Text style={styles.nightsBadge}>{nights}n</Text> : null}
          <View style={styles.summaryDash} />
        </View>
        <View style={[styles.summaryCol, styles.summaryColEnd]}>
          <Text style={styles.summaryLabel}>Check-out</Text>
          <Text style={styles.summaryValue} numberOfLines={1}>
            {end ? format(end, 'EEE d MMM') : 'Add date'}
          </Text>
        </View>
      </View>

      <View style={styles.dowRow}>
        {(layout.narrow
          ? ['M', 'T', 'W', 'T', 'F', 'S', 'S']
          : ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
        ).map((label, i) => (
          <Text
            key={`${label}-${i}`}
            style={[styles.dow, { width: layout.daySize, fontSize: layout.narrow ? 12 : 12 }]}
          >
            {label}
          </Text>
        ))}
      </View>

      <ScrollView
        ref={scrollRef}
        style={styles.calScroll}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.calScrollContent}
        keyboardShouldPersistTaps="handled"
      >
        {months.map((month) => {
          const key = `${month.getFullYear()}-${month.getMonth()}`;
          return (
            <MonthGrid
              key={key}
              month={month}
              today={today}
              rangeStart={start}
              rangeEnd={end}
              daySize={layout.daySize}
              dayFont={layout.dayFont}
              onSelect={onSelect}
              onLayoutY={(y) => {
                monthY.current[key] = y;
              }}
            />
          );
        })}
      </ScrollView>
    </SheetModal>
  );
}

const styles = StyleSheet.create({
  sheetBody: {
    flex: 1,
    minHeight: 0,
    paddingTop: 2,
  },
  summaryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 12,
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: '#FBFAF8',
  },
  summaryCol: {
    flex: 1,
    gap: 2,
  },
  summaryColEnd: {
    alignItems: 'flex-end',
  },
  summaryLabel: {
    fontFamily: fontFamily.manrope.medium,
    fontSize: 11,
    color: colors.muted,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  summaryValue: {
    fontFamily: fontFamily.manrope.semibold,
    fontSize: 15,
    color: colors.forest,
  },
  summaryMid: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 6,
  },
  summaryDash: {
    width: 10,
    height: StyleSheet.hairlineWidth,
    backgroundColor: colors.border,
  },
  nightsBadge: {
    fontFamily: fontFamily.manrope.semibold,
    fontSize: 12,
    color: colors.forest,
    backgroundColor: colors.sand,
    overflow: 'hidden',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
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
    color: colors.muted,
  },
  calScroll: {
    flex: 1,
    minHeight: 0,
  },
  calScrollContent: {
    paddingTop: 10,
    paddingBottom: 20,
    gap: 18,
  },
  monthBlock: {
    gap: 4,
  },
  monthTitle: {
    fontFamily: fontFamily.manrope.semibold,
    fontSize: 16,
    color: colors.forest,
    marginBottom: 6,
  },
  weekRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  dayCell: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  dayInRange: {
    backgroundColor: '#EAE3D5',
    borderRadius: 0,
  },
  dayEndpoint: {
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
  dayEndpointText: {
    color: colors.sand,
    fontFamily: fontFamily.manrope.semibold,
  },
  footer: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
    paddingTop: 12,
    gap: 8,
  },
  footerHint: {
    fontFamily: fontFamily.manrope.regular,
    fontSize: 12,
    color: colors.muted,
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
