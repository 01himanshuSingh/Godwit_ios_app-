import Feather from '@expo/vector-icons/Feather';
import { useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import {
  ActivityIndicator,
  Keyboard,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { SheetModal } from '@/features/requests/wizard/sheets/SheetModal';
import {
  fetchPlaceSuggestions,
  isPlacesApiConfigured,
  type PlaceAutocompleteType,
  type PlaceSuggestion,
} from '@/lib/places/googlePlacesAutocomplete';
import { colors } from '@/ui/tokens/colors';
import { fontFamily } from '@/ui/tokens/typography';

type PlaceSearchSheetProps = {
  visible: boolean;
  title?: string;
  placeholder?: string;
  initialQuery?: string;
  placeType?: PlaceAutocompleteType;
  onClose: () => void;
  onSelect: (place: PlaceSuggestion | { mainText: string; placeId: null }) => void;
};

export function PlaceSearchSheet({
  visible,
  title = 'Search',
  placeholder = 'Search…',
  initialQuery = '',
  placeType = 'cities',
  onClose,
  onSelect,
}: PlaceSearchSheetProps) {
  const inputRef = useRef<ComponentRef<typeof TextInput>>(null);
  const [query, setQuery] = useState(initialQuery);
  const [focused, setFocused] = useState(false);
  const [loading, setLoading] = useState(false);
  const [suggestions, setSuggestions] = useState<PlaceSuggestion[]>([]);
  const [wasVisible, setWasVisible] = useState(visible);
  const configured = useMemo(() => isPlacesApiConfigured(), []);

  // Sync query when the sheet opens (adjust state during render — not an effect).
  if (visible !== wasVisible) {
    setWasVisible(visible);
    if (visible) {
      setQuery(initialQuery);
      setSuggestions([]);
      setLoading(false);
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

  const canSearch = visible && configured && query.trim().length >= 2;
  const shownSuggestions = canSearch ? suggestions : [];

  useEffect(() => {
    if (!canSearch) return;

    const controller = new AbortController();
    const t = setTimeout(() => {
      setLoading(true);
      void fetchPlaceSuggestions(query.trim(), {
        signal: controller.signal,
        type: placeType,
      }).then((result) => {
        if (controller.signal.aborted) return;
        setSuggestions(result.suggestions);
        setLoading(false);
      });
    }, 300);

    return () => {
      clearTimeout(t);
      controller.abort();
    };
  }, [canSearch, placeType, query]);

  return (
    <SheetModal
      visible={visible}
      onClose={onClose}
      title={title}
      leftAction={{ label: 'Cancel', onPress: onClose }}
      heightRatio={0.9}
      fillHeight
      contentStyle={styles.sheetBody}
    >
      <View style={[styles.searchBox, focused && styles.searchBoxFocused]}>
        <Feather name="search" size={16} color={focused ? colors.forest : colors.muted} />
        <TextInput
          ref={inputRef}
          value={query}
          onChangeText={setQuery}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          placeholder={placeholder}
          placeholderTextColor={colors.muted}
          autoFocus
          autoCorrect={false}
          returnKeyType="search"
          selectionColor={colors.forest}
          cursorColor={colors.forest}
          style={styles.searchInput}
          accessibilityLabel={title}
        />
        {loading && canSearch ? (
          <ActivityIndicator size="small" color={colors.accent} />
        ) : query.length > 0 ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Clear search"
            hitSlop={10}
            onPress={() => setQuery('')}
            style={styles.clearBtn}
          >
            <Feather name="x" size={16} color={colors.muted} />
          </Pressable>
        ) : null}
      </View>

      <ScrollView
        style={styles.list}
        contentContainerStyle={styles.listContent}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        {query.trim().length > 0 ? (
          <Pressable
            style={styles.row}
            onPress={() => {
              Keyboard.dismiss();
              onSelect({ mainText: query.trim(), placeId: null });
              onClose();
            }}
          >
            <Text style={styles.rowMain}>Use “{query.trim()}”</Text>
            <Text style={styles.rowSub}>Enter manually</Text>
          </Pressable>
        ) : null}
        {shownSuggestions.map((item) => (
          <Pressable
            key={item.placeId}
            style={styles.row}
            onPress={() => {
              Keyboard.dismiss();
              onSelect(item);
              onClose();
            }}
          >
            <Text style={styles.rowMain}>{item.mainText}</Text>
            {item.secondaryText ? <Text style={styles.rowSub}>{item.secondaryText}</Text> : null}
          </Pressable>
        ))}
      </ScrollView>
    </SheetModal>
  );
}

const styles = StyleSheet.create({
  sheetBody: {
    flex: 1,
    minHeight: 0,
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
  list: {
    flex: 1,
  },
  listContent: {
    paddingBottom: 24,
  },
  row: {
    paddingVertical: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
    gap: 2,
  },
  rowMain: {
    fontFamily: fontFamily.manrope.medium,
    fontSize: 15,
    color: colors.forest,
  },
  rowSub: {
    fontFamily: fontFamily.manrope.regular,
    fontSize: 12,
    color: colors.muted,
  },
});
