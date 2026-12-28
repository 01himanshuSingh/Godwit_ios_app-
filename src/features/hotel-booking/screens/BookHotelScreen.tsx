import Feather from '@expo/vector-icons/Feather';
import { addDays, differenceInCalendarDays, format } from 'date-fns';
import { useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Keyboard,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  resolveDestinationId,
  searchHotels,
  setLastHotelSearchSession,
  type HotelSearchParams,
} from '@/features/hotel-booking/api/hotelSearch';
import { useLinkedTravellers } from '@/features/hotel-booking/hooks/useLinkedTravellers';
import { useHomeTabBarBottomInset } from '@/features/home/components/HomeTabBar';
import { homeContentInset } from '@/features/home/layout/homeContentInset';
import { requestMainTab } from '@/features/home/tabBar/mainTabSelection';
import { DateRangeSheet } from '@/features/requests/wizard/sheets/DateRangeSheet';
import {
  fetchPlaceSuggestions,
  isPlacesApiConfigured,
  type PlaceSuggestion,
} from '@/lib/places/googlePlacesAutocomplete';
import { colors } from '@/ui/tokens/colors';
import { fontFamily } from '@/ui/tokens/typography';

const POPULAR_DESTINATIONS = [
  'Miami, Florida',
  'New York, New York',
  'London, United Kingdom',
  'Paris, France',
  'Dubai, United Arab Emirates',
  'Tokyo, Japan',
  'Maldives',
  'Zurich, Switzerland',
] as const;

const MIN_ROOMS = 1;
const MAX_ROOMS = 8;
const MIN_ADULTS = 1;
const MAX_ADULTS = 8;

