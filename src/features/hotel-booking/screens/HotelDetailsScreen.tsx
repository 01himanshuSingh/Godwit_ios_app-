import Feather from '@expo/vector-icons/Feather';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { useQuery } from '@tanstack/react-query';
import { differenceInCalendarDays, parseISO } from 'date-fns';
import { Image } from 'expo-image';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import {
  FlatList,
  Linking,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native';

import {
  getHotelDetails,
  getSelectedHotelForDetails,
} from '@/features/hotel-booking/api/hotelDetails';
import {
  getLastHotelSearchSession,
  parseRateAmount,
  type HotelAddress,
} from '@/features/hotel-booking/api/hotelSearch';
import { HotelSearchStateCard } from '@/features/hotel-booking/components/HotelSearchStateCard';
import { homeContentInset } from '@/features/home/layout/homeContentInset';
import { ScreenBootLoader } from '@/ui/loading';
import { colors } from '@/ui/tokens/colors';
import { fontFamily } from '@/ui/tokens/typography';

function formatAddress(address?: HotelAddress | null): string {
  if (!address) return '';
  const parts = [
    address.line1,
    address.line2,
    address.city,
    [address.stateProvinceCode, address.postalCode].filter(Boolean).join(' '),
  ]
    .map((p) => (p ?? '').trim())
    .filter(Boolean);
  return parts.join(', ');
}

function extractDescriptionText(
  descriptions?: Record<string, string | null | undefined> | string | null,
): string {
  if (!descriptions) return '';
  if (typeof descriptions === 'string') return descriptions.trim();
  return Object.values(descriptions)
    .map((v) => (typeof v === 'string' ? v.trim() : ''))
    .filter(Boolean)
    .join('\n\n');
}

function extractPoliciesList(
  policies?: Record<string, string | null | undefined> | string | null,
): { title: string; body: string }[] {
  if (!policies) return [];
  if (typeof policies === 'string') {
    const trimmed = policies.trim();
    return trimmed ? [{ title: 'Hotel policies', body: trimmed }] : [];
  }
  return Object.entries(policies)
    .map(([key, value]) => ({
      title: key
        .replace(/([A-Z])/g, ' $1')
        .replace(/_/g, ' ')
        .trim()
        .replace(/^\w/, (c) => c.toUpperCase()),
      body: typeof value === 'string' ? value.trim() : '',
    }))
    .filter((entry) => entry.body.length > 0);
}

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

function amenityIconName(code: string): keyof typeof MaterialCommunityIcons.glyphMap {
  const c = code.toLowerCase();
  if (c.includes('pool')) return 'swim';
  if (c.includes('wifi') || c.includes('wi_fi')) return 'wifi';
  if (c.includes('fitness') || c.includes('gym') || c.includes('health_club')) return 'dumbbell';
  if (c.includes('spa')) return 'spa-outline';
  if (c.includes('restaurant') || c.includes('dining') || c.includes('breakfast')) {
    return 'silverware-fork-knife';
  }
  if (c.includes('parking')) return 'parking';
  if (c.includes('bar') || c.includes('cafe')) return 'glass-cocktail';
  if (c.includes('pet')) return 'paw-outline';
  if (c.includes('beach')) return 'beach';
  return 'check-circle-outline';
}

export function HotelDetailsScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ hotelId?: string }>();
  const hotelId = typeof params.hotelId === 'string' ? params.hotelId : '';

  const { width } = useWindowDimensions();
  const inset = useMemo(() => homeContentInset(width), [width]);
  const galleryWidth = Math.min(width, 560) - inset * 2;

  const selectedFromSearch = getSelectedHotelForDetails();
  const searchSession = getLastHotelSearchSession();

  const [activePhotoIndex, setActivePhotoIndex] = useState(0);
  const [aboutExpanded, setAboutExpanded] = useState(false);
  const [showAllAmenities, setShowAllAmenities] = useState(false);
  const [policiesModalVisible, setPoliciesModalVisible] = useState(false);

  const detailsQuery = useQuery({
    queryKey: ['hotel-booking', 'details', hotelId],
    queryFn: () => getHotelDetails(hotelId),
    enabled: Boolean(hotelId),
    retry: 1,
  });

  const details = detailsQuery.data ?? null;
  const isLoading = detailsQuery.isPending;
  const error = !hotelId
    ? 'Missing hotel ID.'
    : detailsQuery.isError
      ? (detailsQuery.error as { message?: string } | null)?.message ||
        'Unable to load hotel details.'
      : null;

  const images = useMemo(() => {
    const list = details?.images?.filter(Boolean) ?? [];
    if (list.length > 0) return list;
    return selectedFromSearch?.thumbnails?.filter(Boolean) ?? [];
  }, [details?.images, selectedFromSearch?.thumbnails]);

  const addressText = useMemo(
    () => formatAddress(details?.address ?? selectedFromSearch?.address),
    [details?.address, selectedFromSearch?.address],
  );
  const location = details?.location ?? selectedFromSearch?.location ?? null;
  const aboutText = useMemo(
    () => extractDescriptionText(details?.descriptions),
    [details?.descriptions],
  );
  const amenities = useMemo(
    () => details?.amenities ?? selectedFromSearch?.amenities ?? [],
    [details?.amenities, selectedFromSearch?.amenities],
  );
  const visibleAmenities = showAllAmenities ? amenities : amenities.slice(0, 6);
  const policiesList = useMemo(() => extractPoliciesList(details?.policies), [details?.policies]);

  const checkIn = details?.checkIn ?? null;
  const checkOut = details?.checkOut ?? null;
  const hasCheckInOut = Boolean(checkIn?.startTime || checkOut?.time);

  const starCount = Math.min(
    5,
    Math.max(0, Math.round(details?.starRating ?? selectedFromSearch?.starRating ?? 0)),
  );
  const propertyType = (details?.propertyType ?? selectedFromSearch?.propertyType ?? '')
    .trim()
    .toUpperCase();

  const nights = useMemo(() => {
    if (!searchSession) return null;
    const start = parseISO(searchSession.params.checkInDate);
    const end = parseISO(searchSession.params.checkOutDate);
    return Math.max(1, differenceInCalendarDays(end, start));
  }, [searchSession]);

  const fromPrice = useMemo(() => {
    const rate = selectedFromSearch?.bestRate;
    if (!rate) return null;
    return formatCurrency(rate.total, rate.currency ?? 'USD');
  }, [selectedFromSearch]);

  const handleGalleryScroll = useCallback(
    (e: NativeSyntheticEvent<NativeScrollEvent>) => {
      if (galleryWidth <= 0) return;
      const idx = Math.round(e.nativeEvent.contentOffset.x / galleryWidth);
      setActivePhotoIndex(Math.max(0, Math.min(images.length - 1, idx)));
    },
    [galleryWidth, images.length],
  );

  const handleOpenMap = useCallback(() => {
    if (!location) return;
    const label = encodeURIComponent(details?.name || selectedFromSearch?.name || 'Hotel');
    const url =
      Platform.OS === 'ios'
        ? `maps:0,0?q=${label}@${location.lat},${location.lng}`
        : `geo:${location.lat},${location.lng}?q=${location.lat},${location.lng}(${label})`;
    void Linking.openURL(url);
  }, [details?.name, location, selectedFromSearch?.name]);

  const handleChooseRoom = useCallback(() => {
    if (!hotelId) return;
    router.push({
      pathname: '/hotel-rooms/[hotelId]',
      params: {
        hotelId,
        hotelName: details?.name || selectedFromSearch?.name || '',
      },
    });
  }, [details?.name, hotelId, router, selectedFromSearch?.name]);

  if (isLoading) {
    return <ScreenBootLoader accessibilityLabel="Loading hotel details" />;
  }

  return (
    <View style={styles.root}>
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={[styles.scrollContent, { paddingHorizontal: inset }]}
        showsVerticalScrollIndicator={false}
      >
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

        {error ? (
          <HotelSearchStateCard
            variant="error"
            title={'We could not load hotel\ndetails right now'}
            onRetry={() => void detailsQuery.refetch()}
            isRetrying={detailsQuery.isFetching}
          />
        ) : (
          <>
            {/* Photo Gallery */}
            <View style={styles.galleryContainer}>
              {images.length > 0 ? (
                <>
                  <FlatList
                    data={images}
                    horizontal
                    pagingEnabled
                    showsHorizontalScrollIndicator={false}
                    keyExtractor={(uri, idx) => `${uri}-${idx}`}
                    onMomentumScrollEnd={handleGalleryScroll}
                    renderItem={({ item }) => (
                      <Image
                        source={{ uri: item }}
                        style={[styles.galleryImage, { width: galleryWidth }]}
                        contentFit="cover"
                        transition={200}
                      />
                    )}
                  />
                  {images.length > 1 ? (
                    <View style={styles.dotsRow}>
                      {images.slice(0, 5).map((_, idx) => (
                        <View
                          key={`dot-${idx}`}
                          style={[
                            styles.dot,
                            idx === Math.min(activePhotoIndex, 4) && styles.dotActive,
                          ]}
                        />
                      ))}
                    </View>
                  ) : null}
                  <View style={styles.counterPill}>
                    <Text style={styles.counterText}>
                      {activePhotoIndex + 1} / {images.length}
                    </Text>
                  </View>
                </>
              ) : (
                <View style={styles.galleryPlaceholder}>
                  <Feather name="image" size={28} color={colors.muted} />
                </View>
              )}
            </View>

            {/* Title, Stars & Property Type */}
            <Text style={styles.hotelTitle}>
              {details?.name || selectedFromSearch?.name || 'Hotel'}
            </Text>

            <View style={styles.metaRow}>
              {starCount > 0 ? (
                <View style={styles.starsRow}>
                  {Array.from({ length: starCount }).map((_, idx) => (
                    <Feather key={`star-${idx}`} name="star" size={14} color={colors.forest} />
                  ))}
                </View>
              ) : null}
              {propertyType ? (
                <View style={styles.typePill}>
                  <Text style={styles.typePillText}>{propertyType}</Text>
                </View>
              ) : null}
            </View>

            {/* Location Card */}
            {addressText || location ? (
              <View style={styles.sectionCard}>
                <Text style={styles.sectionLabel}>LOCATION</Text>
                {addressText ? <Text style={styles.addressText}>{addressText}</Text> : null}
                {location ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Open hotel location in maps"
                    onPress={handleOpenMap}
                    style={styles.mapPressable}
                  >
                    <View style={styles.mapPreview}>
                      <View style={styles.mapGridLineH1} />
                      <View style={styles.mapGridLineH2} />
                      <View style={styles.mapGridLineV1} />
                      <View style={styles.mapGridLineV2} />
                      <View style={styles.mapPinCircle}>
                        <Feather name="map-pin" size={16} color={colors.sand} />
                      </View>
                    </View>
                  </Pressable>
                ) : null}
              </View>
            ) : null}

            {/* About Card */}
            {aboutText ? (
              <View style={styles.sectionCard}>
                <Text style={styles.sectionLabel}>ABOUT</Text>
                <Text style={styles.aboutText} numberOfLines={aboutExpanded ? undefined : 4}>
                  {aboutText}
                </Text>
                {aboutText.length > 160 ? (
                  <Pressable onPress={() => setAboutExpanded((prev) => !prev)}>
                    <Text style={styles.readMoreText}>
                      {aboutExpanded ? 'Show Less' : 'Read More'}
                    </Text>
                  </Pressable>
                ) : null}
              </View>
            ) : null}

            {/* Amenities Card */}
            {amenities.length > 0 ? (
              <View style={styles.sectionCard}>
                <Text style={styles.sectionLabel}>AMENITIES</Text>
                <View style={styles.amenitiesWrap}>
                  {visibleAmenities.map((item) => (
                    <View key={item.code} style={styles.amenityChip}>
                      <MaterialCommunityIcons
                        name={amenityIconName(item.code)}
                        size={14}
                        color={colors.forest}
                      />
                      <Text style={styles.amenityChipText}>{item.label}</Text>
                    </View>
                  ))}
                </View>
                {amenities.length > 6 ? (
                  <Pressable onPress={() => setShowAllAmenities((prev) => !prev)}>
                    <Text style={styles.readMoreText}>
                      {showAllAmenities ? 'Show Fewer' : `Show All (${amenities.length})`}
                    </Text>
                  </Pressable>
                ) : null}
              </View>
            ) : null}

            {/* Check-in and Check-out Card */}
            {hasCheckInOut ? (
              <View style={styles.sectionCard}>
                <Text style={styles.sectionLabel}>CHECK-IN AND CHECK-OUT</Text>
                <View style={styles.checkInOutRow}>
                  <View style={[styles.checkCol, styles.checkColLeft]}>
                    <Text style={styles.subLabel}>CHECK-IN</Text>
                    <Text style={styles.timeText}>
                      {checkIn?.startTime
                        ? checkIn.endTime
                          ? `From ${checkIn.startTime} to ${checkIn.endTime}`
                          : `From ${checkIn.startTime}`
                        : '—'}
                    </Text>
                    {checkIn?.minAge ? (
                      <Text style={styles.timeSubText}>Minimum age {checkIn.minAge}</Text>
                    ) : null}
                  </View>
                  <View style={[styles.checkCol, styles.checkColRight]}>
                    <Text style={styles.subLabel}>CHECK-OUT</Text>
                    <Text style={styles.timeText}>
                      {checkOut?.time ? `Until ${checkOut.time}` : '—'}
                    </Text>
                  </View>
                </View>
              </View>
            ) : null}

            {/* Hotel Policies Row */}
            {policiesList.length > 0 ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="View hotel policies"
                onPress={() => setPoliciesModalVisible(true)}
              >
                <View style={styles.policiesRowCard}>
                  <Text style={styles.policiesRowLabel}>HOTEL POLICIES</Text>
                  <Feather name="chevron-right" size={17} color={colors.muted} />
                </View>
              </Pressable>
            ) : null}

            {/* Payment Info Line */}
            <Text style={styles.paymentNote}>
              Reserve in the Godwit app. Payment can be settled later.
            </Text>
            {details?.acceptedPaymentMethods && details.acceptedPaymentMethods.length > 0 ? (
              <Text style={styles.acceptedMethodsText}>
                Accepted: {details.acceptedPaymentMethods.join(' · ')}
              </Text>
            ) : null}
          </>
        )}
      </ScrollView>

      {/* Sticky Bottom Bar */}
      {!isLoading && !error ? (
        <View style={[styles.bottomBar, { paddingHorizontal: inset, paddingBottom: 24 }]}>
          <View style={styles.bottomPriceCol}>
            <Text style={styles.bottomFromLabel}>FROM</Text>
            <Text style={styles.bottomPrice}>{fromPrice ?? '—'}</Text>
            {nights ? (
              <Text style={styles.bottomNights}>
                for {nights} {nights === 1 ? 'night' : 'nights'}
              </Text>
            ) : null}
          </View>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Choose Room"
            onPress={handleChooseRoom}
          >
            <View style={styles.chooseRoomButton}>
              <Text style={styles.chooseRoomText}>Choose Room</Text>
            </View>
          </Pressable>
        </View>
      ) : null}

      {/* Policies Modal */}
      <Modal
        visible={policiesModalVisible}
        transparent
        animationType="slide"
        onRequestClose={() => setPoliciesModalVisible(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalSheet}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Hotel policies</Text>
              <Pressable onPress={() => setPoliciesModalVisible(false)}>
                <Feather name="x" size={20} color={colors.forest} />
              </Pressable>
            </View>
            <ScrollView showsVerticalScrollIndicator={false}>
              {policiesList.map((policy) => (
                <View key={policy.title} style={styles.policyBlock}>
                  <Text style={styles.policyTitle}>{policy.title}</Text>
                  <Text style={styles.policyBody}>{policy.body}</Text>
                </View>
              ))}
            </ScrollView>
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
  scroll: {
    flex: 1,
  },
  scrollContent: {
    paddingTop: 10,
    paddingBottom: 28,
    maxWidth: 560,
    width: '100%',
    alignSelf: 'center',
    gap: 14,
  },
  backPressable: {
    alignSelf: 'flex-start',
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
  loadingCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    paddingVertical: 48,
    alignItems: 'center',
    gap: 12,
  },
  loadingText: {
    fontFamily: fontFamily.manrope.regular,
    fontSize: 14,
    color: colors.muted,
  },
  galleryContainer: {
    borderRadius: 16,
    overflow: 'hidden',
    backgroundColor: '#E5E4E0',
    position: 'relative',
  },
  galleryImage: {
    height: 230,
    backgroundColor: '#E5E4E0',
  },
  galleryPlaceholder: {
    height: 230,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dotsRow: {
    position: 'absolute',
    bottom: 12,
    alignSelf: 'center',
    flexDirection: 'row',
    gap: 6,
    backgroundColor: 'rgba(27, 41, 21, 0.35)',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
  },
  dot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: 'rgba(255,255,255,0.45)',
  },
  dotActive: {
    backgroundColor: '#FFFFFF',
  },
  counterPill: {
    position: 'absolute',
    right: 12,
    bottom: 12,
    backgroundColor: 'rgba(27, 41, 21, 0.72)',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },
  counterText: {
    fontFamily: fontFamily.manrope.medium,
    fontSize: 11,
    color: '#FFFFFF',
  },
  hotelTitle: {
    fontFamily: fontFamily.cormorant.medium,
    fontSize: 28,
    lineHeight: 32,
    color: colors.forest,
    marginTop: 2,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: -6,
  },
  starsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  typePill: {
    backgroundColor: '#E5E2DC',
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  typePillText: {
    fontFamily: fontFamily.manrope.semibold,
    fontSize: 10,
    letterSpacing: 0.7,
    color: colors.fieldLabel,
  },
  sectionCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    padding: 18,
    gap: 10,
  },
  sectionLabel: {
    fontFamily: fontFamily.manrope.semibold,
    fontSize: 11,
    letterSpacing: 0.8,
    color: colors.muted,
  },
  addressText: {
    fontFamily: fontFamily.manrope.regular,
    fontSize: 14,
    lineHeight: 20,
    color: colors.forest,
  },
  mapPressable: {
    marginTop: 2,
  },
  mapPreview: {
    height: 112,
    borderRadius: 12,
    backgroundColor: '#E9E6DE',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  mapGridLineH1: {
    position: 'absolute',
    top: '34%',
    left: 0,
    right: 0,
    height: 1,
    backgroundColor: 'rgba(27,41,21,0.08)',
  },
  mapGridLineH2: {
    position: 'absolute',
    top: '68%',
    left: 0,
    right: 0,
    height: 1,
    backgroundColor: 'rgba(27,41,21,0.08)',
  },
  mapGridLineV1: {
    position: 'absolute',
    left: '32%',
    top: 0,
    bottom: 0,
    width: 1,
    backgroundColor: 'rgba(27,41,21,0.08)',
  },
  mapGridLineV2: {
    position: 'absolute',
    left: '68%',
    top: 0,
    bottom: 0,
    width: 1,
    backgroundColor: 'rgba(27,41,21,0.08)',
  },
  mapPinCircle: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: colors.forest,
    alignItems: 'center',
    justifyContent: 'center',
  },
  aboutText: {
    fontFamily: fontFamily.manrope.regular,
    fontSize: 14,
    lineHeight: 22,
    color: colors.forest,
  },
  readMoreText: {
    fontFamily: fontFamily.manrope.semibold,
    fontSize: 13,
    color: colors.muted,
    marginTop: 2,
  },
  amenitiesWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  amenityChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#EDECEA',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  amenityChipText: {
    fontFamily: fontFamily.manrope.medium,
    fontSize: 12,
    color: colors.forest,
  },
  checkInOutRow: {
    flexDirection: 'row',
    alignItems: 'stretch',
    marginTop: 2,
  },
  checkCol: {
    flex: 1,
    gap: 4,
  },
  checkColLeft: {
    paddingRight: 14,
    borderRightWidth: StyleSheet.hairlineWidth,
    borderRightColor: colors.border,
  },
  checkColRight: {
    paddingLeft: 14,
  },
  subLabel: {
    fontFamily: fontFamily.manrope.semibold,
    fontSize: 10,
    letterSpacing: 0.7,
    color: colors.muted,
  },
  timeText: {
    fontFamily: fontFamily.manrope.medium,
    fontSize: 15,
    lineHeight: 21,
    color: colors.forest,
  },
  timeSubText: {
    fontFamily: fontFamily.manrope.regular,
    fontSize: 12,
    color: colors.muted,
    marginTop: 2,
  },
  policiesRowCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    paddingHorizontal: 18,
    paddingVertical: 18,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  policiesRowLabel: {
    fontFamily: fontFamily.manrope.semibold,
    fontSize: 11,
    letterSpacing: 0.8,
    color: colors.forest,
  },
  paymentNote: {
    textAlign: 'center',
    fontFamily: fontFamily.manrope.regular,
    fontSize: 12,
    color: colors.muted,
    marginTop: 4,
  },
  acceptedMethodsText: {
    textAlign: 'center',
    fontFamily: fontFamily.manrope.regular,
    fontSize: 11,
    color: colors.muted,
    marginTop: -6,
  },
  bottomBar: {
    backgroundColor: '#FFFFFF',
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
    paddingVertical: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 16,
  },
  bottomPriceCol: {
    flex: 1,
  },
  bottomFromLabel: {
    fontFamily: fontFamily.manrope.semibold,
    fontSize: 10,
    letterSpacing: 0.8,
    color: colors.muted,
  },
  bottomPrice: {
    fontFamily: fontFamily.cormorant.medium,
    fontSize: 24,
    lineHeight: 26,
    color: colors.forest,
  },
  bottomNights: {
    fontFamily: fontFamily.manrope.regular,
    fontSize: 12,
    color: colors.muted,
  },
  chooseRoomButton: {
    backgroundColor: colors.forest,
    borderRadius: 14,
    minHeight: 48,
    paddingHorizontal: 26,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chooseRoomText: {
    fontFamily: fontFamily.manrope.semibold,
    fontSize: 14,
    color: colors.sand,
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
    maxHeight: '75%',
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
  policyBlock: {
    marginBottom: 14,
    gap: 4,
  },
  policyTitle: {
    fontFamily: fontFamily.manrope.semibold,
    fontSize: 13,
    color: colors.forest,
  },
  policyBody: {
    fontFamily: fontFamily.manrope.regular,
    fontSize: 13,
    lineHeight: 19,
    color: colors.muted,
  },
});
