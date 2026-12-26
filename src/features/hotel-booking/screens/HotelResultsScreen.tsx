import Feather from '@expo/vector-icons/Feather';
import { addDays, differenceInCalendarDays, format, isValid, parseISO } from 'date-fns';
import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Keyboard,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';

import {
  formatHotelCheckoutLabel,
  isCertPrepaidCheckout,
} from '@/features/hotel-booking/api/hotelAvailability';
import { setSelectedHotelForDetails } from '@/features/hotel-booking/api/hotelDetails';
import {
  getLastHotelSearchSession,
  parseRateAmount,
  resolveDestinationId,
  searchHotels,
  setLastHotelSearchSession,
  type HotelSearchItem,
  type HotelSearchParams,
} from '@/features/hotel-booking/api/hotelSearch';
import { HotelBottomSheet } from '@/features/hotel-booking/components/HotelBottomSheet';
import { useLinkedTravellers } from '@/features/hotel-booking/hooks/useLinkedTravellers';
import { useHomeTabBarBottomInset } from '@/features/home/components/HomeTabBar';
import { homeContentInset } from '@/features/home/layout/homeContentInset';
import { DateRangeSheet } from '@/features/requests/wizard/sheets/DateRangeSheet';
import { colors } from '@/ui/tokens/colors';
import { fontFamily } from '@/ui/tokens/typography';

type SortOption = 'recommended' | 'price_asc' | 'price_desc' | 'stars_desc';

const SORT_OPTIONS: { id: SortOption; label: string; subtitle: string }[] = [
  { id: 'recommended', label: 'Recommended', subtitle: 'Curated order from availability' },
  { id: 'price_asc', label: 'Price: Low to High', subtitle: 'Lowest total stay price first' },
  { id: 'price_desc', label: 'Price: High to Low', subtitle: 'Highest total stay price first' },
  { id: 'stars_desc', label: 'Star Rating', subtitle: 'Highest rated properties first' },
];

function formatCurrency(
  value: string | number | null | undefined,
  currency = 'USD',
): string | null {
  const numeric = parseRateAmount(value);
  if (numeric === null) return null;
  const symbol = currency === 'USD' ? '$' : `${currency} `;
  const hasCents = Math.abs(numeric - Math.round(numeric)) > 0.004;
  return `${symbol}${numeric.toLocaleString('en-US', {
    minimumFractionDigits: hasCents ? 2 : 0,
    maximumFractionDigits: 2,
  })}`;
}

function shortCityName(label: string): string {
  const firstPart = label.split(',')[0]?.trim();
  return firstPart || label;
}

function formatPropertyTypeLabel(raw?: string | null): string | null {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return null;
  const lower = trimmed.toLowerCase().replace(/_/g, ' ');
  return lower.charAt(0).toUpperCase() + lower.slice(1);
}

function formatLocationSnippet(item: HotelSearchItem): string | null {
  const city = item.address?.city?.trim();
  if (city) return city;
  const line1 = item.address?.line1?.trim();
  if (line1) return line1;
  return null;
}

function computeStayMeta(session: ReturnType<typeof getLastHotelSearchSession>): {
  summaryLine: string;
  nights: number;
} {
  if (!session) return { summaryLine: '', nights: 0 };
  const { checkInDate, checkOutDate, occupancies } = session.params;
  const start = parseISO(checkInDate);
  const end = parseISO(checkOutDate);
  if (!isValid(start) || !isValid(end)) {
    return { summaryLine: '', nights: 0 };
  }
  const nights = Math.max(1, differenceInCalendarDays(end, start));
  const totalAdults = occupancies.reduce((sum, occ) => sum + occ.adults, 0);
  const sameMonth = format(start, 'MMM yyyy') === format(end, 'MMM yyyy');
  const dateRange = sameMonth
    ? `${format(start, 'd')}–${format(end, 'd MMM')}`
    : `${format(start, 'd MMM')}–${format(end, 'd MMM')}`;
  return {
    nights,
    summaryLine: `${dateRange} · ${nights} ${nights === 1 ? 'night' : 'nights'} · ${totalAdults} ${totalAdults === 1 ? 'adult' : 'adults'}`,
  };
}

function HotelCardImage({
  uri,
  saved,
  onToggleSave,
}: {
  uri?: string;
  saved: boolean;
  onToggleSave: () => void;
}) {
  const [failed, setFailed] = useState(false);

  return (
    <View style={styles.imageWrap}>
      {!uri || failed ? (
        <View style={styles.imagePlaceholder}>
          <Feather name="image" size={24} color={colors.muted} />
        </View>
      ) : (
        <Image
          source={{ uri }}
          style={styles.cardImage}
          contentFit="cover"
          transition={200}
          onError={() => setFailed(true)}
        />
      )}

      <Pressable
        accessibilityRole="button"
        accessibilityLabel={saved ? 'Remove from saved hotels' : 'Save hotel'}
        onPress={onToggleSave}
        hitSlop={8}
        style={({ pressed }) => [styles.heartButton, pressed && styles.heartButtonPressed]}
      >
        <Feather name="heart" size={16} color={saved ? '#B53D4B' : colors.forest} />
      </Pressable>
    </View>
  );
}