export function BookHotelScreen() {
  const router = useRouter();
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const tabBarBottomInset = useHomeTabBarBottomInset();
  const inset = useMemo(() => homeContentInset(width), [width]);
  const isCompact = width < 360;

  const [destination, setDestination] = useState('Miami, Florida');
  const [destinationFocused, setDestinationFocused] = useState(false);
  const [placeSuggestions, setPlaceSuggestions] = useState<PlaceSuggestion[]>([]);
  const [placesLoading, setPlacesLoading] = useState(false);

  const [checkIn, setCheckIn] = useState<Date>(() => addDays(new Date(), 30));
  const [checkOut, setCheckOut] = useState<Date>(() => addDays(new Date(), 32));
  const [datesOpen, setDatesOpen] = useState(false);

  const [rooms, setRooms] = useState(1);
  const [adultsByRoom, setAdultsByRoom] = useState<number[]>([1]);
  const [isSearching, setIsSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);

  const placesConfigured = useMemo(() => isPlacesApiConfigured(), []);

  const travellersQuery = useLinkedTravellers();
  const linkedTravellers = travellersQuery.travellers;
  const linkedAdultCount = linkedTravellers.filter((t) => t.type !== 'child').length;
  const maxGuests = Math.max(0, linkedAdultCount || linkedTravellers.length);
  const travellersLoading = travellersQuery.isLoading;
  const travellersError = travellersQuery.errorMessage;

  const nights = useMemo(() => {
    const diff = differenceInCalendarDays(checkOut, checkIn);
    return Math.max(1, diff);
  }, [checkIn, checkOut]);

  const maxRooms = Math.max(MIN_ROOMS, Math.min(MAX_ROOMS, Math.max(1, maxGuests || 1)));
  const safeAdultsByRoom = (() => {
    if (maxGuests < 1) return [1];
    const roomCount = Math.min(Math.max(MIN_ROOMS, rooms), maxRooms);
    let next = adultsByRoom.slice(0, roomCount);
    while (next.length < roomCount) next = [...next, 1];
    next = next.map((count) => Math.min(MAX_ADULTS, Math.max(MIN_ADULTS, count)));
    let sum = next.reduce((acc, n) => acc + n, 0);
    while (sum > maxGuests && next.some((n) => n > MIN_ADULTS)) {
      for (let i = next.length - 1; i >= 0 && sum > maxGuests; i -= 1) {
        if (next[i] > MIN_ADULTS) {
          next = next.map((n, idx) => (idx === i ? n - 1 : n));
          sum -= 1;
        }
      }
    }
    return next;
  })();
  const safeRooms = safeAdultsByRoom.length;
  const totalAdults = safeAdultsByRoom.reduce((sum, count) => sum + count, 0);
  const canAddRoom = safeRooms < maxRooms && totalAdults < maxGuests && maxGuests >= 1;

  const destinationQuery = destination.trim().toLowerCase();
  const canFetchPlaces = placesConfigured && destinationFocused && destination.trim().length >= 2;
  // Derive visibility — avoid sync setState in effect when fetch is disabled.
  const visiblePlaceSuggestions = useMemo(
    () => (canFetchPlaces ? placeSuggestions : []),
    [canFetchPlaces, placeSuggestions],
  );
  const visiblePlacesLoading = canFetchPlaces && placesLoading;
  const googleLabels = useMemo(
    () =>
      new Set(
        visiblePlaceSuggestions
          .map((item) => item.description.trim().toLowerCase())
          .filter(Boolean),
      ),
    [visiblePlaceSuggestions],
  );
  const filteredDestinations = POPULAR_DESTINATIONS.filter((item) => {
    if (googleLabels.has(item.toLowerCase())) return false;
    return destinationQuery ? item.toLowerCase().includes(destinationQuery) : true;
  });
  const showDestinationSuggestions = destinationFocused;
  const exactDestinationMatch =
    POPULAR_DESTINATIONS.some((item) => item.toLowerCase() === destinationQuery) ||
    visiblePlaceSuggestions.some(
      (item) => item.description.trim().toLowerCase() === destinationQuery,
    );

  useEffect(() => {
    if (!canFetchPlaces) return;

    const controller = new AbortController();
    const timer = setTimeout(() => {
      setPlacesLoading(true);
      void fetchPlaceSuggestions(destination.trim(), {
        signal: controller.signal,
        type: 'cities',
      }).then((result) => {
        if (controller.signal.aborted) return;
        setPlaceSuggestions(result.suggestions);
        setPlacesLoading(false);
      });
    }, 350);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [canFetchPlaces, destination]);

  const handleRoomsChange = useCallback(
    (delta: number) => {
      const next = Math.min(maxRooms, Math.max(MIN_ROOMS, safeRooms + delta));
      setRooms(next);
      setAdultsByRoom((current) => {
        let nextAdults =
          next > current.length
            ? [...current.slice(0, next), ...Array.from({ length: next - current.length }, () => 1)]
            : current.slice(0, next);
        if (next > safeAdultsByRoom.length) {
          nextAdults = [
            ...safeAdultsByRoom,
            ...Array.from({ length: next - safeAdultsByRoom.length }, () => 1),
          ];
        } else {
          nextAdults = safeAdultsByRoom.slice(0, next);
        }
        let sum = nextAdults.reduce((acc, n) => acc + n, 0);
        while (sum > maxGuests && nextAdults.some((n) => n > MIN_ADULTS)) {
          for (let i = nextAdults.length - 1; i >= 0 && sum > maxGuests; i -= 1) {
            if (nextAdults[i] > MIN_ADULTS) {
              nextAdults = nextAdults.map((n, idx) => (idx === i ? n - 1 : n));
              sum -= 1;
            }
          }
        }
        return nextAdults;
      });
    },
    [maxGuests, maxRooms, safeAdultsByRoom, safeRooms],
  );

  const handleAdultsChange = useCallback(
    (roomIndex: number, delta: number) => {
      const currentTotal = safeAdultsByRoom.reduce((sum, count) => sum + count, 0);
      const current = safeAdultsByRoom[roomIndex] ?? MIN_ADULTS;
      let nextValue = Math.min(MAX_ADULTS, Math.max(MIN_ADULTS, current + delta));
      if (delta > 0 && currentTotal >= maxGuests) return;
      if (delta > 0 && currentTotal - current + nextValue > maxGuests) {
        nextValue = current + Math.max(0, maxGuests - currentTotal);
      }
      if (nextValue === current) return;
      const next = safeAdultsByRoom.map((count, idx) => (idx === roomIndex ? nextValue : count));
      setRooms(next.length);
      setAdultsByRoom(next);
    },
    [maxGuests, safeAdultsByRoom],
  );

  const openDatesPicker = useCallback(() => {
    setDestinationFocused(false);
    Keyboard.dismiss();
    setDatesOpen(true);
  }, []);

  const handleSelectDestination = useCallback((value: string) => {
    const trimmed = value.trim();
    if (!trimmed) return;
    setDestination(trimmed);
    setDestinationFocused(false);
    Keyboard.dismiss();
  }, []);

  const handleClearDestination = useCallback(() => {
    setDestination('');
    setDestinationFocused(true);
  }, []);

  const openTravellersProfile = useCallback(() => {
    requestMainTab('profile');
    router.replace('/');
  }, [router]);

  const handleSearchHotels = useCallback(async () => {
    if (isSearching) return;
    const destinationLabel = destination.trim();
    if (!destinationLabel) {
      setSearchError('Enter a destination to search hotels.');
      setDestinationFocused(true);
      return;
    }
    if (travellersLoading) {
      setSearchError('Loading linked travellers. Please wait a moment.');
      return;
    }
    if (maxGuests < 1) {
      setSearchError('Add at least one linked traveller before booking a hotel.');
      return;
    }
    if (totalAdults < 1 || totalAdults > maxGuests) {
      setSearchError(`Guest count must be between 1 and ${maxGuests} linked travellers.`);
      return;
    }

    setSearchError(null);
    setDestinationFocused(false);
    Keyboard.dismiss();
    setIsSearching(true);

    const params: HotelSearchParams = {
      destinationId: resolveDestinationId(destinationLabel),
      checkInDate: format(checkIn, 'yyyy-MM-dd'),
      checkOutDate: format(checkOut, 'yyyy-MM-dd'),
      occupancies: safeAdultsByRoom.map((adults) => ({ adults })),
      page: 0,
      propertyTypes: ['HOTEL', 'RESORT'],
    };

    try {
      const response = await searchHotels(params);
      setLastHotelSearchSession({
        destinationLabel,
        params,
        response,
      });
      router.push('/hotel-results');
    } catch (err: unknown) {
      const errorObj = err as { code?: string; message?: string } | null;
      const code = errorObj?.code ? `${errorObj.code}: ` : '';
      const message = errorObj?.message || 'Unable to search hotels right now. Please try again.';
      setSearchError(`${code}${message}`);
    } finally {
      setIsSearching(false);
    }
  }, [
    checkIn,
    checkOut,
    destination,
    isSearching,
    maxGuests,
    router,
    safeAdultsByRoom,
    totalAdults,
    travellersLoading,
  ]);

  return (
    <>
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={[
          styles.scrollContent,
          {
            paddingHorizontal: inset,
            paddingBottom: Math.max(insets.bottom + 36, tabBarBottomInset),
          },
        ]}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Go Back"
          onPress={() => router.back()}
          style={styles.backPressable}
        >
          <View style={styles.backRow}>
            <Feather name="chevron-left" size={18} color={colors.forest} />
            <Text style={styles.backLabel}>Back</Text>
          </View>
        </Pressable>

        <View style={styles.headerBlock}>
          <View style={styles.titleRow}>
            <Text style={styles.title}>Find a Hotel</Text>
            <View style={styles.memberBadge}>
              <Text style={styles.memberBadgeText}>Member</Text>
            </View>
          </View>
          <Text style={styles.subtitle}>Search stays for your next journey.</Text>
        </View>

        <View style={styles.card}>
          {/* Destination — inline typeahead (no modal) */}
          <View style={styles.destinationSection}>
            <View style={styles.destinationIconWell}>
              <Feather name="map-pin" size={17} color={colors.forest} />
            </View>
            <View style={styles.destinationTextCol}>
              <Text style={styles.sectionLabel}>DESTINATION</Text>
              <TextInput
                value={destination}
                onChangeText={(text) => {
                  setDestination(text);
                  setDestinationFocused(true);
                }}
                onFocus={() => setDestinationFocused(true)}
                onBlur={() => {
                  // Delay so suggestion Pressable can register the tap first.
                  setTimeout(() => setDestinationFocused(false), 120);
                }}
                placeholder="City, region, or hotel"
                placeholderTextColor={colors.muted}
                style={styles.destinationInput}
                autoCapitalize="words"
                autoCorrect={false}
                returnKeyType="search"
                accessibilityLabel="Destination search"
              />
            </View>
            {destination.length > 0 ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Clear Destination"
                onPress={handleClearDestination}
                hitSlop={8}
              >
                <View style={styles.clearButton}>
                  <Feather name="x" size={14} color={colors.muted} />
                </View>
              </Pressable>
            ) : (
              <Feather name="search" size={16} color={colors.muted} />
            )}
          </View>

          {showDestinationSuggestions ? (
            <View style={styles.suggestionsPanel}>
              <View style={styles.suggestionsHeadingRow}>
                <Text style={styles.suggestionsHeading}>
                  {destinationQuery ? 'Matching destinations' : 'Popular destinations'}
                </Text>
                {visiblePlacesLoading ? (
                  <ActivityIndicator size="small" color={colors.forest} />
                ) : null}
              </View>

              {destinationQuery && !exactDestinationMatch ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Use ${destination.trim()}`}
                  onPress={() => handleSelectDestination(destination)}
                >
                  <View style={styles.suggestionRow}>
                    <View style={styles.suggestionIcon}>
                      <Feather name="search" size={14} color={colors.forest} />
                    </View>
                    <View style={styles.suggestionTextCol}>
                      <Text style={styles.suggestionTitle} numberOfLines={1}>
                        {`Search "${destination.trim()}"`}
                      </Text>
                      <Text style={styles.suggestionSubtitle}>Use this destination</Text>
                    </View>
                  </View>
                </Pressable>
              ) : null}

              {visiblePlaceSuggestions.map((place) => {
                const label = place.description.trim();
                const selected = label.toLowerCase() === destinationQuery;
                return (
                  <Pressable
                    key={place.placeId}
                    accessibilityRole="button"
                    accessibilityLabel={label}
                    onPress={() => handleSelectDestination(label)}
                  >
                    <View style={[styles.suggestionRow, selected && styles.suggestionRowSelected]}>
                      <View style={styles.suggestionIcon}>
                        <Feather name="map-pin" size={14} color={colors.forest} />
                      </View>
                      <View style={styles.suggestionTextCol}>
                        <Text
                          style={[
                            styles.suggestionTitle,
                            selected && styles.suggestionTitleSelected,
                          ]}
                          numberOfLines={1}
                        >
                          {place.mainText || label}
                        </Text>
                        <Text style={styles.suggestionSubtitle} numberOfLines={1}>
                          {place.secondaryText || 'Suggested destination'}
                        </Text>
                      </View>
                      {selected ? <Feather name="check" size={16} color={colors.forest} /> : null}
                    </View>
                  </Pressable>
                );
              })}

              {filteredDestinations.map((item) => {
                const selected = item.toLowerCase() === destinationQuery;
                return (
                  <Pressable
                    key={item}
                    accessibilityRole="button"
                    accessibilityLabel={item}
                    onPress={() => handleSelectDestination(item)}
                  >
                    <View style={[styles.suggestionRow, selected && styles.suggestionRowSelected]}>
                      <View style={styles.suggestionIcon}>
                        <Feather name="map-pin" size={14} color={colors.forest} />
                      </View>
                      <View style={styles.suggestionTextCol}>
                        <Text
                          style={[
                            styles.suggestionTitle,
                            selected && styles.suggestionTitleSelected,
                          ]}
                          numberOfLines={1}
                        >
                          {item}
                        </Text>
                        <Text style={styles.suggestionSubtitle}>Popular destination</Text>
                      </View>
                      {selected ? <Feather name="check" size={16} color={colors.forest} /> : null}
                    </View>
                  </Pressable>
                );
              })}

              {destinationQuery &&
              !visiblePlacesLoading &&
              visiblePlaceSuggestions.length === 0 &&
              filteredDestinations.length === 0 ? (
                <Text style={styles.suggestionsEmpty}>No matches found. You can still search.</Text>
              ) : null}
            </View>
          ) : null}

          <View style={styles.divider} />

          {/* Check-in / Check-out — one Godwit DateRangeSheet */}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Stay dates: check-in ${format(checkIn, 'd MMM yyyy')}, check-out ${format(checkOut, 'd MMM yyyy')}`}
            onPress={openDatesPicker}
            style={styles.datesSection}
          >
            <View style={styles.datesRow}>
              <View style={[styles.dateCol, styles.dateColLeft]}>
                <Text style={styles.sectionLabel}>CHECK-IN</Text>
                <View style={styles.dateValueRow}>
                  <Feather name="calendar" size={15} color={colors.forest} />
                  <Text
                    style={[styles.dateValue, isCompact && styles.dateValueCompact]}
                    numberOfLines={1}
                  >
                    {format(checkIn, 'd MMM yyyy')}
                  </Text>
                </View>
              </View>

              <View style={[styles.dateCol, styles.dateColRight]}>
                <Text style={styles.sectionLabel}>CHECK-OUT</Text>
                <View style={styles.dateValueRow}>
                  <Feather name="calendar" size={15} color={colors.forest} />
                  <Text
                    style={[styles.dateValue, isCompact && styles.dateValueCompact]}
                    numberOfLines={1}
                  >
                    {format(checkOut, 'd MMM yyyy')}
                  </Text>
                </View>
              </View>
            </View>

            <Text style={styles.nightsText}>
              {nights} {nights === 1 ? 'night' : 'nights'}
            </Text>
          </Pressable>

          <View style={styles.divider} />

          {/* Rooms and Guests — Booking.com-style: one card per room + Add room */}
          <View style={styles.guestsSection}>
            <Text style={[styles.sectionLabel, styles.guestsHeading]}>ROOMS AND GUESTS</Text>
            <Text style={styles.guestsSummary}>
              {safeRooms} {safeRooms === 1 ? 'room' : 'rooms'} · {totalAdults}{' '}
              {totalAdults === 1 ? 'guest' : 'guests'}
            </Text>
            <Text style={styles.travellerHint}>
              {travellersLoading
                ? 'Checking linked travellers…'
                : maxGuests > 0
                  ? `${maxGuests} linked traveller${maxGuests === 1 ? '' : 's'} available`
                  : 'No linked travellers yet. Add travellers before searching.'}
            </Text>

            {safeAdultsByRoom.map((adultCount, index) => {
              const canRemoveRoom = safeRooms > MIN_ROOMS && maxGuests >= 1;
              const canDecreaseAdults = adultCount > MIN_ADULTS && maxGuests >= 1;
              const canIncreaseAdults =
                adultCount < MAX_ADULTS && totalAdults < maxGuests && maxGuests >= 1;

              return (
                <View key={`room-${index + 1}`} style={styles.roomCard}>
                  <View style={styles.roomCardHeader}>
                    <Text style={styles.roomCardTitle}>Room {index + 1}</Text>
                    {canRemoveRoom ? (
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={`Remove Room ${index + 1}`}
                        onPress={() => {
                          // Drop this room by shrinking from the end until count matches,
                          // then rebuild adults excluding this index.
                          const nextAdults = safeAdultsByRoom.filter((_, i) => i !== index);
                          if (nextAdults.length < MIN_ROOMS) return;
                          setRooms(nextAdults.length);
                          setAdultsByRoom(nextAdults);
                        }}
                        hitSlop={8}
                      >
                        <Text style={styles.roomRemoveText}>Remove</Text>
                      </Pressable>
                    ) : null}
                  </View>

                  <View style={styles.roomGuestRow}>
                    <View style={styles.roomGuestCopy}>
                      <Text style={styles.stepperLabel}>Adults</Text>
                      <Text style={styles.roomGuestHint}>Ages 18+</Text>
                    </View>
                    <View style={styles.stepperControls}>
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={`Decrease adults for Room ${index + 1}`}
                        disabled={!canDecreaseAdults}
                        onPress={() => handleAdultsChange(index, -1)}
                      >
                        <View
                          style={[
                            styles.stepperButton,
                            !canDecreaseAdults && styles.stepperDisabled,
                          ]}
                        >
                          <Feather name="minus" size={15} color={colors.forest} />
                        </View>
                      </Pressable>
                      <Text style={styles.stepperCount}>{adultCount}</Text>
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={`Increase adults for Room ${index + 1}`}
                        disabled={!canIncreaseAdults}
                        onPress={() => handleAdultsChange(index, 1)}
                      >
                        <View
                          style={[
                            styles.stepperButton,
                            !canIncreaseAdults && styles.stepperDisabled,
                          ]}
                        >
                          <Feather name="plus" size={15} color={colors.forest} />
                        </View>
                      </Pressable>
                    </View>
                  </View>
                </View>
              );
            })}

            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Add another room"
              disabled={!canAddRoom}
              onPress={() => handleRoomsChange(1)}
              style={styles.addRoomPressable}
            >
              <View style={[styles.addRoomButton, !canAddRoom && styles.stepperDisabled]}>
                <Feather name="plus" size={16} color={colors.forest} />
                <Text style={styles.addRoomText}>Add Another Room</Text>
              </View>
            </Pressable>
          </View>
        </View>

        {travellersError ? (
          <View style={styles.errorBanner}>
            <Feather name="alert-circle" size={16} color="#80513F" />
            <Text style={styles.errorBannerText}>{travellersError}</Text>
            <Pressable onPress={() => void travellersQuery.refetch()}>
              <Text style={styles.retryInline}>Retry</Text>
            </Pressable>
          </View>
        ) : null}

        {!travellersLoading && maxGuests < 1 ? (
          <View style={styles.infoBanner}>
            <Feather name="users" size={16} color={colors.forest} />
            <Text style={styles.infoBannerText}>
              Hotel guests must be linked travellers for this client.
            </Text>
            <Pressable onPress={openTravellersProfile}>
              <Text style={styles.retryInline}>Add Travellers</Text>
            </Pressable>
          </View>
        ) : null}

        {searchError ? (
          <View style={styles.errorBanner}>
            <Feather name="alert-circle" size={16} color="#80513F" />
            <Text style={styles.errorBannerText}>{searchError}</Text>
          </View>
        ) : null}

        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Search Hotels"
          disabled={isSearching || travellersLoading || maxGuests < 1}
          onPress={() => void handleSearchHotels()}
          style={styles.ctaPressable}
        >
          <View
            style={[
              styles.ctaButton,
              (isSearching || travellersLoading || maxGuests < 1) && styles.ctaButtonDisabled,
            ]}
          >
            {isSearching || travellersLoading ? (
              <ActivityIndicator size="small" color={colors.sand} />
            ) : (
              <Text style={styles.ctaText}>Search Hotels</Text>
            )}
          </View>
        </Pressable>
      </ScrollView>

      <DateRangeSheet
        visible={datesOpen}
        checkIn={checkIn}
        checkOut={checkOut}
        title="Select Dates"
        footerHint={null}
        onClose={() => setDatesOpen(false)}
        onApply={(nextCheckIn, nextCheckOut) => {
          setCheckIn(nextCheckIn);
          if (nextCheckOut) {
            setCheckOut(nextCheckOut);
          } else {
            setCheckOut(addDays(nextCheckIn, 1));
          }
          setDatesOpen(false);
        }}
      />
    </>
  );
}

const styles = StyleSheet.create({
  scroll: {
    flex: 1,
    backgroundColor: colors.card,
  },
  scrollContent: {
    paddingTop: 12,
    paddingBottom: 36,
    maxWidth: 560,
    width: '100%',
    alignSelf: 'center',
  },
  backPressable: {
    alignSelf: 'flex-start',
    marginBottom: 12,
  },
  backRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingVertical: 4,
  },
  backLabel: {
    fontFamily: fontFamily.manrope.medium,
    fontSize: 14,
    color: colors.forest,
  },
  headerBlock: {
    marginBottom: 20,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  title: {
    fontFamily: fontFamily.cormorant.regular,
    fontSize: 34,
    lineHeight: 38,
    color: colors.forest,
  },
  memberBadge: {
    backgroundColor: '#EAE3D5',
    paddingHorizontal: 14,
    paddingVertical: 5,
    borderRadius: 999,
  },
  memberBadgeText: {
    fontFamily: fontFamily.manrope.semibold,
    fontSize: 12,
    color: colors.forest,
  },
  subtitle: {
    marginTop: 6,
    fontFamily: fontFamily.manrope.regular,
    fontSize: 14,
    lineHeight: 20,
    color: colors.muted,
  },
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
  },
  destinationSection: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 18,
    paddingTop: 16,
    paddingBottom: 14,
    gap: 14,
  },
  destinationIconWell: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: '#EAE3D5',
    alignItems: 'center',
    justifyContent: 'center',
  },
  destinationTextCol: {
    flex: 1,
    gap: 2,
  },
  sectionLabel: {
    fontFamily: fontFamily.manrope.semibold,
    fontSize: 11,
    letterSpacing: 0.8,
    color: colors.muted,
  },
  destinationInput: {
    fontFamily: fontFamily.manrope.medium,
    fontSize: 16,
    color: colors.forest,
    paddingVertical: 2,
    margin: 0,
  },
  clearButton: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: colors.card,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  suggestionsPanel: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
    backgroundColor: '#FBFAF8',
    paddingBottom: 6,
  },
  suggestionsHeadingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
    paddingTop: 12,
    paddingBottom: 4,
    gap: 8,
  },
  suggestionsHeading: {
    flex: 1,
    fontFamily: fontFamily.manrope.semibold,
    fontSize: 11,
    letterSpacing: 0.6,
    color: colors.muted,
    textTransform: 'uppercase',
  },
  suggestionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 18,
    paddingVertical: 12,
  },
  suggestionRowSelected: {
    backgroundColor: '#F1EDE4',
  },
  suggestionIcon: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: '#EAE3D5',
    alignItems: 'center',
    justifyContent: 'center',
  },
  suggestionTextCol: {
    flex: 1,
    gap: 2,
  },
  suggestionTitle: {
    fontFamily: fontFamily.manrope.medium,
    fontSize: 15,
    color: colors.forest,
  },
  suggestionTitleSelected: {
    fontFamily: fontFamily.manrope.semibold,
  },
  suggestionSubtitle: {
    fontFamily: fontFamily.manrope.regular,
    fontSize: 12,
    color: colors.muted,
  },
  suggestionsEmpty: {
    paddingHorizontal: 18,
    paddingVertical: 12,
    fontFamily: fontFamily.manrope.regular,
    fontSize: 13,
    color: colors.muted,
  },
  divider: {
    height: 1,
    backgroundColor: colors.border,
  },
  datesSection: {
    paddingHorizontal: 18,
    paddingTop: 18,
    paddingBottom: 18,
  },
  datesRow: {
    flexDirection: 'row',
    alignItems: 'stretch',
  },
  dateCol: {
    flex: 1,
    gap: 8,
  },
  dateColLeft: {
    paddingRight: 12,
    borderRightWidth: StyleSheet.hairlineWidth,
    borderRightColor: colors.border,
  },
  dateColRight: {
    paddingLeft: 14,
  },
  dateValueRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  dateValue: {
    fontFamily: fontFamily.manrope.medium,
    fontSize: 15,
    color: colors.forest,
    flexShrink: 1,
  },
  dateValueCompact: {
    fontSize: 13,
  },
  nightsText: {
    marginTop: 16,
    fontFamily: fontFamily.manrope.regular,
    fontSize: 13,
    color: colors.muted,
  },
  guestsSection: {
    paddingHorizontal: 18,
    paddingTop: 18,
    paddingBottom: 16,
  },
  guestsHeading: {
    marginBottom: 6,
  },
  guestsSummary: {
    marginBottom: 4,
    fontFamily: fontFamily.manrope.semibold,
    fontSize: 16,
    color: colors.forest,
  },
  travellerHint: {
    marginBottom: 14,
    fontFamily: fontFamily.manrope.regular,
    fontSize: 12,
    lineHeight: 17,
    color: colors.muted,
  },
  roomCard: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 14,
    backgroundColor: '#FBFAF8',
    paddingHorizontal: 14,
    paddingTop: 12,
    paddingBottom: 10,
    marginBottom: 10,
  },
  roomCardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  roomCardTitle: {
    fontFamily: fontFamily.manrope.semibold,
    fontSize: 14,
    color: colors.forest,
  },
  roomRemoveText: {
    fontFamily: fontFamily.manrope.medium,
    fontSize: 13,
    color: colors.muted,
  },
  roomGuestRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 6,
  },
  roomGuestCopy: {
    flex: 1,
    paddingRight: 12,
    gap: 2,
  },
  roomGuestHint: {
    fontFamily: fontFamily.manrope.regular,
    fontSize: 12,
    color: colors.muted,
  },
  stepperLabel: {
    fontFamily: fontFamily.manrope.medium,
    fontSize: 15,
    color: colors.forest,
  },
  stepperControls: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  stepperButton: {
    width: 38,
    height: 38,
    borderRadius: 19,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepperDisabled: {
    opacity: 0.35,
  },
  stepperCount: {
    minWidth: 20,
    textAlign: 'center',
    fontFamily: fontFamily.manrope.medium,
    fontSize: 15,
    color: colors.forest,
  },
  addRoomPressable: {
    marginTop: 2,
  },
  addRoomButton: {
    minHeight: 44,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    borderStyle: 'dashed',
    backgroundColor: '#FFFFFF',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 14,
  },
  addRoomText: {
    fontFamily: fontFamily.manrope.semibold,
    fontSize: 14,
    color: colors.forest,
  },
  errorBanner: {
    marginTop: 16,
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    backgroundColor: '#F7F1E8',
    borderWidth: 1,
    borderColor: '#DDD0BA',
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  errorBannerText: {
    flex: 1,
    fontFamily: fontFamily.manrope.medium,
    fontSize: 13,
    lineHeight: 18,
    color: '#80513F',
  },
  infoBanner: {
    marginTop: 16,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#F3EEE4',
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  infoBannerText: {
    flex: 1,
    fontFamily: fontFamily.manrope.medium,
    fontSize: 13,
    lineHeight: 18,
    color: colors.forest,
  },
  retryInline: {
    fontFamily: fontFamily.manrope.semibold,
    fontSize: 13,
    color: colors.forest,
    textDecorationLine: 'underline',
  },
  ctaPressable: {
    marginTop: 22,
  },
  ctaButton: {
    backgroundColor: colors.forest,
    borderRadius: 14,
    minHeight: 54,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 20,
  },
  ctaButtonDisabled: {
    opacity: 0.7,
  },
  ctaText: {
    fontFamily: fontFamily.manrope.semibold,
    fontSize: 15,
    letterSpacing: 0.2,
    color: colors.sand,
  },
});
