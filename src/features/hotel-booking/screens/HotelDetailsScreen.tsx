import Feather from '@expo/vector-icons/Feather';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { useQuery } from '@tanstack/react-query';
import { differenceInCalendarDays, format, isValid, parseISO } from 'date-fns';
import { Image } from 'expo-image';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import {
  FlatList,
  Linking,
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
  getHotelAvailability,
  isBookableHotelRate,
  isCertPrepaidCheckout,
  setSelectedRoomRateForCheckout,
  type HotelRoomOption,
  type HotelRoomRate,
} from '@/features/hotel-booking/api/hotelAvailability';
import {
  getHotelDetails,
  getSelectedHotelForDetails,
} from '@/features/hotel-booking/api/hotelDetails';
import {
  setFrozenHotelQuote,
  setPendingHotelOrder,
} from '@/features/hotel-booking/api/hotelPayment';
import {
  getLastHotelSearchSession,
  parseRateAmount,
  type HotelAddress,
} from '@/features/hotel-booking/api/hotelSearch';
import { HotelBottomSheet } from '@/features/hotel-booking/components/HotelBottomSheet';
import { HotelRoomSelectCard } from '@/features/hotel-booking/components/HotelRoomSelectCard';
import {
  formatHotelMoney,
  formatRateTitle,
} from '@/features/hotel-booking/components/hotelRoomPresentation';
import { HotelSearchStateCard } from '@/features/hotel-booking/components/HotelSearchStateCard';
import { useHomeTabBarBottomInset } from '@/features/home/components/HomeTabBar';
import { homeContentInset } from '@/features/home/layout/homeContentInset';
import { colors } from '@/ui/tokens/colors';
import { fontFamily } from '@/ui/tokens/typography';

const ROOM_CARD_GAP = 12;
const DEFAULT_OCCUPANCIES = [{ adults: 2 }];
const PREFERRED_AMENITY_ORDER = [
  'pool',
  'wifi',
  'wi_fi',
  'fitness',
  'gym',
  'spa',
  'restaurant',
  'parking',
  'valet',
];

function formatAddress(address?: HotelAddress | null): string {
  if (!address) return '';
  const parts = [
    address.line1,
    address.line2,
    address.city,
    [address.stateProvinceCode, address.postalCode].filter(Boolean).join(' '),
  ]
    .map((part) => (part ?? '').trim())
    .filter(Boolean);
  return parts.join(', ');
}

function extractDescriptionText(
  descriptions?: Record<string, string | null | undefined> | string | null,
): string {
  if (!descriptions) return '';
  if (typeof descriptions === 'string') return descriptions.trim();
  return Object.values(descriptions)
    .map((value) => (typeof value === 'string' ? value.trim() : ''))
    .filter(Boolean)
    .join('\n\n');
}

function extractPoliciesList(
  policies?: Record<string, string | null | undefined> | string | null,
): { title: string; body: string }[] {
  if (!policies) return [];
  if (typeof policies === 'string') {
    const trimmed = policies.trim();
    return trimmed ? [{ title: 'Hotel Policies', body: trimmed }] : [];
  }
  return Object.entries(policies)
    .map(([key, value]) => ({
      title: key
        .replace(/([A-Z])/g, ' $1')
        .replace(/_/g, ' ')
        .trim()
        .replace(/^\w/, (char) => char.toUpperCase()),
      body: typeof value === 'string' ? value.trim() : '',
    }))
    .filter((entry) => entry.body.length > 0);
}

function amenityIconName(code: string): keyof typeof MaterialCommunityIcons.glyphMap {
  const normalized = code.toLowerCase();
  if (normalized.includes('pool')) return 'pool';
  if (normalized.includes('wifi') || normalized.includes('wi_fi')) return 'wifi';
  if (
    normalized.includes('fitness') ||
    normalized.includes('gym') ||
    normalized.includes('health')
  ) {
    return 'dumbbell';
  }
  if (normalized.includes('spa')) return 'spa-outline';
  if (normalized.includes('restaurant') || normalized.includes('dining')) {
    return 'silverware-fork-knife';
  }
  if (normalized.includes('parking') || normalized.includes('valet')) return 'parking';
  if (normalized.includes('bar') || normalized.includes('cafe')) return 'glass-cocktail';
  if (normalized.includes('pet')) return 'paw-outline';
  if (normalized.includes('beach')) return 'beach';
  return 'check-circle-outline';
}

