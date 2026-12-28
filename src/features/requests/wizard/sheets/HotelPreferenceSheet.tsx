/**
 * Preferred hotel brand picker — cursor-paginated CRM catalog + prefix search.
 */
import Feather from '@expo/vector-icons/Feather';
import { useInfiniteQuery } from '@tanstack/react-query';
import { useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Keyboard,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { SheetModal } from '@/features/requests/wizard/sheets/SheetModal';
import {
  getHotelBrandsPage,
  HOTEL_BRANDS_PAGE_SIZE,
  type HotelBrand,
} from '@/lib/firebase/masterData';
import { GodwitExceptionCard } from '@/ui/feedback/GodwitExceptionCard';
import { colors } from '@/ui/tokens/colors';
import { fontFamily } from '@/ui/tokens/typography';

type HotelPreferenceSheetProps = {
  visible: boolean;
  value: string;
  valueBrandId?: string | null;
  onClose: () => void;
  onSelect: (next: { name: string; brandId: string | null }) => void;
};

export function HotelPreferenceSheet({
  visible,
  value,
  valueBrandId,
  onClose,
  onSelect,
}: HotelPreferenceSheetProps) {
  const inputRef = useRef<ComponentRef<typeof TextInput>>(null);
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

  // Reliable autofocus after Modal slide presentation on both iOS and Android.
  useEffect(() => {
    if (!visible) return;
    const t = setTimeout(() => {
      inputRef.current?.focus();
    }, 120);
    return () => clearTimeout(t);
  }, [visible]);

  useEffect(() => {
    const t = setTimeout(() => setDebounced(search.trim()), 280);
    return () => clearTimeout(t);
  }, [search]);

  const brandsQuery = useInfiniteQuery({
    queryKey: ['masterData', 'hotelBrands', 'page', debounced],
    enabled: visible,
    initialPageParam: null as Awaited<ReturnType<typeof getHotelBrandsPage>>['nextCursor'],
    queryFn: ({ pageParam }) =>
      getHotelBrandsPage({
        pageSize: HOTEL_BRANDS_PAGE_SIZE,
        cursor: pageParam,
        namePrefix: debounced.length >= 1 ? debounced : undefined,
      }),
    getNextPageParam: (last) => (last.hasMore ? last.nextCursor : undefined),
  });

  const brands = useMemo(() => {
    const merged = brandsQuery.data?.pages.flatMap((p) => p.brands) ?? [];
    const byId = new Map<string, HotelBrand>();
    for (const brand of merged) byId.set(brand.brandId, brand);
    return [...byId.values()];
  }, [brandsQuery.data]);

  const onEndReached = () => {
    if (brandsQuery.hasNextPage && !brandsQuery.isFetchingNextPage) {
      void brandsQuery.fetchNextPage();
    }
  };

  return (
    <SheetModal
      visible={visible}
      onClose={onClose}
      title="Preferred Hotel"
      leftAction={{ label: 'Cancel', onPress: onClose }}
      heightRatio={0.9}
      fillHeight
      contentStyle={styles.sheetBody}
    >
      <View style={[styles.searchBox, focused && styles.searchBoxFocused]}>
        <Feather name="search" size={16} color={focused ? colors.forest : colors.muted} />
        <TextInput
          ref={inputRef}
          value={search}
          onChangeText={setSearch}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          placeholder="Search brands"
          placeholderTextColor={colors.muted}
          selectionColor={colors.forest}
          cursorColor={colors.forest}
          style={styles.searchInput}
          autoFocus
          autoCorrect={false}
          autoCapitalize="words"
          returnKeyType="search"
          accessibilityLabel="Search hotel brands"
        />
        {search.length > 0 ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Clear hotel brand search"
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
        contentContainerStyle={styles.listContent}
        data={brands}
        keyExtractor={(item) => item.brandId}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        onEndReached={onEndReached}
        onEndReachedThreshold={0.35}
        ListHeaderComponent={
          <Pressable
            style={styles.row}
            onPress={() => {
              Keyboard.dismiss();
              onSelect({ name: '', brandId: null });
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
          brandsQuery.isPending ? (
            <ActivityIndicator color={colors.accent} style={styles.loader} />
          ) : brandsQuery.isError ? (
            <GodwitExceptionCard
              compact
              title="Unable to Load Hotels"
              message="Please try again, or continue with no hotel preference."
              isRetrying={brandsQuery.isFetching}
              onRetry={() => void brandsQuery.refetch()}
            />
          ) : (
            <Text style={styles.empty}>
              {debounced ? 'No brands match that search.' : 'No hotel brands in catalog yet.'}
            </Text>
          )
        }
        ListFooterComponent={
          brandsQuery.isFetchingNextPage ? (
            <ActivityIndicator color={colors.accent} style={styles.loader} />
          ) : undefined
        }
        renderItem={({ item }) => {
          const selected = valueBrandId === item.brandId || (!valueBrandId && value === item.name);
          return (
            <Pressable
              style={styles.row}
              onPress={() => {
                Keyboard.dismiss();
                onSelect({ name: item.name, brandId: item.brandId });
                onClose();
              }}
            >
              <View style={[styles.mono, selected && styles.monoSelected]}>
                <Text style={[styles.monoText, selected && styles.monoTextSelected]}>
                  {item.monogram}
                </Text>
              </View>
              <Text style={styles.rowLabel}>{item.name}</Text>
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
    minHeight: 0,
  },
  list: {
    flex: 1,
  },
  listContent: {
    paddingBottom: 24,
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
  rowLabel: {
    flex: 1,
    fontFamily: fontFamily.manrope.medium,
    fontSize: 15,
    color: colors.forest,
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
