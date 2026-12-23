import Feather from '@expo/vector-icons/Feather';
import { differenceInCalendarDays, format, parseISO } from 'date-fns';
import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import {
  FlatList,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { setSelectedHotelForDetails } from '@/features/hotel-booking/api/hotelDetails';
import {
  getLastHotelSearchSession,
  parseRateAmount,
  type HotelSearchItem,
} from '@/features/hotel-booking/api/hotelSearch';
import { homeContentInset } from '@/features/home/layout/homeContentInset';
import { colors } from '@/ui/tokens/colors';
import { fontFamily } from '@/ui/tokens/typography';

type SortOption = 'recommended' | 'price_asc' | 'price_desc' | 'stars_desc';

const SORT_OPTIONS: { id: SortOption; label: string }[] = [
  { id: 'recommended', label: 'Recommended' },
  { id: 'price_asc', label: 'Price: Low to High' },
  { id: 'price_desc', label: 'Price: High to Low' },
  { id: 'stars_desc', label: 'Star Rating' },
];

function formatCurrency(
  value: string | number | null | undefined,
  currency = 'USD',
): string | null {
  const numeric = parseRateAmount(value);
  if (numeric === null) return null;
  const symbol = currency === 'USD' ? '$' : `${currency} `;
  return `${symbol}${numeric.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function shortCityName(label: string): string {
  const firstPart = label.split(',')[0]?.trim();
  return firstPart || label;
}

function HotelCardImage({ uri }: { uri?: string }) {
  const [failed, setFailed] = useState(false);

  if (!uri || failed) {
    return (
      <View style={styles.imagePlaceholder}>
        <Feather name="image" size={24} color={colors.muted} />
      </View>
    );
  }

  return (
    <Image
      source={{ uri }}
      style={styles.cardImage}
      contentFit="cover"
      transition={200}
      onError={() => setFailed(true)}
    />
  );
}

export function HotelResultsScreen() {
  const router = useRouter();
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const inset = useMemo(() => homeContentInset(width), [width]);

  const [sortBy, setSortBy] = useState<SortOption>('recommended');
  const [sortModalVisible, setSortModalVisible] = useState(false);

  const [filterModalVisible, setFilterModalVisible] = useState(false);
  const [refundableOnly, setRefundableOnly] = useState(false);
  const [selectedPropertyType, setSelectedPropertyType] = useState<'ALL' | 'HOTEL' | 'RESORT'>(
    'ALL',
  );

  const session = getLastHotelSearchSession();
  const response = session?.response ?? null;
  const rawHotels = useMemo(() => response?.hotels ?? [], [response]);

  const activeFilterCount = (refundableOnly ? 1 : 0) + (selectedPropertyType !== 'ALL' ? 1 : 0);

  const displayedHotels = useMemo(() => {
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
  }, [rawHotels, refundableOnly, selectedPropertyType, sortBy]);

  const summaryLine = useMemo(() => {
    if (!session) return '';
    const { checkInDate, checkOutDate, occupancies } = session.params;
    const start = parseISO(checkInDate);
    const end = parseISO(checkOutDate);
    const nights = Math.max(1, differenceInCalendarDays(end, start));
    const totalAdults = occupancies.reduce((sum, occ) => sum + occ.adults, 0);
    return `${format(start, 'd MMM')} – ${format(end, 'd MMM')} · ${nights} ${nights === 1 ? 'night' : 'nights'} · ${totalAdults} ${totalAdults === 1 ? 'adult' : 'adults'}`;
  }, [session]);

  const cityTitle = session ? `Hotels in ${shortCityName(session.destinationLabel)}` : 'Hotels';
  const currentSortLabel = SORT_OPTIONS.find((opt) => opt.id === sortBy)?.label ?? 'Recommended';

  const renderHotelCard = ({ item }: { item: HotelSearchItem }) => {
    const rate = item.bestRate;
    const currency = rate?.currency ?? 'USD';
    const totalFormatted = formatCurrency(rate?.total, currency);
    const avgNightlyFormatted = formatCurrency(rate?.avgNightly, currency);
    const payAtPropertyAmount = parseRateAmount(rate?.payAtProperty);
    const payAtPropertyFormatted =
      payAtPropertyAmount && payAtPropertyAmount > 0
        ? formatCurrency(payAtPropertyAmount, currency)
        : null;

    const starCount = Math.min(5, Math.max(0, Math.round(item.starRating ?? 0)));
    const propertyTag = item.propertyType?.trim().toUpperCase();
    const paymentTag = rate?.paymentModel?.trim().toUpperCase();
    const isRefundable = Boolean(rate?.isRefundable);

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
      >
        <View style={styles.hotelCard}>
          <HotelCardImage uri={item.thumbnails?.[0]} />

          <View style={styles.cardBody}>
            <Text style={styles.hotelName} numberOfLines={2}>
              {item.name}
            </Text>

            {starCount > 0 ? (
              <View style={styles.starsRow} accessibilityLabel={`${starCount} star hotel`}>
                {Array.from({ length: starCount }).map((_, idx) => (
                  <Feather key={`star-${idx}`} name="star" size={13} color={colors.forest} />
                ))}
              </View>
            ) : null}

            <View style={styles.tagsRow}>
              {propertyTag ? (
                <View style={styles.neutralTag}>
                  <Text style={styles.neutralTagText}>{propertyTag}</Text>
                </View>
              ) : null}
              {paymentTag ? (
                <View style={styles.neutralTag}>
                  <Text style={styles.neutralTagText}>{paymentTag}</Text>
                </View>
              ) : null}
              {isRefundable ? (
                <View style={styles.refundableTag}>
                  <Text style={styles.refundableTagText}>REFUNDABLE</Text>
                </View>
              ) : null}
            </View>

            <View style={styles.cardDivider} />

            <View style={styles.priceFooter}>
              <View style={styles.priceCol}>
                <Text style={styles.fromLabel}>FROM</Text>
                <View style={styles.priceMainRow}>
                  <Text style={styles.totalPrice}>{totalFormatted ?? '—'}</Text>
                  {avgNightlyFormatted ? (
                    <Text style={styles.nightlyPrice}>{avgNightlyFormatted} per night</Text>
                  ) : null}
                </View>
                {payAtPropertyFormatted ? (
                  <Text style={styles.payAtPropertyText}>
                    {payAtPropertyFormatted} payable at the hotel
                  </Text>
                ) : null}
              </View>

              <Feather name="chevron-right" size={16} color={colors.muted} />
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
          { paddingHorizontal: inset, paddingBottom: insets.bottom + 36 },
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
                <Feather name="chevron-left" size={17} color={colors.forest} />
                <Text style={styles.backLabel}>Back</Text>
              </View>
            </Pressable>

            <View style={styles.titleRow}>
              <Text style={styles.title} numberOfLines={1}>
                {cityTitle}
              </Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Edit search"
                onPress={() => router.back()}
              >
                <Text style={styles.editText}>Edit</Text>
              </Pressable>
            </View>

            {summaryLine ? <Text style={styles.subtitle}>{summaryLine}</Text> : null}

            <View style={styles.controlsRow}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Sort by ${currentSortLabel}`}
                onPress={() => setSortModalVisible(true)}
              >
                <View style={styles.controlPill}>
                  <Text style={styles.controlPillText}>Sort: {currentSortLabel}</Text>
                  <Feather name="chevron-down" size={14} color={colors.forest} />
                </View>
              </Pressable>

              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Filter hotels"
                onPress={() => setFilterModalVisible(true)}
              >
                <View style={styles.controlPill}>
                  <Text style={styles.controlPillText}>Filter</Text>
                  {activeFilterCount > 0 ? (
                    <View style={styles.filterBadge}>
                      <Text style={styles.filterBadgeText}>{activeFilterCount}</Text>
                    </View>
                  ) : null}
                </View>
              </Pressable>
            </View>
          </View>
        }
        ListEmptyComponent={
          <View style={styles.emptyCard}>
            <Feather name="inbox" size={24} color={colors.muted} />
            <Text style={styles.emptyTitle}>
              {response ? 'No hotels match these filters' : 'No search results yet'}
            </Text>
            <Text style={styles.emptySubtitle}>
              {response
                ? 'Try adjusting your filters or search criteria.'
                : 'Go back to search for available hotels.'}
            </Text>
          </View>
        }
        ListFooterComponent={
          displayedHotels.length > 0 && !response?.hasMore ? (
            <Text style={styles.endFooterText}>You have seen all hotels</Text>
          ) : null
        }
      />

      {/* Sort Modal */}
      <Modal
        visible={sortModalVisible}
        transparent
        animationType="slide"
        onRequestClose={() => setSortModalVisible(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalSheet}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Sort hotels</Text>
              <Pressable onPress={() => setSortModalVisible(false)}>
                <Feather name="x" size={20} color={colors.forest} />
              </Pressable>
            </View>

            {SORT_OPTIONS.map((option) => {
              const selected = option.id === sortBy;
              return (
                <Pressable
                  key={option.id}
                  onPress={() => {
                    setSortBy(option.id);
                    setSortModalVisible(false);
                  }}
                >
                  <View style={styles.modalOptionRow}>
                    <Text
                      style={[styles.modalOptionText, selected && styles.modalOptionTextSelected]}
                    >
                      {option.label}
                    </Text>
                    {selected ? <Feather name="check" size={16} color={colors.forest} /> : null}
                  </View>
                </Pressable>
              );
            })}
          </View>
        </View>
      </Modal>

      {/* Filter Modal */}
      <Modal
        visible={filterModalVisible}
        transparent
        animationType="slide"
        onRequestClose={() => setFilterModalVisible(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalSheet}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Filter hotels</Text>
              <Pressable onPress={() => setFilterModalVisible(false)}>
                <Feather name="x" size={20} color={colors.forest} />
              </Pressable>
            </View>

            <Text style={styles.filterSectionLabel}>PROPERTY TYPE</Text>
            <View style={styles.filterChipRow}>
              {(['ALL', 'HOTEL', 'RESORT'] as const).map((type) => {
                const active = selectedPropertyType === type;
                return (
                  <Pressable key={type} onPress={() => setSelectedPropertyType(type)}>
                    <View style={[styles.filterChip, active && styles.filterChipActive]}>
                      <Text style={[styles.filterChipText, active && styles.filterChipTextActive]}>
                        {type === 'ALL' ? 'All' : type === 'HOTEL' ? 'Hotel' : 'Resort'}
                      </Text>
                    </View>
                  </Pressable>
                );
              })}
            </View>

            <Pressable
              onPress={() => setRefundableOnly((prev) => !prev)}
              style={styles.toggleRowPressable}
            >
              <View style={styles.modalOptionRow}>
                <Text style={styles.modalOptionText}>Refundable rates only</Text>
                <View style={[styles.checkbox, refundableOnly && styles.checkboxChecked]}>
                  {refundableOnly ? <Feather name="check" size={13} color={colors.sand} /> : null}
                </View>
              </View>
            </Pressable>

            <View style={styles.filterActionsRow}>
              <Pressable
                onPress={() => {
                  setSelectedPropertyType('ALL');
                  setRefundableOnly(false);
                }}
              >
                <Text style={styles.resetText}>Reset</Text>
              </Pressable>
              <Pressable onPress={() => setFilterModalVisible(false)}>
                <View style={styles.applyButton}>
                  <Text style={styles.applyButtonText}>Apply</Text>
                </View>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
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
    gap: 16,
  },
  headerBlock: {
    marginBottom: 4,
  },
  backPressable: {
    alignSelf: 'flex-start',
    marginBottom: 8,
  },
  backRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingVertical: 4,
  },
  backLabel: {
    fontFamily: fontFamily.manrope.medium,
    fontSize: 13,
    color: colors.forest,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: 12,
  },
  title: {
    flex: 1,
    fontFamily: fontFamily.cormorant.regular,
    fontSize: 30,
    lineHeight: 34,
    color: colors.forest,
  },
  editText: {
    fontFamily: fontFamily.manrope.medium,
    fontSize: 13,
    color: colors.forest,
  },
  subtitle: {
    marginTop: 4,
    fontFamily: fontFamily.manrope.regular,
    fontSize: 13,
    color: colors.muted,
  },
  controlsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: 14,
  },
  controlPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#E5E2DC',
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  controlPillText: {
    fontFamily: fontFamily.manrope.medium,
    fontSize: 13,
    color: colors.forest,
  },
  filterBadge: {
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: colors.forest,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 5,
  },
  filterBadgeText: {
    fontFamily: fontFamily.manrope.semibold,
    fontSize: 10,
    color: colors.sand,
  },
  hotelCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    overflow: 'hidden',
  },
  cardImage: {
    width: '100%',
    height: 190,
    backgroundColor: '#E5E4E0',
  },
  imagePlaceholder: {
    width: '100%',
    height: 190,
    backgroundColor: '#E5E4E0',
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardBody: {
    paddingHorizontal: 18,
    paddingTop: 16,
    paddingBottom: 16,
  },
  hotelName: {
    fontFamily: fontFamily.cormorant.medium,
    fontSize: 22,
    lineHeight: 26,
    color: colors.forest,
  },
  starsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 6,
  },
  tagsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 10,
  },
  neutralTag: {
    backgroundColor: '#E8E6E1',
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  neutralTagText: {
    fontFamily: fontFamily.manrope.semibold,
    fontSize: 10,
    letterSpacing: 0.7,
    color: colors.fieldLabel,
  },
  refundableTag: {
    backgroundColor: '#EFE4CE',
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  refundableTagText: {
    fontFamily: fontFamily.manrope.semibold,
    fontSize: 10,
    letterSpacing: 0.7,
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
  },
  fromLabel: {
    fontFamily: fontFamily.manrope.semibold,
    fontSize: 10,
    letterSpacing: 0.8,
    color: colors.muted,
  },
  priceMainRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 3,
  },
  totalPrice: {
    fontFamily: fontFamily.cormorant.medium,
    fontSize: 23,
    lineHeight: 26,
    color: colors.forest,
  },
  nightlyPrice: {
    fontFamily: fontFamily.manrope.regular,
    fontSize: 12,
    color: colors.muted,
  },
  payAtPropertyText: {
    marginTop: 3,
    fontFamily: fontFamily.manrope.regular,
    fontSize: 12,
    color: colors.muted,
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
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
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
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(27, 41, 21, 0.38)',
    justifyContent: 'flex-end',
  },
  modalSheet: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    paddingHorizontal: 20,
    paddingTop: 18,
    paddingBottom: 28,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 14,
  },
  modalTitle: {
    fontFamily: fontFamily.manrope.semibold,
    fontSize: 16,
    color: colors.forest,
  },
  modalOptionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  modalOptionText: {
    fontFamily: fontFamily.manrope.regular,
    fontSize: 15,
    color: colors.forest,
  },
  modalOptionTextSelected: {
    fontFamily: fontFamily.manrope.semibold,
  },
  filterSectionLabel: {
    fontFamily: fontFamily.manrope.semibold,
    fontSize: 11,
    letterSpacing: 0.8,
    color: colors.muted,
    marginBottom: 10,
  },
  filterChipRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 12,
  },
  filterChip: {
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 14,
    paddingVertical: 8,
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
    marginBottom: 16,
  },
  checkbox: {
    width: 22,
    height: 22,
    borderRadius: 6,
    borderWidth: 1,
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
    marginTop: 6,
  },
  resetText: {
    fontFamily: fontFamily.manrope.medium,
    fontSize: 14,
    color: colors.muted,
  },
  applyButton: {
    backgroundColor: colors.forest,
    borderRadius: 12,
    paddingHorizontal: 22,
    paddingVertical: 11,
  },
  applyButtonText: {
    fontFamily: fontFamily.manrope.semibold,
    fontSize: 14,
    color: colors.sand,
  },
});