function amenityRank(code: string, label: string): number {
  const haystack = `${code} ${label}`.toLowerCase();
  const index = PREFERRED_AMENITY_ORDER.findIndex((token) => haystack.includes(token));
  return index === -1 ? PREFERRED_AMENITY_ORDER.length : index;
}

function computeStayMeta(
  checkInDate: string,
  checkOutDate: string,
  occupancies: { adults: number }[],
): { summary: string; nights: number; adults: number } {
  if (!checkInDate || !checkOutDate) return { summary: '', nights: 0, adults: 0 };
  const start = parseISO(checkInDate);
  const end = parseISO(checkOutDate);
  if (!isValid(start) || !isValid(end)) return { summary: '', nights: 0, adults: 0 };
  const nights = Math.max(1, differenceInCalendarDays(end, start));
  const adults = occupancies.reduce((sum, occupancy) => sum + occupancy.adults, 0);
  const sameMonth = format(start, 'MMM yyyy') === format(end, 'MMM yyyy');
  const dateRange = sameMonth
    ? `${format(start, 'd')}–${format(end, 'd MMM')}`
    : `${format(start, 'd MMM')}–${format(end, 'd MMM')}`;
  return {
    nights,
    adults,
    summary: `${dateRange} · ${nights} ${nights === 1 ? 'night' : 'nights'} · ${adults} ${adults === 1 ? 'adult' : 'adults'}`,
  };
}

function SkeletonBlock({
  height,
  width,
  radius = 10,
}: {
  height: number;
  width?: number | string;
  radius?: number;
}) {
  return (
    <View
      style={{
        height,
        width: width ?? '100%',
        borderRadius: radius,
        backgroundColor: '#E5E4E0',
      }}
    />
  );
}