type ActiveSheet = 'none' | 'sort' | 'filter' | 'edit' | 'dates';

export function HotelResultsScreen() {
  const router = useRouter();
  const { width } = useWindowDimensions();
  const tabBarBottomInset = useHomeTabBarBottomInset();
  const inset = useMemo(() => homeContentInset(width), [width]);
  const isCompact = width < 360;

  const [session, setSession] = useState(() => getLastHotelSearchSession());

  const [sortBy, setSortBy] = useState<SortOption>('recommended');
  const [activeSheet, setActiveSheet] = useState<ActiveSheet>('none');

  const [refundableOnly, setRefundableOnly] = useState(false);
  const [selectedPropertyType, setSelectedPropertyType] = useState<'ALL' | 'HOTEL' | 'RESORT'>(
    'ALL',
  );
  const [savedIds, setSavedIds] = useState<Record<string, boolean>>({});

  // Edit Search draft state (hydrated whenever the Edit sheet opens)
  const [editDestination, setEditDestination] = useState(
    () => session?.destinationLabel ?? 'Miami, Florida',
  );
  const [editCheckIn, setEditCheckIn] = useState<Date>(() => {
    const parsed = session?.params.checkInDate ? parseISO(session.params.checkInDate) : null;
    return parsed && isValid(parsed) ? parsed : addDays(new Date(), 30);
  });
  const [editCheckOut, setEditCheckOut] = useState<Date>(() => {
    const parsed = session?.params.checkOutDate ? parseISO(session.params.checkOutDate) : null;
    return parsed && isValid(parsed) ? parsed : addDays(new Date(), 32);
  });
  const [editRooms, setEditRooms] = useState<number>(() =>
    Math.max(1, session?.params.occupancies.length ?? 1),
  );
  const [editAdults, setEditAdults] = useState<number>(() => {
    const sum = session?.params.occupancies.reduce((acc, occ) => acc + occ.adults, 0) ?? 1;
    return Math.max(1, sum);
  });
  const [isUpdatingSearch, setIsUpdatingSearch] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);

  const travellersQuery = useLinkedTravellers();
  const linkedAdultCount = travellersQuery.travellers.filter((t) => t.type !== 'child').length;
  const maxGuests = Math.max(
    1,
    linkedAdultCount || travellersQuery.travellers.length || editAdults,
  );
  const maxRooms = Math.max(1, Math.min(8, maxGuests));

  const openEditSheet = useCallback(() => {
    const current = getLastHotelSearchSession() ?? session;
    if (current) {
      setEditDestination(current.destinationLabel);
      const inDate = parseISO(current.params.checkInDate);
      const outDate = parseISO(current.params.checkOutDate);
      if (isValid(inDate)) setEditCheckIn(inDate);
      if (isValid(outDate)) setEditCheckOut(outDate);
      const roomCount = Math.max(1, current.params.occupancies.length);
      const adultCount = Math.max(
        roomCount,
        current.params.occupancies.reduce((acc, occ) => acc + occ.adults, 0),
      );
      setEditRooms(roomCount);
      setEditAdults(adultCount);
    }
    setEditError(null);
    setActiveSheet('edit');
  }, [session]);

  const handleUpdateSearch = useCallback(async () => {
    if (isUpdatingSearch) return;
    const trimmedDest = editDestination.trim();
    if (!trimmedDest) {
      setEditError('Enter a destination to search hotels.');
      return;
    }

    setEditError(null);
    Keyboard.dismiss();
    setIsUpdatingSearch(true);

    const safeRoomCount = Math.min(maxRooms, Math.max(1, editRooms));
    const safeAdultTotal = Math.min(maxGuests, Math.max(safeRoomCount, editAdults));
    const basePerRoom = Math.floor(safeAdultTotal / safeRoomCount);
    const remainder = safeAdultTotal % safeRoomCount;
    const occupancies = Array.from({ length: safeRoomCount }, (_, idx) => ({
      adults: basePerRoom + (idx < remainder ? 1 : 0),
    }));

    const params: HotelSearchParams = {
      destinationId: resolveDestinationId(trimmedDest),
      checkInDate: format(editCheckIn, 'yyyy-MM-dd'),
      checkOutDate: format(editCheckOut, 'yyyy-MM-dd'),
      occupancies,
      page: 0,
      propertyTypes: ['HOTEL', 'RESORT'],
    };

    try {
      const nextResponse = await searchHotels(params);
      const nextSession = {
        destinationLabel: trimmedDest,
        params,
        response: nextResponse,
      };
      setLastHotelSearchSession(nextSession);
      setSession(nextSession);
      setActiveSheet('none');
    } catch (err: unknown) {
      const errorObj = err as { code?: string; message?: string } | null;
      const code = errorObj?.code ? `${errorObj.code}: ` : '';
      const message = errorObj?.message || 'Unable to update search right now. Please try again.';
      setEditError(`${code}${message}`);
    } finally {
      setIsUpdatingSearch(false);
    }
  }, [
    editAdults,
    editCheckIn,
    editCheckOut,
    editDestination,
    editRooms,
    isUpdatingSearch,
    maxGuests,
    maxRooms,
  ]);

  const response = session?.response ?? null;
  const rawHotels = response?.hotels ?? [];

  const activeFilterCount = (refundableOnly ? 1 : 0) + (selectedPropertyType !== 'ALL' ? 1 : 0);

  const displayedHotels = (() => {
    let list = rawHotels.filter((hotel) => {
      if (refundableOnly && !hotel.bestRate?.isRefundable) {
        return false;
      }
      if (
        selectedPropertyType !== 'ALL' &&
        (hotel.propertyType ?? '').toUpperCase() !== selectedPropertyType
      ) {
        return false;
      }
      return true;
    });

    if (sortBy === 'price_asc') {
      list = [...list].sort(
        (a, b) =>
          (parseRateAmount(a.bestRate?.total) ?? Number.MAX_SAFE_INTEGER) -
          (parseRateAmount(b.bestRate?.total) ?? Number.MAX_SAFE_INTEGER),
      );
    } else if (sortBy === 'price_desc') {
      list = [...list].sort(
        (a, b) =>
          (parseRateAmount(b.bestRate?.total) ?? 0) - (parseRateAmount(a.bestRate?.total) ?? 0),
      );
    } else if (sortBy === 'stars_desc') {
      list = [...list].sort((a, b) => (b.starRating ?? 0) - (a.starRating ?? 0));
    }

    return list;
  })();

  const stayMeta = computeStayMeta(session);

  const cityTitle = session ? `Hotels in ${shortCityName(session.destinationLabel)}` : 'Hotels';
  const currentSortLabel = SORT_OPTIONS.find((opt) => opt.id === sortBy)?.label ?? 'Recommended';
  const hotelCountLabel = `${displayedHotels.length} ${displayedHotels.length === 1 ? 'hotel' : 'hotels'}`;

  const toggleSaved = (id: string) => {
    setSavedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const renderHotelCard = ({ item, index }: { item: HotelSearchItem; index: number }) => {
    const rate = item.bestRate;
    const currency = rate?.currency ?? 'USD';
    const totalFormatted = formatCurrency(rate?.total, currency);
    const avgNightlyFormatted = formatCurrency(rate?.avgNightly, currency);
    const payAtPropertyAmount = parseRateAmount(rate?.payAtProperty);
    const payAtPropertyFormatted =
      payAtPropertyAmount && payAtPropertyAmount > 0
        ? formatCurrency(payAtPropertyAmount, currency)
        : null;

    const starRatingValue =
      typeof item.starRating === 'number' && Number.isFinite(item.starRating) && item.starRating > 0
        ? item.starRating
        : null;
    const starDisplay = starRatingValue
      ? Number.isInteger(starRatingValue)
        ? String(starRatingValue)
        : starRatingValue.toFixed(1)
      : null;

    const locationLabel = formatLocationSnippet(item);
    const propertyTag = formatPropertyTypeLabel(item.propertyType);
    const isCertPrepaid = isCertPrepaidCheckout(rate);
    const paymentLabel = formatHotelCheckoutLabel(rate) || null;
    const isRefundable = Boolean(rate?.isRefundable);

    const cardKey = item.hotelId || item.id || `hotel-${index}`;
    const totalCaption =
      stayMeta.nights > 0
        ? `TOTAL · ${stayMeta.nights} ${stayMeta.nights === 1 ? 'NIGHT' : 'NIGHTS'}`
        : 'TOTAL';

    const secondaryPriceParts = [
      avgNightlyFormatted ? `${avgNightlyFormatted} per night` : null,
      isCertPrepaid ? 'Pay now (test)' : paymentLabel,
    ].filter(Boolean);

    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`View details for ${item.name}`}
        onPress={() => {
          const targetId = item.hotelId || item.id;
          if (!targetId) return;
          setSelectedHotelForDetails(item);
          router.push({
            pathname: '/hotel-details/[hotelId]',
            params: { hotelId: targetId },
          });
        }}
        style={({ pressed }) => [pressed && styles.cardPressed]}
      >
        <View style={styles.hotelCard}>
          <HotelCardImage
            uri={item.thumbnails?.[0]}
            saved={Boolean(savedIds[cardKey])}
            onToggleSave={() => toggleSaved(cardKey)}
          />

          <View style={styles.cardBody}>
            <Text style={styles.hotelName} numberOfLines={2}>
              {item.name}
            </Text>

            {starDisplay || locationLabel ? (
              <View style={styles.metaRow}>
                {starDisplay ? (
                  <View
                    style={styles.ratingInline}
                    accessibilityLabel={`${starDisplay} star hotel`}
                  >
                    <Feather name="star" size={12} color={colors.forest} />
                    <Text style={styles.ratingText}>{starDisplay}</Text>
                  </View>
                ) : null}
                {starDisplay && locationLabel ? <Text style={styles.metaDot}>·</Text> : null}
                {locationLabel ? (
                  <Text style={styles.locationText} numberOfLines={1}>
                    {locationLabel}
                  </Text>
                ) : null}
              </View>
            ) : null}

            {propertyTag || paymentLabel || isRefundable ? (
              <View style={styles.tagsRow}>
                {propertyTag ? (
                  <View style={styles.neutralTag}>
                    <Text style={styles.neutralTagText}>{propertyTag}</Text>
                  </View>
                ) : null}
                {paymentLabel ? (
                  <View style={styles.neutralTag}>
                    <Text style={styles.neutralTagText}>{paymentLabel}</Text>
                  </View>
                ) : null}
                {isRefundable ? (
                  <View style={styles.refundableTag}>
                    <Text style={styles.refundableTagText}>Refundable</Text>
                  </View>
                ) : null}
              </View>
            ) : null}

            <View style={styles.cardDivider} />

            <View style={styles.priceFooter}>
              <View style={styles.priceCol}>
                <Text style={styles.totalCaption}>{totalCaption}</Text>
                <Text style={styles.totalPrice}>{totalFormatted ?? '—'}</Text>
                {secondaryPriceParts.length > 0 ? (
                  <Text style={styles.nightlyLine} numberOfLines={1}>
                    {secondaryPriceParts.join(' · ')}
                  </Text>
                ) : null}
                {!isCertPrepaid && payAtPropertyFormatted ? (
                  <Text style={styles.payAtPropertyText}>
                    {payAtPropertyFormatted} payable at the hotel
                  </Text>
                ) : null}
              </View>

              <View style={styles.chevronWell}>
                <Feather name="chevron-right" size={18} color={colors.forest} />
              </View>
            </View>
          </View>
        </View>
      </Pressable>
    );
  };

  return (
    <View style={styles.root}>
      <FlatList
        data={displayedHotels}
        keyExtractor={(item, index) => `${item.hotelId || item.id || 'hotel'}-${index}`}
        renderItem={renderHotelCard}
        contentContainerStyle={[
          styles.listContent,
          { paddingHorizontal: inset, paddingBottom: tabBarBottomInset },
        ]}
        showsVerticalScrollIndicator={false}
        ListHeaderComponent={
          <View style={styles.headerBlock}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Go Back"
              onPress={() => router.back()}
              style={styles.backPressable}
            >
              <View style={styles.backRow}>
                <Feather name="arrow-left" size={16} color={colors.forest} />
                <Text style={styles.backLabel}>Back</Text>
              </View>
            </Pressable>

            <Text style={styles.title} numberOfLines={2}>
              {cityTitle}
            </Text>

            <View style={styles.summaryRow}>
              {stayMeta.summaryLine ? (
                <Text style={styles.subtitle} numberOfLines={2}>
                  {stayMeta.summaryLine}
                </Text>
              ) : null}
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Edit search"
                hitSlop={10}
                onPress={openEditSheet}
                style={({ pressed }) => [pressed && styles.pillPressed]}
              >
                <Text style={styles.editText}>Edit</Text>
              </Pressable>
            </View>

            <View style={styles.controlsBar}>
              <View style={styles.controlsLeft}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Sort by ${currentSortLabel}`}
                  onPress={() => setActiveSheet('sort')}
                  style={({ pressed }) => [pressed && styles.pillPressed]}
                >
                  <View style={[styles.controlPill, isCompact && styles.controlPillCompact]}>
                    <Text style={styles.controlPillText} numberOfLines={1}>
                      Sort: {currentSortLabel}
                    </Text>
                    <Feather name="chevron-down" size={14} color={colors.forest} />
                  </View>
                </Pressable>

                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Filter hotels"
                  onPress={() => setActiveSheet('filter')}
                  style={({ pressed }) => [pressed && styles.pillPressed]}
                >
                  <View style={[styles.controlPill, isCompact && styles.controlPillCompact]}>
                    <Text style={styles.controlPillText}>Filter</Text>
                    {activeFilterCount > 0 ? (
                      <View style={styles.filterBadge}>
                        <Text style={styles.filterBadgeText}>{activeFilterCount}</Text>
                      </View>
                    ) : null}
                  </View>
                </Pressable>
              </View>

              <Text style={styles.countText}>{hotelCountLabel}</Text>
            </View>
          </View>
        }
        ListEmptyComponent={
          <View style={styles.emptyCard}>
            <Feather name="inbox" size={24} color={colors.muted} />
            <Text style={styles.emptyTitle}>
              {response ? 'No Hotels Match These Filters' : 'No Search Results Yet'}
            </Text>
            <Text style={styles.emptySubtitle}>
              {response
                ? 'Try adjusting your filters or search criteria.'
                : 'Go back to search for available hotels.'}
            </Text>
            {activeFilterCount > 0 ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Reset filters"
                onPress={() => {
                  setSelectedPropertyType('ALL');
                  setRefundableOnly(false);
                }}
                style={styles.emptyResetBtn}
              >
                <Text style={styles.emptyResetText}>Reset Filters</Text>
              </Pressable>
            ) : null}
          </View>
        }
        ListFooterComponent={
          displayedHotels.length > 0 && !response?.hasMore ? (
            <Text style={styles.endFooterText}>You have seen all hotels</Text>
          ) : undefined
        }
      />

      {/* Sort bottom slide card */}
      <HotelBottomSheet
        visible={activeSheet === 'sort'}
        title="Sort Hotels"
        onClose={() => setActiveSheet('none')}
        maxHeightRatio={0.72}
      >
        <ScrollView
          showsVerticalScrollIndicator={false}
          bounces={false}
          keyboardShouldPersistTaps="handled"
        >
          {SORT_OPTIONS.map((option, idx) => {
            const selected = option.id === sortBy;
            const isLast = idx === SORT_OPTIONS.length - 1;
            return (
              <Pressable
                key={option.id}
                accessibilityRole="radio"
                accessibilityState={{ selected }}
                onPress={() => {
                  setSortBy(option.id);
                  setActiveSheet('none');
                }}
              >
                <View
                  style={[
                    styles.modalOptionRow,
                    selected && styles.modalOptionRowSelected,
                    isLast && styles.modalOptionRowLast,
                  ]}
                >
                  <View style={styles.modalOptionCopy}>
                    <Text
                      style={[styles.modalOptionText, selected && styles.modalOptionTextSelected]}
                    >
                      {option.label}
                    </Text>
                    <Text style={styles.modalOptionSub}>{option.subtitle}</Text>
                  </View>
                  <View style={[styles.radioOuter, selected && styles.radioOuterActive]}>
                    {selected ? <View style={styles.radioInner} /> : null}
                  </View>
                </View>
              </Pressable>
            );
          })}
        </ScrollView>
      </HotelBottomSheet>

      {/* Filter bottom slide card */}
      <HotelBottomSheet
        visible={activeSheet === 'filter'}
        title="Filter Hotels"
        onClose={() => setActiveSheet('none')}
        maxHeightRatio={0.8}
        footer={
          <View style={styles.filterActionsRow}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Reset filters"
              onPress={() => {
                setSelectedPropertyType('ALL');
                setRefundableOnly(false);
              }}
              style={styles.resetBtn}
            >
              <Text style={styles.resetText}>Reset</Text>
            </Pressable>

            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Apply filters"
              onPress={() => setActiveSheet('none')}
              style={styles.applyPressable}
            >
              <View style={styles.applyButton}>
                <Text style={styles.applyButtonText}>Show {hotelCountLabel}</Text>
              </View>
            </Pressable>
          </View>
        }
      >
        <ScrollView
          showsVerticalScrollIndicator={false}
          bounces={false}
          keyboardShouldPersistTaps="handled"
        >
          <Text style={styles.filterSectionLabel}>PROPERTY TYPE</Text>
          <View style={styles.filterChipRow}>
            {(['ALL', 'HOTEL', 'RESORT'] as const).map((type) => {
              const active = selectedPropertyType === type;
              return (
                <Pressable
                  key={type}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  onPress={() => setSelectedPropertyType(type)}
                >
                  <View style={[styles.filterChip, active && styles.filterChipActive]}>
                    <Text style={[styles.filterChipText, active && styles.filterChipTextActive]}>
                      {type === 'ALL' ? 'All' : type === 'HOTEL' ? 'Hotel' : 'Resort'}
                    </Text>
                  </View>
                </Pressable>
              );
            })}
          </View>

          <Text style={styles.filterSectionLabel}>CANCELLATION</Text>
          <Pressable
            accessibilityRole="checkbox"
            accessibilityState={{ checked: refundableOnly }}
            onPress={() => setRefundableOnly((prev) => !prev)}
            style={styles.toggleRowPressable}
          >
            <View style={[styles.modalOptionRow, styles.modalOptionRowLast]}>
              <View style={styles.modalOptionCopy}>
                <Text style={styles.modalOptionText}>Refundable rates only</Text>
                <Text style={styles.modalOptionSub}>
                  Show properties with free-cancellation options
                </Text>
              </View>
              <View style={[styles.checkbox, refundableOnly && styles.checkboxChecked]}>
                {refundableOnly ? <Feather name="check" size={13} color={colors.sand} /> : null}
              </View>
            </View>
          </Pressable>
        </ScrollView>
      </HotelBottomSheet>

      {/* Edit Search bottom slide card */}
      <HotelBottomSheet
        visible={activeSheet === 'edit'}
        title="Edit Search"
        subtitle="Update destination, dates, or guests"
        onClose={() => setActiveSheet('none')}
        maxHeightRatio={0.85}
        avoidKeyboard
        footer={
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Update hotel search"
            disabled={isUpdatingSearch}
            onPress={() => void handleUpdateSearch()}
          >
            <View style={[styles.applyButton, isUpdatingSearch && styles.applyButtonDisabled]}>
              {isUpdatingSearch ? (
                <ActivityIndicator size="small" color={colors.sand} />
              ) : (
                <Text style={styles.applyButtonText}>Update Search</Text>
              )}
            </View>
          </Pressable>
        }
      >
        <ScrollView
          showsVerticalScrollIndicator={false}
          bounces={false}
          keyboardShouldPersistTaps="handled"
        >
          <Text style={styles.filterSectionLabel}>DESTINATION</Text>
          <View style={styles.editInputWrap}>
            <Feather name="map-pin" size={15} color={colors.forest} />
            <TextInput
              value={editDestination}
              onChangeText={setEditDestination}
              placeholder="City, region, or hotel"
              placeholderTextColor={colors.muted}
              style={styles.editInput}
              autoCapitalize="words"
              autoCorrect={false}
              returnKeyType="done"
              accessibilityLabel="Destination"
            />
            {editDestination.length > 0 ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Clear destination"
                hitSlop={8}
                onPress={() => setEditDestination('')}
              >
                <Feather name="x" size={15} color={colors.muted} />
              </Pressable>
            ) : null}
          </View>

          <Text style={styles.filterSectionLabel}>DATES</Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Change check-in and check-out dates"
            onPress={() => {
              Keyboard.dismiss();
              setActiveSheet('dates');
            }}
            style={({ pressed }) => [styles.editDateCard, pressed && styles.pillPressed]}
          >
            <View style={styles.editDateCol}>
              <Text style={styles.editDateCaption}>CHECK-IN</Text>
              <Text style={styles.editDateValue}>{format(editCheckIn, 'd MMM yyyy')}</Text>
            </View>
            <Feather name="arrow-right" size={14} color={colors.muted} />
            <View style={styles.editDateCol}>
              <Text style={styles.editDateCaption}>CHECK-OUT</Text>
              <Text style={styles.editDateValue}>{format(editCheckOut, 'd MMM yyyy')}</Text>
            </View>
            <Feather name="calendar" size={16} color={colors.forest} />
          </Pressable>

          <Text style={styles.filterSectionLabel}>ROOMS & GUESTS</Text>
          <View style={styles.editStepperCard}>
            <View style={styles.editStepperRow}>
              <View style={styles.modalOptionCopy}>
                <Text style={styles.modalOptionText}>Rooms</Text>
                <Text style={styles.modalOptionSub}>Up to {maxRooms} available</Text>
              </View>
              <View style={styles.stepperControls}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Decrease rooms"
                  disabled={editRooms <= 1}
                  onPress={() => setEditRooms((prev) => Math.max(1, prev - 1))}
                >
                  <View style={[styles.stepperBtn, editRooms <= 1 && styles.stepperBtnDisabled]}>
                    <Feather name="minus" size={14} color={colors.forest} />
                  </View>
                </Pressable>
                <Text style={styles.stepperValue}>{editRooms}</Text>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Increase rooms"
                  disabled={editRooms >= maxRooms}
                  onPress={() => {
                    const nextRooms = Math.min(maxRooms, editRooms + 1);
                    setEditRooms(nextRooms);
                    if (editAdults < nextRooms) setEditAdults(nextRooms);
                  }}
                >
                  <View
                    style={[styles.stepperBtn, editRooms >= maxRooms && styles.stepperBtnDisabled]}
                  >
                    <Feather name="plus" size={14} color={colors.forest} />
                  </View>
                </Pressable>
              </View>
            </View>

            <View style={styles.editStepperDivider} />

            <View style={styles.editStepperRow}>
              <View style={styles.modalOptionCopy}>
                <Text style={styles.modalOptionText}>Adults</Text>
                <Text style={styles.modalOptionSub}>
                  {maxGuests} linked traveller{maxGuests === 1 ? '' : 's'}
                </Text>
              </View>
              <View style={styles.stepperControls}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Decrease adults"
                  disabled={editAdults <= editRooms}
                  onPress={() => setEditAdults((prev) => Math.max(editRooms, prev - 1))}
                >
                  <View
                    style={[
                      styles.stepperBtn,
                      editAdults <= editRooms && styles.stepperBtnDisabled,
                    ]}
                  >
                    <Feather name="minus" size={14} color={colors.forest} />
                  </View>
                </Pressable>
                <Text style={styles.stepperValue}>{editAdults}</Text>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Increase adults"
                  disabled={editAdults >= maxGuests}
                  onPress={() => setEditAdults((prev) => Math.min(maxGuests, prev + 1))}
                >
                  <View
                    style={[
                      styles.stepperBtn,
                      editAdults >= maxGuests && styles.stepperBtnDisabled,
                    ]}
                  >
                    <Feather name="plus" size={14} color={colors.forest} />
                  </View>
                </Pressable>
              </View>
            </View>
          </View>

          {editError ? <Text style={styles.editErrorText}>{editError}</Text> : null}
        </ScrollView>
      </HotelBottomSheet>

      <DateRangeSheet
        visible={activeSheet === 'dates'}
        checkIn={editCheckIn}
        checkOut={editCheckOut}
        title="Select Dates"
        footerHint={null}
        onClose={() => setActiveSheet('edit')}
        onApply={(nextCheckIn, nextCheckOut) => {
          setEditCheckIn(nextCheckIn);
          setEditCheckOut(nextCheckOut ?? addDays(nextCheckIn, 1));
          setActiveSheet('edit');
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.background,
  },
  listContent: {
    paddingTop: 10,
    paddingBottom: 36,
    maxWidth: 560,
    width: '100%',
    alignSelf: 'center',
    gap: 18,
  },
  headerBlock: {
    marginBottom: 2,
  },
  backPressable: {
    alignSelf: 'flex-start',
    marginBottom: 8,
  },
  backRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 4,
  },
  backLabel: {
    fontFamily: fontFamily.manrope.medium,
    fontSize: 13,
    color: colors.forest,
  },
  title: {
    fontFamily: fontFamily.cormorant.medium,
    fontSize: 32,
    lineHeight: 36,
    color: colors.forest,
  },
  summaryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 6,
  },
  subtitle: {
    fontFamily: fontFamily.manrope.regular,
    fontSize: 13,
    color: colors.muted,
  },
  editText: {
    fontFamily: fontFamily.manrope.semibold,
    fontSize: 13,
    color: colors.forest,
    textDecorationLine: 'underline',
  },
  controlsBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 10,
    marginTop: 16,
  },
  controlsLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
    flexShrink: 1,
  },
  controlPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 9,
  },
  controlPillCompact: {
    paddingHorizontal: 11,
    paddingVertical: 8,
  },
  pillPressed: {
    opacity: 0.78,
  },
  controlPillText: {
    fontFamily: fontFamily.manrope.medium,
    fontSize: 13,
    color: colors.forest,
    maxWidth: 185,
  },
  filterBadge: {
    minWidth: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: colors.forest,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 5,
  },
  filterBadgeText: {
    fontFamily: fontFamily.manrope.semibold,
    fontSize: 11,
    color: '#FFFFFF',
  },
  countText: {
    fontFamily: fontFamily.manrope.regular,
    fontSize: 13,
    color: colors.muted,
  },
  cardPressed: {
    opacity: 0.94,
  },
  hotelCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.border,
    overflow: 'hidden',
    shadowColor: '#1B2915',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.05,
    shadowRadius: 12,
    elevation: 2,
  },
  imageWrap: {
    position: 'relative',
    width: '100%',
    height: 204,
    backgroundColor: '#E5E4E0',
  },
  cardImage: {
    width: '100%',
    height: '100%',
  },
  imagePlaceholder: {
    width: '100%',
    height: '100%',
    backgroundColor: '#E5E4E0',
    alignItems: 'center',
    justifyContent: 'center',
  },
  heartButton: {
    position: 'absolute',
    top: 12,
    right: 12,
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(255, 255, 255, 0.92)',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#1B2915',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.12,
    shadowRadius: 6,
    elevation: 3,
  },
  heartButtonPressed: {
    transform: [{ scale: 0.93 }],
  },
  cardBody: {
    paddingHorizontal: 18,
    paddingTop: 16,
    paddingBottom: 18,
  },
  hotelName: {
    fontFamily: fontFamily.cormorant.medium,
    fontSize: 24,
    lineHeight: 28,
    color: colors.forest,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 6,
  },
  ratingInline: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  ratingText: {
    fontFamily: fontFamily.manrope.semibold,
    fontSize: 13,
    color: colors.forest,
  },
  metaDot: {
    fontFamily: fontFamily.manrope.regular,
    fontSize: 13,
    color: colors.muted,
  },
  locationText: {
    flex: 1,
    fontFamily: fontFamily.manrope.regular,
    fontSize: 13,
    color: colors.muted,
  },
  tagsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 12,
  },
  neutralTag: {
    backgroundColor: '#F3F1EC',
    borderRadius: 6,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  neutralTagText: {
    fontFamily: fontFamily.manrope.medium,
    fontSize: 12,
    color: colors.fieldLabel,
  },
  refundableTag: {
    backgroundColor: '#EFE6D5',
    borderRadius: 6,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  refundableTagText: {
    fontFamily: fontFamily.manrope.medium,
    fontSize: 12,
    color: colors.forest,
  },
  cardDivider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: colors.border,
    marginVertical: 14,
  },
  priceFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  priceCol: {
    flex: 1,
    gap: 2,
  },
  totalCaption: {
    fontFamily: fontFamily.manrope.semibold,
    fontSize: 10,
    letterSpacing: 0.9,
    color: colors.muted,
  },
  totalPrice: {
    fontFamily: fontFamily.cormorant.medium,
    fontSize: 28,
    lineHeight: 32,
    color: colors.forest,
    marginTop: 1,
  },
  nightlyLine: {
    fontFamily: fontFamily.manrope.regular,
    fontSize: 12,
    color: colors.muted,
    marginTop: 1,
  },
  payAtPropertyText: {
    fontFamily: fontFamily.manrope.regular,
    fontSize: 12,
    color: colors.muted,
    marginTop: 2,
  },
  chevronWell: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  endFooterText: {
    textAlign: 'center',
    fontFamily: fontFamily.manrope.regular,
    fontSize: 12,
    color: colors.muted,
    paddingVertical: 14,
  },
  emptyCard: {
    marginTop: 12,
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 28,
    alignItems: 'center',
    gap: 8,
  },
  emptyTitle: {
    fontFamily: fontFamily.manrope.semibold,
    fontSize: 15,
    color: colors.forest,
  },
  emptySubtitle: {
    fontFamily: fontFamily.manrope.regular,
    fontSize: 13,
    color: colors.muted,
    textAlign: 'center',
  },
  emptyResetBtn: {
    marginTop: 8,
    backgroundColor: colors.forest,
    borderRadius: 999,
    paddingHorizontal: 18,
    paddingVertical: 9,
  },
  emptyResetText: {
    fontFamily: fontFamily.manrope.semibold,
    fontSize: 13,
    color: colors.sand,
  },
  modalOptionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingVertical: 14,
    paddingHorizontal: 4,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  modalOptionRowSelected: {
    backgroundColor: '#FAF8F4',
    borderRadius: 10,
    paddingHorizontal: 10,
  },
  modalOptionRowLast: {
    borderBottomWidth: 0,
  },
  modalOptionCopy: {
    flex: 1,
    gap: 2,
  },
  modalOptionText: {
    fontFamily: fontFamily.manrope.medium,
    fontSize: 15,
    color: colors.forest,
  },
  modalOptionTextSelected: {
    fontFamily: fontFamily.manrope.semibold,
  },
  modalOptionSub: {
    fontFamily: fontFamily.manrope.regular,
    fontSize: 12,
    color: colors.muted,
  },
  radioOuter: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 1.5,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  radioOuterActive: {
    borderColor: colors.forest,
  },
  radioInner: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: colors.forest,
  },
  filterSectionLabel: {
    fontFamily: fontFamily.manrope.semibold,
    fontSize: 11,
    letterSpacing: 0.9,
    color: colors.muted,
    marginTop: 8,
    marginBottom: 10,
  },
  filterChipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 14,
  },
  filterChip: {
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 16,
    paddingVertical: 9,
    backgroundColor: '#FFFFFF',
  },
  filterChipActive: {
    backgroundColor: colors.forest,
    borderColor: colors.forest,
  },
  filterChipText: {
    fontFamily: fontFamily.manrope.medium,
    fontSize: 13,
    color: colors.forest,
  },
  filterChipTextActive: {
    color: colors.sand,
  },
  toggleRowPressable: {
    marginBottom: 12,
  },
  checkbox: {
    width: 22,
    height: 22,
    borderRadius: 6,
    borderWidth: 1.5,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FFFFFF',
  },
  checkboxChecked: {
    backgroundColor: colors.forest,
    borderColor: colors.forest,
  },
  filterActionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  resetBtn: {
    paddingVertical: 12,
    paddingHorizontal: 10,
  },
  resetText: {
    fontFamily: fontFamily.manrope.medium,
    fontSize: 14,
    color: colors.muted,
  },
  applyPressable: {
    flex: 1,
  },
  applyButton: {
    backgroundColor: colors.forest,
    borderRadius: 999,
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 20,
  },
  applyButtonDisabled: {
    opacity: 0.7,
  },
  applyButtonText: {
    fontFamily: fontFamily.manrope.semibold,
    fontSize: 14,
    color: colors.sand,
  },
  editInputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#FAF8F4',
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 12,
    paddingHorizontal: 14,
    minHeight: 46,
    marginBottom: 10,
  },
  editInput: {
    flex: 1,
    fontFamily: fontFamily.manrope.medium,
    fontSize: 14,
    color: colors.forest,
    paddingVertical: 10,
  },
  editDateCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    backgroundColor: '#FAF8F4',
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    marginBottom: 10,
  },
  editDateCol: {
    flex: 1,
    gap: 2,
  },
  editDateCaption: {
    fontFamily: fontFamily.manrope.semibold,
    fontSize: 10,
    letterSpacing: 0.8,
    color: colors.muted,
  },
  editDateValue: {
    fontFamily: fontFamily.manrope.medium,
    fontSize: 14,
    color: colors.forest,
  },
  editStepperCard: {
    backgroundColor: '#FAF8F4',
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 4,
    marginBottom: 10,
  },
  editStepperRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 10,
    gap: 12,
  },
  editStepperDivider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: colors.border,
  },
  stepperControls: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  stepperBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepperBtnDisabled: {
    opacity: 0.35,
  },
  stepperValue: {
    minWidth: 20,
    textAlign: 'center',
    fontFamily: fontFamily.manrope.semibold,
    fontSize: 15,
    color: colors.forest,
  },
  editErrorText: {
    fontFamily: fontFamily.manrope.medium,
    fontSize: 12,
    color: '#8B2635',
    marginTop: 4,
    marginBottom: 8,
  },
});
