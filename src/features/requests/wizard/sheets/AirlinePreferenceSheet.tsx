/**
 * Preferred airline picker — cursor-paginated CRM catalog + prefix search.
 */
import Feather from '@expo/vector-icons/Feather';
import { useInfiniteQuery } from '@tanstack/react-query';
import { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { SheetModal } from '@/features/requests/wizard/sheets/SheetModal';
import { getAirlinesPage, AIRLINES_PAGE_SIZE, type Airline } from '@/lib/firebase/masterData';
import { GodwitExceptionCard } from '@/ui/feedback/GodwitExceptionCard';
import { colors } from '@/ui/tokens/colors';
import { fontFamily } from '@/ui/tokens/typography';

export type AirlineSelection = {
  label: string;
  airlineId: string | null;
  code: string | null;
  cabinClasses: string[];
};

type AirlinePreferenceSheetProps = {
  visible: boolean;
  value: string;
  valueAirlineId?: string | null;
  onClose: () => void;
  onSelect: (next: AirlineSelection) => void;
};

export function AirlinePreferenceSheet({
  visible,
  value,
  valueAirlineId,
  onClose,
  onSelect,
}: AirlinePreferenceSheetProps) {
  const [search, setSearch] = useState('');
  const [focused, setFocused] = useState(false);
  const [debounced, setDebounced] = useState('');
  const [wasVisible, setWasVisible] = useState(visible);

  // Reset search when the sheet closes (adjust state during render — not an effect).
  if (visible !== wasVisible) {
    setWasVisible(visible);
    if (!visible && (search || debounced)) {
      setSearch('');
      setDebounced('');
    }
  }

  useEffect(() => {
    const t = setTimeout(() => setDebounced(search.trim()), 280);
    return () => clearTimeout(t);
  }, [search]);

  const airlinesQuery = useInfiniteQuery({
    queryKey: ['masterData', 'airlines', 'page', debounced],
    enabled: visible,
    initialPageParam: null as Awaited<ReturnType<typeof getAirlinesPage>>['nextCursor'],
    queryFn: ({ pageParam }) =>
      getAirlinesPage({
        pageSize: AIRLINES_PAGE_SIZE,
        cursor: pageParam,
        namePrefix: debounced.length >= 1 ? debounced : undefined,
      }),
    getNextPageParam: (last) => (last.hasMore ? last.nextCursor : undefined),
  });

  const airlines = useMemo(() => {
    const merged = airlinesQuery.data?.pages.flatMap((p) => p.airlines) ?? [];
    const byId = new Map<string, Airline>();
    for (const airline of merged) byId.set(airline.airlineId, airline);
    return [...byId.values()];
  }, [airlinesQuery.data]);

  const onEndReached = () => {
    if (airlinesQuery.hasNextPage && !airlinesQuery.isFetchingNextPage) {
      void airlinesQuery.fetchNextPage();
    }
  };

  return (
    <SheetModal
      visible={visible}
      onClose={onClose}
      title="Preferred Airline"
      leftAction={{ label: 'Cancel', onPress: onClose }}
      heightRatio={0.82}
      fillHeight
      contentStyle={styles.sheetBody}
    >
      <View style={[styles.searchBox, focused && styles.searchBoxFocused]}>
        <Feather name="search" size={16} color={focused ? colors.forest : colors.muted} />
        <TextInput
          value={search}
          onChangeText={setSearch}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          placeholder="Search airlines"
          placeholderTextColor={colors.muted}
          selectionColor={colors.forest}
          cursorColor={colors.forest}
          style={styles.searchInput}
          autoCorrect={false}
          autoCapitalize="words"
          returnKeyType="search"
          accessibilityLabel="Search airlines"
        />
        {search.length > 0 ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Clear airline search"
            hitSlop={10}
            onPress={() => setSearch('')}
            style={styles.clearBtn}
          >
            <Feather name="x" size={16} color={colors.muted} />
          </Pressable>
        ) : null}
      </View>

      <FlatList
        style={styles.list}
        data={airlines}
        keyExtractor={(item) => item.airlineId}
        keyboardShouldPersistTaps="handled"
        onEndReached={onEndReached}
        onEndReachedThreshold={0.35}
        ListHeaderComponent={
          <Pressable
            style={styles.row}
            onPress={() => {
              onSelect({ label: '', airlineId: null, code: null, cabinClasses: [] });
              onClose();
            }}
          >
            <View style={[styles.mono, !value && styles.monoSelected]}>
              <Text style={[styles.monoText, !value && styles.monoTextSelected]}>—</Text>
            </View>
            <Text style={styles.rowLabel}>No preference</Text>
          </Pressable>
        }
        ListEmptyComponent={
          airlinesQuery.isPending ? (
            <ActivityIndicator color={colors.accent} style={styles.loader} />
          ) : airlinesQuery.isError ? (
            <GodwitExceptionCard
              compact
              title="Unable to Load Airlines"
              message="Please try again, or continue with no airline preference."
              isRetrying={airlinesQuery.isFetching}
              onRetry={() => void airlinesQuery.refetch()}
            />
          ) : (
            <Text style={styles.empty}>
              {debounced ? 'No airlines match that search.' : 'No airlines in catalog yet.'}
            </Text>
          )
        }
        ListFooterComponent={
          airlinesQuery.isFetchingNextPage ? (
            <ActivityIndicator color={colors.accent} style={styles.loader} />
          ) : undefined
        }
        renderItem={({ item }) => {
          const selected =
            valueAirlineId === item.airlineId ||
            (!valueAirlineId && (value === item.label || value === item.name));
          return (
            <Pressable
              style={styles.row}
              onPress={() => {
                onSelect({
                  label: item.label,
                  airlineId: item.airlineId,
                  code: item.code || null,
                  cabinClasses: item.cabinClasses,
                });
                onClose();
              }}
            >
              <View style={[styles.mono, selected && styles.monoSelected]}>
                <Text style={[styles.monoText, selected && styles.monoTextSelected]}>
                  {item.monogram}
                </Text>
              </View>
              <View style={styles.rowCopy}>
                <Text style={styles.rowLabel}>{item.name}</Text>
                {item.code ? <Text style={styles.rowMeta}>{item.code}</Text> : null}
              </View>
            </Pressable>
          );
        }}
      />
    </SheetModal>
  );
}