export function HotelDetailsScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ hotelId?: string; hotelName?: string }>();
  const hotelId = typeof params.hotelId === 'string' ? params.hotelId : '';

  const { width } = useWindowDimensions();
  const tabBarBottomInset = useHomeTabBarBottomInset();
  const inset = useMemo(() => homeContentInset(width), [width]);
  const contentWidth = Math.min(width, 560) - inset * 2;
  const galleryWidth = Math.max(280, contentWidth);
  const galleryHeight = Math.round(galleryWidth * (10 / 16));
  const roomCardWidth = Math.min(310, Math.max(252, width - inset - 68));

  const selectedFromSearch = getSelectedHotelForDetails();
  const searchSession = getLastHotelSearchSession();
  const checkInDate = searchSession?.params.checkInDate ?? '';
  const checkOutDate = searchSession?.params.checkOutDate ?? '';
  const occupancies = searchSession?.params.occupancies ?? DEFAULT_OCCUPANCIES;

  const [activePhotoIndex, setActivePhotoIndex] = useState(0);
  const [activeRoomIndex, setActiveRoomIndex] = useState(0);
  const [aboutExpanded, setAboutExpanded] = useState(false);
  const [policiesOpen, setPoliciesOpen] = useState(false);
  const [selectedRateByRoom, setSelectedRateByRoom] = useState<Record<string, string>>({});
  const [priceDetails, setPriceDetails] = useState<{
    roomName: string;
    rate: HotelRoomRate;
  } | null>(null);

  const detailsQuery = useQuery({
    queryKey: ['hotel-booking', 'details', hotelId],
    queryFn: () => getHotelDetails(hotelId),
    enabled: Boolean(hotelId),
    retry: 1,
  });

  const availabilityQuery = useQuery({
    queryKey: ['hotel-booking', 'availability', hotelId, checkInDate, checkOutDate, occupancies],
    queryFn: () =>
      getHotelAvailability({
        hotelId,
        checkInDate,
        checkOutDate,
        occupancies,
      }),
    enabled: Boolean(hotelId && checkInDate && checkOutDate),
    retry: 1,
  });

  const details = detailsQuery.data ?? null;
  const hotelName =
    details?.name ||
    selectedFromSearch?.name ||
    (typeof params.hotelName === 'string' ? params.hotelName : '') ||
    'Hotel';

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
  const amenities = useMemo(() => {
    const list = details?.amenities ?? selectedFromSearch?.amenities ?? [];
    return [...list].sort((a, b) => amenityRank(a.code, a.label) - amenityRank(b.code, b.label));
  }, [details?.amenities, selectedFromSearch?.amenities]);
  const visibleAmenities = amenities.slice(0, 6);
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
    .replace(/_/g, ' ');
  const propertyChip = propertyType
    ? propertyType.charAt(0).toUpperCase() + propertyType.slice(1).toLowerCase()
    : null;

  const stayMeta = computeStayMeta(checkInDate, checkOutDate, occupancies);

  const rooms = useMemo(() => {
    const rawRooms = availabilityQuery.data?.rooms ?? [];
    return rawRooms.map((room) => ({
      ...room,
      rates: room.rates.filter(isBookableHotelRate),
    }));
  }, [availabilityQuery.data?.rooms]);

  const bookableRooms = useMemo(() => rooms.filter((room) => room.rates.length > 0), [rooms]);

  const detailsError = !hotelId
    ? 'Missing hotel ID.'
    : detailsQuery.isError
      ? (detailsQuery.error as { message?: string } | null)?.message ||
        'Unable to load hotel details.'
      : null;

  const handleGalleryScroll = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      if (galleryWidth <= 0) return;
      const index = Math.round(event.nativeEvent.contentOffset.x / galleryWidth);
      setActivePhotoIndex(Math.max(0, Math.min(images.length - 1, index)));
    },
    [galleryWidth, images.length],
  );

  const handleRoomCarouselScroll = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      const interval = roomCardWidth + ROOM_CARD_GAP;
      if (interval <= 0) return;
      const index = Math.round(event.nativeEvent.contentOffset.x / interval);
      setActiveRoomIndex(Math.max(0, Math.min(rooms.length - 1, index)));
    },
    [roomCardWidth, rooms.length],
  );

  const handleOpenMap = useCallback(() => {
    if (!location) return;
    const label = encodeURIComponent(hotelName);
    const url =
      Platform.OS === 'ios'
        ? `maps:0,0?q=${label}@${location.lat},${location.lng}`
        : `geo:${location.lat},${location.lng}?q=${location.lat},${location.lng}(${label})`;
    void Linking.openURL(url);
  }, [hotelName, location]);

  const handleReserve = useCallback(
    (room: HotelRoomOption, rate: HotelRoomRate) => {
      setFrozenHotelQuote(null);
      setPendingHotelOrder(null);
      setSelectedRoomRateForCheckout({
        hotelId,
        hotelName,
        room,
        rate,
      });
      router.push('/hotel-review');
    },
    [hotelId, hotelName, router],
  );

  if (detailsQuery.isPending && !details) {
    return (
      <View style={styles.root}>
        <ScrollView
          contentContainerStyle={[styles.scrollContent, { paddingHorizontal: inset }]}
          showsVerticalScrollIndicator={false}
        >
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Go back"
            onPress={() => router.back()}
            style={styles.backButton}
          >
            <Feather name="arrow-left" size={18} color={colors.forest} />
          </Pressable>
          <SkeletonBlock height={galleryHeight} radius={18} />
          <SkeletonBlock height={32} width="78%" radius={8} />
          <SkeletonBlock height={16} width="54%" radius={8} />
          <SkeletonBlock height={88} radius={18} />
          <SkeletonBlock height={120} radius={18} />
        </ScrollView>
      </View>
    );
  }

  return (
    <View style={styles.root}>
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={[
          styles.scrollContent,
          { paddingHorizontal: inset, paddingBottom: tabBarBottomInset },
        ]}
        showsVerticalScrollIndicator={false}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Go back"
          onPress={() => router.back()}
          style={styles.backButton}
        >
          <Feather name="arrow-left" size={18} color={colors.forest} />
        </Pressable>

        {detailsError ? (
          <HotelSearchStateCard
            variant="error"
            title={'We could not load hotel\ndetails right now'}
            onRetry={() => void detailsQuery.refetch()}
            isRetrying={detailsQuery.isFetching}
          />
        ) : (
          <>
            <View style={[styles.gallery, { height: galleryHeight }]}>
              {images.length > 0 ? (
                <FlatList
                  data={images}
                  horizontal
                  pagingEnabled
                  showsHorizontalScrollIndicator={false}
                  keyExtractor={(uri, index) => `${uri}-${index}`}
                  onMomentumScrollEnd={handleGalleryScroll}
                  renderItem={({ item }) => (
                    <Image
                      source={{ uri: item }}
                      style={{ width: galleryWidth, height: galleryHeight }}
                      contentFit="cover"
                      transition={200}
                    />
                  )}
                />
              ) : (
                <View style={[styles.galleryPlaceholder, { height: galleryHeight }]}>
                  <Feather name="image" size={26} color={colors.muted} />
                </View>
              )}
              {images.length > 0 ? (
                <View style={styles.counterPill}>
                  <Text style={styles.counterText}>
                    {activePhotoIndex + 1} / {images.length}
                  </Text>
                </View>
              ) : null}
            </View>

            <Text style={styles.hotelTitle}>{hotelName}</Text>

            <View style={styles.titleMetaRow}>
              {starCount > 0 ? (
                <View style={styles.starsRow} accessibilityLabel={`${starCount} star hotel`}>
                  {Array.from({ length: starCount }).map((_, index) => (
                    <Feather key={`star-${index}`} name="star" size={12} color={colors.forest} />
                  ))}
                </View>
              ) : null}
              {propertyChip ? (
                <View style={styles.typeChip}>
                  <Text style={styles.typeChipText}>{propertyChip}</Text>
                </View>
              ) : null}
            </View>
            {addressText ? <Text style={styles.addressLine}>{addressText}</Text> : null}

            {stayMeta.summary ? (
              <View style={styles.stayRow}>
                <Text style={styles.staySummary}>{stayMeta.summary}</Text>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Edit search"
                  hitSlop={10}
                  onPress={() => router.push('/book-hotel')}
                >
                  <Text style={styles.editLink}>Edit</Text>
                </Pressable>
              </View>
            ) : null}

            {aboutText ? (
              <View style={styles.sectionCard}>
                <Text style={styles.sectionLabel}>ABOUT</Text>
                <Text style={styles.aboutText} numberOfLines={aboutExpanded ? undefined : 3}>
                  {aboutText}
                </Text>
                {aboutText.length > 140 ? (
                  <Pressable onPress={() => setAboutExpanded((prev) => !prev)} hitSlop={8}>
                    <Text style={styles.readMore}>{aboutExpanded ? 'Show less' : 'Read more'}</Text>
                  </Pressable>
                ) : null}
              </View>
            ) : null}

            {visibleAmenities.length > 0 ? (
              <View style={styles.sectionCard}>
                <Text style={styles.sectionLabel}>AMENITIES</Text>
                <View style={styles.amenitiesGrid}>
                  {visibleAmenities.map((item) => (
                    <View key={item.code} style={styles.amenityChip}>
                      <MaterialCommunityIcons
                        name={amenityIconName(item.code)}
                        size={16}
                        color={colors.forest}
                      />
                      <Text style={styles.amenityLabel} numberOfLines={1}>
                        {item.label}
                      </Text>
                    </View>
                  ))}
                </View>
              </View>
            ) : null}

            {addressText || location ? (
              <View style={styles.sectionCard}>
                <Text style={styles.sectionLabel}>LOCATION</Text>
                {location ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Open hotel location in maps"
                    onPress={handleOpenMap}
                  >
                    <View style={styles.mapPreview}>
                      <View style={styles.mapGridH1} />
                      <View style={styles.mapGridH2} />
                      <View style={styles.mapGridV1} />
                      <View style={styles.mapGridV2} />
                      <View style={styles.mapPin}>
                        <Feather name="map-pin" size={16} color={colors.sand} />
                      </View>
                    </View>
                  </Pressable>
                ) : null}
                {addressText ? <Text style={styles.mapAddress}>{addressText}</Text> : null}
              </View>
            ) : null}

            {hasCheckInOut ? (
              <View style={styles.hoursCard}>
                <View style={[styles.hoursCol, styles.hoursColLeft]}>
                  <Text style={styles.sectionLabel}>CHECK IN</Text>
                  <Text style={styles.hoursValue}>
                    {checkIn?.startTime
                      ? checkIn.endTime
                        ? `${checkIn.startTime}–${checkIn.endTime}`
                        : `From ${checkIn.startTime}`
                      : '—'}
                  </Text>
                  {checkIn?.minAge ? (
                    <Text style={styles.hoursHint}>Minimum age {checkIn.minAge}</Text>
                  ) : null}
                </View>
                <View style={styles.hoursCol}>
                  <Text style={styles.sectionLabel}>CHECK OUT</Text>
                  <Text style={styles.hoursValue}>
                    {checkOut?.time ? `Until ${checkOut.time}` : '—'}
                  </Text>
                </View>
              </View>
            ) : null}

            {policiesList.length > 0 ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Hotel policies"
                onPress={() => setPoliciesOpen(true)}
              >
                <View style={styles.policiesRow}>
                  <Text style={styles.policiesLabel}>Hotel policies</Text>
                  <Feather name="chevron-right" size={18} color={colors.muted} />
                </View>
              </Pressable>
            ) : null}

            <View style={[styles.roomsSection, { marginHorizontal: -inset }]}>
              <View style={[styles.roomsHeader, { paddingHorizontal: inset }]}>
                <View style={styles.roomsTitleCol}>
                  <Text style={styles.roomsTitle}>Choose Your Room</Text>
                  <Text style={styles.roomsCount}>
                    {availabilityQuery.isPending
                      ? 'Checking availability'
                      : `${bookableRooms.length} ${bookableRooms.length === 1 ? 'room' : 'rooms'} available`}
                  </Text>
                </View>
                {rooms.length > 0 ? (
                  <Text style={styles.roomsPosition}>
                    {Math.min(activeRoomIndex + 1, rooms.length)} of {rooms.length}
                  </Text>
                ) : null}
              </View>

              {availabilityQuery.isPending ? (
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={[
                    styles.roomCarouselContent,
                    { paddingLeft: inset, paddingRight: Math.max(48, inset + 28) },
                  ]}
                >
                  <View style={[styles.roomSkeleton, { width: roomCardWidth }]} />
                  <View style={[styles.roomSkeleton, { width: roomCardWidth }]} />
                </ScrollView>
              ) : availabilityQuery.isError ? (
                <View style={{ paddingHorizontal: inset }}>
                  <HotelSearchStateCard
                    variant="error"
                    title={'We could not load rooms\nright now'}
                    onRetry={() => void availabilityQuery.refetch()}
                    isRetrying={availabilityQuery.isFetching}
                  />
                </View>
              ) : rooms.length === 0 ? (
                <View style={{ paddingHorizontal: inset }}>
                  <HotelSearchStateCard
                    variant="empty"
                    title="No Rooms for These Dates"
                    subtitle={'Try other dates or a different\nhotel'}
                    buttonLabel="Change Search"
                    onChangeSearch={() => router.push('/book-hotel')}
                  />
                </View>
              ) : (
                <FlatList
                  data={rooms}
                  horizontal
                  nestedScrollEnabled
                  showsHorizontalScrollIndicator={false}
                  keyExtractor={(item) => item.roomKey}
                  snapToInterval={roomCardWidth + ROOM_CARD_GAP}
                  decelerationRate="fast"
                  snapToAlignment="start"
                  disableIntervalMomentum
                  contentContainerStyle={[
                    styles.roomCarouselContent,
                    { paddingLeft: inset, paddingRight: Math.max(48, inset + 28) },
                  ]}
                  onMomentumScrollEnd={handleRoomCarouselScroll}
                  renderItem={({ item }) => {
                    const soldOut = item.rates.length === 0;
                    const selectedToken =
                      selectedRateByRoom[item.roomKey] ?? item.rates[0]?.rateToken ?? null;
                    return (
                      <HotelRoomSelectCard
                        room={item}
                        cardWidth={roomCardWidth}
                        selectedRateToken={selectedToken}
                        soldOut={soldOut}
                        onSelectRate={(rate) =>
                          setSelectedRateByRoom((prev) => ({
                            ...prev,
                            [item.roomKey]: rate.rateToken,
                          }))
                        }
                        onReserve={(rate) => handleReserve(item, rate)}
                        onPriceDetails={(rate) =>
                          setPriceDetails({ roomName: item.roomName, rate })
                        }
                      />
                    );
                  }}
                  ItemSeparatorComponent={() => <View style={{ width: ROOM_CARD_GAP }} />}
                />
              )}
            </View>

            <Text style={styles.paymentNote}>Payment is made securely in the Godwit app.</Text>
          </>
        )}
      </ScrollView>

      <HotelBottomSheet
        visible={policiesOpen}
        title="Hotel Policies"
        onClose={() => setPoliciesOpen(false)}
        maxHeightRatio={0.78}
      >
        <ScrollView showsVerticalScrollIndicator={false} bounces={false}>
          {policiesList.map((policy) => (
            <View key={policy.title} style={styles.policyBlock}>
              <Text style={styles.policyTitle}>{policy.title}</Text>
              <Text style={styles.policyBody}>{policy.body}</Text>
            </View>
          ))}
        </ScrollView>
      </HotelBottomSheet>

      <HotelBottomSheet
        visible={priceDetails !== null}
        title="Price Details"
        subtitle={
          priceDetails
            ? `${priceDetails.roomName} · ${formatRateTitle(priceDetails.rate)}`
            : undefined
        }
        onClose={() => setPriceDetails(null)}
        maxHeightRatio={0.72}
      >
        {priceDetails ? (
          <View style={styles.breakdownList}>
            {priceDetails.rate.priceBreakdown?.baseRate != null ? (
              <View style={styles.breakdownRow}>
                <Text style={styles.breakdownLabel}>Room</Text>
                <Text style={styles.breakdownValue}>
                  {formatHotelMoney(
                    priceDetails.rate.priceBreakdown.baseRate,
                    priceDetails.rate.priceBreakdown.currency ?? 'USD',
                  )}
                </Text>
              </View>
            ) : null}
            {priceDetails.rate.priceBreakdown?.taxes != null ? (
              <View style={styles.breakdownRow}>
                <Text style={styles.breakdownLabel}>Taxes</Text>
                <Text style={styles.breakdownValue}>
                  {formatHotelMoney(
                    priceDetails.rate.priceBreakdown.taxes,
                    priceDetails.rate.priceBreakdown.currency ?? 'USD',
                  )}
                </Text>
              </View>
            ) : null}
            {priceDetails.rate.priceBreakdown?.fees != null ? (
              <View style={styles.breakdownRow}>
                <Text style={styles.breakdownLabel}>Fees</Text>
                <Text style={styles.breakdownValue}>
                  {formatHotelMoney(
                    priceDetails.rate.priceBreakdown.fees,
                    priceDetails.rate.priceBreakdown.currency ?? 'USD',
                  )}
                </Text>
              </View>
            ) : null}
            <View style={styles.breakdownDivider} />
            <View style={styles.breakdownRow}>
              <Text style={styles.breakdownTotalLabel}>Total</Text>
              <Text style={styles.breakdownTotalValue}>
                {formatHotelMoney(
                  priceDetails.rate.priceBreakdown?.total,
                  priceDetails.rate.priceBreakdown?.currency ?? 'USD',
                ) ?? '—'}
              </Text>
            </View>
            {priceDetails.rate.priceBreakdown?.payNow != null ||
            isCertPrepaidCheckout(priceDetails.rate) ? (
              <View style={styles.breakdownRow}>
                <Text style={styles.breakdownLabel}>
                  {isCertPrepaidCheckout(priceDetails.rate) ? 'Pay now (test)' : 'Pay now'}
                </Text>
                <Text style={styles.breakdownValue}>
                  {formatHotelMoney(
                    priceDetails.rate.priceBreakdown?.payNow ??
                      priceDetails.rate.priceBreakdown?.total,
                    priceDetails.rate.priceBreakdown?.currency ?? 'USD',
                  )}
                </Text>
              </View>
            ) : null}
            {parseRateAmount(priceDetails.rate.priceBreakdown?.payAtProperty) ? (
              <View style={styles.breakdownRow}>
                <Text style={styles.breakdownLabel}>Pay at hotel</Text>
                <Text style={styles.breakdownValue}>
                  {formatHotelMoney(
                    priceDetails.rate.priceBreakdown?.payAtProperty,
                    priceDetails.rate.priceBreakdown?.currency ?? 'USD',
                  )}
                </Text>
              </View>
            ) : null}
          </View>
        ) : null}
      </HotelBottomSheet>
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
    paddingTop: 4,
    paddingBottom: 28,
    maxWidth: 560,
    width: '100%',
    alignSelf: 'center',
    gap: 16,
  },
  backButton: {
    width: 44,
    height: 44,
    marginLeft: -10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  gallery: {
    borderRadius: 18,
    overflow: 'hidden',
    backgroundColor: '#E5E4E0',
  },
  galleryPlaceholder: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  counterPill: {
    position: 'absolute',
    right: 12,
    bottom: 12,
    backgroundColor: 'rgba(27, 41, 21, 0.72)',
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  counterText: {
    fontFamily: fontFamily.manrope.medium,
    fontSize: 11,
    color: '#FFFFFF',
  },
  hotelTitle: {
    fontFamily: fontFamily.cormorant.medium,
    fontSize: 32,
    lineHeight: 36,
    color: colors.forest,
  },
  titleMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: -6,
  },
  starsRow: {
    flexDirection: 'row',
    gap: 3,
  },
  typeChip: {
    backgroundColor: '#E5E2DC',
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  typeChipText: {
    fontFamily: fontFamily.manrope.medium,
    fontSize: 11,
    letterSpacing: 0.4,
    color: colors.fieldLabel,
  },
  addressLine: {
    marginTop: -8,
    fontFamily: fontFamily.manrope.regular,
    fontSize: 13,
    color: colors.muted,
  },
  stayRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    paddingHorizontal: 16,
    paddingVertical: 14,
  },
  staySummary: {
    flex: 1,
    fontFamily: fontFamily.manrope.regular,
    fontSize: 13,
    color: colors.muted,
  },
  editLink: {
    fontFamily: fontFamily.manrope.semibold,
    fontSize: 13,
    color: colors.forest,
    textDecorationLine: 'underline',
  },
  sectionCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    padding: 16,
    gap: 10,
  },
  sectionLabel: {
    fontFamily: fontFamily.manrope.semibold,
    fontSize: 11,
    letterSpacing: 0.88,
    color: colors.muted,
  },
  aboutText: {
    fontFamily: fontFamily.manrope.regular,
    fontSize: 14,
    lineHeight: 21,
    color: colors.forest,
  },
  readMore: {
    fontFamily: fontFamily.manrope.semibold,
    fontSize: 13,
    color: colors.forest,
  },
  amenitiesGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  amenityChip: {
    width: '31%',
    minWidth: 96,
    flexGrow: 1,
    minHeight: 44,
    borderRadius: 12,
    backgroundColor: colors.card,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 10,
    paddingHorizontal: 6,
  },
  amenityLabel: {
    fontFamily: fontFamily.manrope.medium,
    fontSize: 12,
    color: colors.forest,
    textAlign: 'center',
  },
  mapPreview: {
    height: 148,
    borderRadius: 14,
    backgroundColor: '#E9E6DE',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  mapGridH1: {
    position: 'absolute',
    top: '34%',
    left: 0,
    right: 0,
    height: StyleSheet.hairlineWidth,
    backgroundColor: 'rgba(27,41,21,0.08)',
  },
  mapGridH2: {
    position: 'absolute',
    top: '68%',
    left: 0,
    right: 0,
    height: StyleSheet.hairlineWidth,
    backgroundColor: 'rgba(27,41,21,0.08)',
  },
  mapGridV1: {
    position: 'absolute',
    left: '32%',
    top: 0,
    bottom: 0,
    width: StyleSheet.hairlineWidth,
    backgroundColor: 'rgba(27,41,21,0.08)',
  },
  mapGridV2: {
    position: 'absolute',
    left: '68%',
    top: 0,
    bottom: 0,
    width: StyleSheet.hairlineWidth,
    backgroundColor: 'rgba(27,41,21,0.08)',
  },
  mapPin: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: colors.forest,
    alignItems: 'center',
    justifyContent: 'center',
  },
  mapAddress: {
    fontFamily: fontFamily.manrope.regular,
    fontSize: 13,
    color: colors.muted,
  },
  hoursCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    padding: 16,
    flexDirection: 'row',
  },
  hoursCol: {
    flex: 1,
    gap: 6,
  },
  hoursColLeft: {
    paddingRight: 16,
    marginRight: 16,
    borderRightWidth: StyleSheet.hairlineWidth,
    borderRightColor: colors.border,
  },
  hoursValue: {
    fontFamily: fontFamily.manrope.medium,
    fontSize: 15,
    color: colors.forest,
  },
  hoursHint: {
    fontFamily: fontFamily.manrope.regular,
    fontSize: 12,
    color: colors.muted,
  },
  policiesRow: {
    minHeight: 56,
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    paddingHorizontal: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  policiesLabel: {
    fontFamily: fontFamily.manrope.medium,
    fontSize: 15,
    color: colors.forest,
  },
  roomsSection: {
    gap: 12,
  },
  roomsHeader: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    gap: 12,
  },
  roomsTitleCol: {
    flex: 1,
    gap: 2,
  },
  roomsTitle: {
    fontFamily: fontFamily.cormorant.medium,
    fontSize: 26,
    lineHeight: 30,
    color: colors.forest,
  },
  roomsCount: {
    fontFamily: fontFamily.manrope.regular,
    fontSize: 13,
    color: colors.muted,
  },
  roomsPosition: {
    fontFamily: fontFamily.manrope.medium,
    fontSize: 13,
    color: colors.muted,
  },
  roomCarouselContent: {
    paddingVertical: 2,
  },
  roomSkeleton: {
    height: 420,
    borderRadius: 18,
    backgroundColor: '#E5E4E0',
    marginRight: 12,
  },
  paymentNote: {
    textAlign: 'center',
    fontFamily: fontFamily.manrope.regular,
    fontSize: 12,
    color: colors.muted,
    marginTop: 4,
  },
  policyBlock: {
    marginBottom: 16,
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
  breakdownList: {
    gap: 12,
    paddingBottom: 8,
  },
  breakdownRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  breakdownLabel: {
    fontFamily: fontFamily.manrope.regular,
    fontSize: 14,
    color: colors.muted,
  },
  breakdownValue: {
    fontFamily: fontFamily.manrope.medium,
    fontSize: 14,
    color: colors.forest,
  },
  breakdownDivider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: colors.border,
  },
  breakdownTotalLabel: {
    fontFamily: fontFamily.manrope.semibold,
    fontSize: 15,
    color: colors.forest,
  },
  breakdownTotalValue: {
    fontFamily: fontFamily.cormorant.medium,
    fontSize: 24,
    color: colors.forest,
  },
});
