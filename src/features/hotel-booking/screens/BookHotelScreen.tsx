import Feather from '@expo/vector-icons/Feather';
import DateTimePicker, { type DateTimePickerEvent } from '@react-native-community/datetimepicker';
import { addDays, differenceInCalendarDays, format } from 'date-fns';
import { useRouter } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';

import {
  resolveDestinationId,
  searchHotels,
  setLastHotelSearchSession,
  type HotelSearchParams,
} from '@/features/hotel-booking/api/hotelSearch';
import { homeContentInset } from '@/features/home/layout/homeContentInset';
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

type ActiveDateField = 'checkIn' | 'checkOut' | null;

export function BookHotelScreen() {
  const router = useRouter();
  const { width } = useWindowDimensions();
  const inset = useMemo(() => homeContentInset(width), [width]);
  const isCompact = width < 360;

  const [destination, setDestination] = useState('Miami, Florida');
  const [destinationModalVisible, setDestinationModalVisible] = useState(false);
  const [destinationQuery, setDestinationQuery] = useState('');

  const [checkIn, setCheckIn] = useState<Date>(() => addDays(new Date(), 30));
  const [checkOut, setCheckOut] = useState<Date>(() => addDays(new Date(), 32));
  const [activeDateField, setActiveDateField] = useState<ActiveDateField>(null);

  const [rooms, setRooms] = useState(1);
  const [adultsByRoom, setAdultsByRoom] = useState<number[]>([2]);
  const [isSearching, setIsSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);

  const nights = useMemo(() => {
    const diff = differenceInCalendarDays(checkOut, checkIn);
    return Math.max(1, diff);
  }, [checkIn, checkOut]);

  const filteredDestinations = useMemo(() => {
    const q = destinationQuery.trim().toLowerCase();
    if (!q) return [...POPULAR_DESTINATIONS];
    return POPULAR_DESTINATIONS.filter((item) => item.toLowerCase().includes(q));
  }, [destinationQuery]);

  const handleRoomsChange = useCallback((delta: number) => {
    setRooms((prev) => {
      const next = Math.min(MAX_ROOMS, Math.max(MIN_ROOMS, prev + delta));
      setAdultsByRoom((current) => {
        if (next > current.length) {
          return [...current, ...Array.from({ length: next - current.length }, () => 2)];
        }
        return current.slice(0, next);
      });
      return next;
    });
  }, []);

  const handleAdultsChange = useCallback((roomIndex: number, delta: number) => {
    setAdultsByRoom((prev) =>
      prev.map((count, idx) =>
        idx === roomIndex ? Math.min(MAX_ADULTS, Math.max(MIN_ADULTS, count + delta)) : count,
      ),
    );
  }, []);

  const handleDateChange = useCallback(
    (event: DateTimePickerEvent, selectedDate?: Date) => {
      if (Platform.OS === 'android') {
        setActiveDateField(null);
      }
      if (event.type === 'dismissed' || !selectedDate) {
        return;
      }
      if (activeDateField === 'checkIn') {
        setCheckIn(selectedDate);
        if (differenceInCalendarDays(checkOut, selectedDate) < 1) {
          setCheckOut(addDays(selectedDate, 1));
        }
      } else if (activeDateField === 'checkOut') {
        const minCheckOut = addDays(checkIn, 1);
        setCheckOut(selectedDate < minCheckOut ? minCheckOut : selectedDate);
      }
    },
    [activeDateField, checkIn, checkOut],
  );

  const handleSelectDestination = useCallback((value: string) => {
    const trimmed = value.trim();
    if (trimmed) {
      setDestination(trimmed);
    }
    setDestinationQuery('');
    setDestinationModalVisible(false);
  }, []);

  const handleSearchHotels = useCallback(async () => {
    if (isSearching) return;
    setSearchError(null);
    setIsSearching(true);

    const params: HotelSearchParams = {
      destinationId: resolveDestinationId(destination),
      checkInDate: format(checkIn, 'yyyy-MM-dd'),
      checkOutDate: format(checkOut, 'yyyy-MM-dd'),
      occupancies: adultsByRoom.map((adults) => ({ adults })),
      page: 0,
      propertyTypes: ['HOTEL', 'RESORT'],
    };

    try {
      const response = await searchHotels(params);
      setLastHotelSearchSession({
        destinationLabel: destination,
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
  }, [adultsByRoom, checkIn, checkOut, destination, isSearching, router]);

  return (
    <ScrollView
      style={styles.scroll}
      contentContainerStyle={[styles.scrollContent, { paddingHorizontal: inset }]}
      showsVerticalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Go back"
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
          <Text style={styles.title}>Find a hotel</Text>
          <View style={styles.memberBadge}>
            <Text style={styles.memberBadgeText}>Member</Text>
          </View>
        </View>
        <Text style={styles.subtitle}>Search stays for your next journey.</Text>
      </View>

      <View style={styles.card}>
        {/* Destination */}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Destination: ${destination}`}
          onPress={() => {
            setDestinationQuery('');
            setDestinationModalVisible(true);
          }}
        >
          <View style={styles.destinationSection}>
            <View style={styles.destinationIconWell}>
              <Feather name="map-pin" size={17} color={colors.forest} />
            </View>
            <View style={styles.destinationTextCol}>
              <Text style={styles.sectionLabel}>DESTINATION</Text>
              <Text style={styles.destinationValue} numberOfLines={1}>
                {destination}
              </Text>
            </View>
            <Feather name="chevron-right" size={18} color={colors.muted} />
          </View>
        </Pressable>

        <View style={styles.divider} />

        {/* Check-in / Check-out */}
        <View style={styles.datesSection}>
          <View style={styles.datesRow}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Check-in date: ${format(checkIn, 'd MMM yyyy')}`}
              onPress={() => setActiveDateField('checkIn')}
              style={[styles.dateCol, styles.dateColLeft]}
            >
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
            </Pressable>

            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Check-out date: ${format(checkOut, 'd MMM yyyy')}`}
              onPress={() => setActiveDateField('checkOut')}
              style={[styles.dateCol, styles.dateColRight]}
            >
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
            </Pressable>
          </View>

          <Text style={styles.nightsText}>
            {nights} {nights === 1 ? 'night' : 'nights'}
          </Text>
        </View>

        <View style={styles.divider} />

        {/* Rooms and Guests */}
        <View style={styles.guestsSection}>
          <Text style={[styles.sectionLabel, styles.guestsHeading]}>ROOMS AND GUESTS</Text>

          <View style={styles.stepperRow}>
            <Text style={styles.stepperLabel}>Rooms</Text>
            <View style={styles.stepperControls}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Decrease rooms"
                disabled={rooms <= MIN_ROOMS}
                onPress={() => handleRoomsChange(-1)}
              >
                <View style={[styles.stepperButton, rooms <= MIN_ROOMS && styles.stepperDisabled]}>
                  <Feather name="minus" size={15} color={colors.forest} />
                </View>
              </Pressable>
              <Text style={styles.stepperCount}>{rooms}</Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Increase rooms"
                disabled={rooms >= MAX_ROOMS}
                onPress={() => handleRoomsChange(1)}
              >
                <View style={[styles.stepperButton, rooms >= MAX_ROOMS && styles.stepperDisabled]}>
                  <Feather name="plus" size={15} color={colors.forest} />
                </View>
              </Pressable>
            </View>
          </View>

          {adultsByRoom.map((adultCount, index) => (
            <View key={`room-${index + 1}`}>
              <View style={styles.rowDivider} />
              <View style={styles.stepperRow}>
                <Text style={styles.stepperLabel}>Adults, Room {index + 1}</Text>
                <View style={styles.stepperControls}>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Decrease adults for Room ${index + 1}`}
                    disabled={adultCount <= MIN_ADULTS}
                    onPress={() => handleAdultsChange(index, -1)}
                  >
                    <View
                      style={[
                        styles.stepperButton,
                        adultCount <= MIN_ADULTS && styles.stepperDisabled,
                      ]}
                    >
                      <Feather name="minus" size={15} color={colors.forest} />
                    </View>
                  </Pressable>
                  <Text style={styles.stepperCount}>{adultCount}</Text>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Increase adults for Room ${index + 1}`}
                    disabled={adultCount >= MAX_ADULTS}
                    onPress={() => handleAdultsChange(index, 1)}
                  >
                    <View
                      style={[
                        styles.stepperButton,
                        adultCount >= MAX_ADULTS && styles.stepperDisabled,
                      ]}
                    >
                      <Feather name="plus" size={15} color={colors.forest} />
                    </View>
                  </Pressable>
                </View>
              </View>
            </View>
          ))}
        </View>
      </View>

      {searchError ? (
        <View style={styles.errorBanner}>
          <Feather name="alert-circle" size={16} color="#8B2635" />
          <Text style={styles.errorBannerText}>{searchError}</Text>
        </View>
      ) : null}

      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Search hotels"
        disabled={isSearching}
        onPress={() => void handleSearchHotels()}
        style={styles.ctaPressable}
      >
        <View style={[styles.ctaButton, isSearching && styles.ctaButtonDisabled]}>
          {isSearching ? (
            <ActivityIndicator size="small" color={colors.sand} />
          ) : (
            <Text style={styles.ctaText}>Search hotels</Text>
          )}
        </View>
      </Pressable>

      {/* Destination Picker Modal */}
      <Modal
        visible={destinationModalVisible}
        animationType="slide"
        transparent
        onRequestClose={() => setDestinationModalVisible(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalSheet}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Select destination</Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Close destination picker"
                onPress={() => setDestinationModalVisible(false)}
              >
                <Feather name="x" size={20} color={colors.forest} />
              </Pressable>
            </View>

            <View style={styles.searchInputWrap}>
              <Feather name="search" size={16} color={colors.muted} />
              <TextInput
                value={destinationQuery}
                onChangeText={setDestinationQuery}
                placeholder="City, region, or hotel"
                placeholderTextColor={colors.muted}
                style={styles.searchInput}
                autoFocus
                returnKeyType="done"
                onSubmitEditing={() => {
                  if (destinationQuery.trim()) {
                    handleSelectDestination(destinationQuery);
                  }
                }}
              />
            </View>

            {destinationQuery.trim().length > 0 ? (
              <Pressable onPress={() => handleSelectDestination(destinationQuery)}>
                <View style={styles.customOptionRow}>
                  <Feather name="map-pin" size={15} color={colors.forest} />
                  <Text style={styles.customOptionText}>{`Use "${destinationQuery.trim()}"`}</Text>
                </View>
              </Pressable>
            ) : null}

            <ScrollView style={styles.destinationList} keyboardShouldPersistTaps="handled">
              {filteredDestinations.map((item) => {
                const selected = item === destination;
                return (
                  <Pressable key={item} onPress={() => handleSelectDestination(item)}>
                    <View style={styles.destinationOptionRow}>
                      <Text
                        style={[
                          styles.destinationOptionText,
                          selected && styles.destinationOptionSelected,
                        ]}
                      >
                        {item}
                      </Text>
                      {selected ? <Feather name="check" size={16} color={colors.forest} /> : null}
                    </View>
                  </Pressable>
                );
              })}
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* Android native DateTimePicker */}
      {Platform.OS === 'android' && activeDateField !== null ? (
        <DateTimePicker
          value={activeDateField === 'checkIn' ? checkIn : checkOut}
          mode="date"
          display="default"
          minimumDate={activeDateField === 'checkIn' ? new Date() : addDays(checkIn, 1)}
          onChange={handleDateChange}
        />
      ) : null}

      {/* iOS DateTimePicker Modal */}
      {Platform.OS === 'ios' ? (
        <Modal
          visible={activeDateField !== null}
          transparent
          animationType="fade"
          onRequestClose={() => setActiveDateField(null)}
        >
          <View style={styles.modalBackdrop}>
            <View style={styles.iosDateSheet}>
              <View style={styles.modalHeader}>
                <Text style={styles.modalTitle}>
                  {activeDateField === 'checkIn' ? 'Check-in date' : 'Check-out date'}
                </Text>
                <Pressable onPress={() => setActiveDateField(null)}>
                  <Text style={styles.doneButtonText}>Done</Text>
                </Pressable>
              </View>
              {activeDateField !== null ? (
                <DateTimePicker
                  value={activeDateField === 'checkIn' ? checkIn : checkOut}
                  mode="date"
                  display="inline"
                  minimumDate={activeDateField === 'checkIn' ? new Date() : addDays(checkIn, 1)}
                  onChange={handleDateChange}
                  accentColor={colors.forest}
                />
              ) : null}
            </View>
          </View>
        </Modal>
      ) : null}
    </ScrollView>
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
    overflow: 'hidden',
  },
  destinationSection: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 18,
    paddingVertical: 18,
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
    gap: 3,
  },
  sectionLabel: {
    fontFamily: fontFamily.manrope.semibold,
    fontSize: 11,
    letterSpacing: 0.8,
    color: colors.muted,
  },
  destinationValue: {
    fontFamily: fontFamily.manrope.medium,
    fontSize: 16,
    color: colors.forest,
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
    paddingBottom: 14,
  },
  guestsHeading: {
    marginBottom: 12,
  },
  stepperRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 10,
  },
  stepperLabel: {
    fontFamily: fontFamily.manrope.regular,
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
  rowDivider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: colors.border,
    marginVertical: 4,
  },
  errorBanner: {
    marginTop: 16,
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    backgroundColor: '#FDECEC',
    borderWidth: 1,
    borderColor: '#F5C2C7',
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  errorBannerText: {
    flex: 1,
    fontFamily: fontFamily.manrope.medium,
    fontSize: 13,
    lineHeight: 18,
    color: '#8B2635',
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
    maxHeight: '72%',
  },
  iosDateSheet: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    paddingHorizontal: 16,
    paddingTop: 16,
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
  doneButtonText: {
    fontFamily: fontFamily.manrope.semibold,
    fontSize: 15,
    color: colors.forest,
  },
  searchInputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 12,
    paddingHorizontal: 12,
    minHeight: 44,
    backgroundColor: colors.card,
  },
  searchInput: {
    flex: 1,
    fontFamily: fontFamily.manrope.regular,
    fontSize: 15,
    color: colors.forest,
    paddingVertical: 8,
  },
  customOptionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  customOptionText: {
    fontFamily: fontFamily.manrope.medium,
    fontSize: 15,
    color: colors.forest,
  },
  destinationList: {
    marginTop: 6,
  },
  destinationOptionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  destinationOptionText: {
    fontFamily: fontFamily.manrope.regular,
    fontSize: 15,
    color: colors.forest,
  },
  destinationOptionSelected: {
    fontFamily: fontFamily.manrope.semibold,
  },
});