const styles = StyleSheet.create({
  sheetBody: {
    flex: 1,
    minHeight: 320,
  },
  list: {
    flex: 1,
  },
  searchBox: {
    minHeight: 48,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: '#FAF9F6',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    marginBottom: 10,
  },
  searchBoxFocused: {
    borderColor: colors.forest,
    borderWidth: 1.5,
    backgroundColor: '#FFFFFF',
  },
  searchInput: {
    flex: 1,
    minWidth: 0,
    paddingVertical: 11,
    fontFamily: fontFamily.manrope.medium,
    fontSize: 16,
    lineHeight: 20,
    color: colors.forest,
    includeFontPadding: false,
    textAlignVertical: 'center',
  },
  clearBtn: {
    width: 30,
    height: 30,
    alignItems: 'center',
    justifyContent: 'center',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
    minHeight: 48,
  },
  mono: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: colors.sand,
    alignItems: 'center',
    justifyContent: 'center',
  },
  monoSelected: {
    backgroundColor: colors.forest,
  },
  monoText: {
    fontFamily: fontFamily.manrope.semibold,
    fontSize: 12,
    color: colors.forest,
  },
  monoTextSelected: {
    color: colors.sand,
  },
  rowCopy: {
    flex: 1,
    gap: 2,
  },
  rowLabel: {
    fontFamily: fontFamily.manrope.medium,
    fontSize: 15,
    color: colors.forest,
  },
  rowMeta: {
    fontFamily: fontFamily.manrope.regular,
    fontSize: 12,
    color: colors.muted,
  },
  loader: {
    marginVertical: 16,
  },
  empty: {
    fontFamily: fontFamily.manrope.regular,
    fontSize: 13,
    color: colors.muted,
    textAlign: 'center',
    paddingVertical: 24,
    paddingHorizontal: 12,
  },
});
