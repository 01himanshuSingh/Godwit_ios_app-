import Feather from '@expo/vector-icons/Feather';
import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import {
  KeyboardAvoidingView,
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
  setGuestDetailsDraft,
  type HotelBookingGuest,
} from '@/features/hotel-booking/api/hotelBooking';
import {
  linkedTravellerDisplayName,
  type LinkedTraveller,
} from '@/features/hotel-booking/api/linkedTravellers';
import { getActiveBookingQuote } from '@/features/hotel-booking/api/hotelPriceCheck';
import { HotelSearchStateCard } from '@/features/hotel-booking/components/HotelSearchStateCard';
import { useLinkedTravellers } from '@/features/hotel-booking/hooks/useLinkedTravellers';
import { homeContentInset } from '@/features/home/layout/homeContentInset';
import { requestMainTab } from '@/features/home/tabBar/mainTabSelection';
import { getClientProfileSafe } from '@/lib/firebase/clients';
import { useActiveClientProfile } from '@/lib/session/useActiveClientProfile';
import { ScreenBootLoader } from '@/ui/loading';
import { colors } from '@/ui/tokens/colors';
import { fontFamily } from '@/ui/tokens/typography';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

type GuestSlot = {
  roomIndex: number;
  guestIndex: number;
};

function formatCountdown(totalSeconds: number): string {
  const safe = Math.max(0, totalSeconds);
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

/** Split a CRM phone string (e.g. "+91 9876543210") + optional dial code into checkout fields. */
function parseProfilePhone(
  rawPhone: string | null | undefined,
  rawCountryCode: string | null | undefined,
): { countryCode: string; phoneNumber: string } {
  const explicitCodeDigits = (rawCountryCode ?? '').replace(/\D/g, '');
  const trimmed = (rawPhone ?? '').trim();

  if (explicitCodeDigits) {
    const code = `+${explicitCodeDigits}`;
    const digits = trimmed.replace(/\D/g, '');
    const number =
      digits.startsWith(explicitCodeDigits) && digits.length > explicitCodeDigits.length + 5
        ? digits.slice(explicitCodeDigits.length)
        : digits;
    return { countryCode: code, phoneNumber: number };
  }

  if (trimmed.startsWith('+')) {
    const match = trimmed.match(/^\+(\d{1,3})[\s\-()]*(.+)$/);
    if (match) {
      return {
        countryCode: `+${match[1]}`,
        phoneNumber: match[2].replace(/\D/g, ''),
      };
    }
  }

  return {
    countryCode: '+1',
    phoneNumber: trimmed.replace(/\D/g, ''),
  };
}

export function HotelGuestsScreen() {
  const router = useRouter();
  const { width } = useWindowDimensions();
  const inset = homeContentInset(width);

  const quote = getActiveBookingQuote();
  const occupancies = quote?.occupancies?.length ? quote.occupancies : [{ adults: 1 }];
  const requiredAdults = occupancies.reduce((sum, occ) => sum + Math.max(1, occ.adults), 0);

  const travellersQuery = useLinkedTravellers();
  const travellers = travellersQuery.travellers;
  const adultTravellers = travellers.filter((t) => t.type !== 'child');

  const [secondsLeft, setSecondsLeft] = useState<number>(() => {
    if (quote?.expiresAt) {
      const parsed = Date.parse(quote.expiresAt);
      if (!Number.isNaN(parsed)) {
        return Math.max(0, Math.floor((parsed - Date.now()) / 1000));
      }
    }
    return quote?.expiresInSeconds ?? 0;
  });

  useEffect(() => {
    if (!quote?.expiresAt) return;
    const interval = setInterval(() => {
      const remaining = Math.max(0, Math.floor((Date.parse(quote.expiresAt!) - Date.now()) / 1000));
      setSecondsLeft(remaining);
    }, 1000);
    return () => clearInterval(interval);
  }, [quote?.expiresAt]);

  const { profile: sessionProfile, isHydrating: isProfileHydrating } = useActiveClientProfile();
  const adminId = sessionProfile?.adminId?.trim() ?? '';
  const clientId = sessionProfile?.clientId?.trim() ?? '';

  const clientProfileQuery = useQuery({
    queryKey: ['profile', 'client', adminId, clientId],
    queryFn: () => getClientProfileSafe(adminId, clientId),
    enabled: !isProfileHydrating && Boolean(adminId && clientId),
    staleTime: 5 * 60 * 1000,
  });

  const clientProfile = clientProfileQuery.data?.profile ?? null;
  const defaultEmail =
    clientProfile?.contactEmail?.trim() || sessionProfile?.contactEmail?.trim() || '';
  const defaultPhone = useMemo(
    () => parseProfilePhone(clientProfile?.contactPhone, clientProfile?.phoneCountryCode),
    [clientProfile?.contactPhone, clientProfile?.phoneCountryCode],
  );

  const [emailDraft, setEmailDraft] = useState<string | null>(null);
  const [countryCodeDraft, setCountryCodeDraft] = useState<string | null>(null);
  const [phoneNumberDraft, setPhoneNumberDraft] = useState<string | null>(null);

  const email = emailDraft ?? defaultEmail;
  const countryCode = countryCodeDraft ?? defaultPhone.countryCode;
  const phoneNumber = phoneNumberDraft ?? defaultPhone.phoneNumber;
  const setEmail = setEmailDraft;
  const setCountryCode = setCountryCodeDraft;
  const setPhoneNumber = setPhoneNumberDraft;
  const [selectedBySlot, setSelectedBySlot] = useState<(string | null)[][]>(() =>
    occupancies.map((occ) => Array.from({ length: Math.max(1, occ.adults) }, () => null)),
  );
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const [submitted, setSubmitted] = useState(false);
  const [termsModalVisible, setTermsModalVisible] = useState(false);
  const [pickerSlot, setPickerSlot] = useState<GuestSlot | null>(null);

  const markTouched = (key: string) => {
    setTouched((prev) => (prev[key] ? prev : { ...prev, [key]: true }));
  };

  const selectedIds = selectedBySlot.flat().filter((id): id is string => Boolean(id));

  const emailError = (() => {
    const trimmed = email.trim();
    if (!trimmed) return 'Email is required';
    if (!EMAIL_REGEX.test(trimmed)) return 'Enter a valid email address';
    return null;
  })();

  const phoneError = (() => {
    const cleanCode = countryCode.replace(/\D/g, '');
    const cleanNum = phoneNumber.replace(/\D/g, '');
    if (cleanCode.length < 1 || cleanCode.length > 4) {
      return 'Enter a valid country code (e.g. +1 or +91)';
    }
    if (cleanNum.length < 7) return 'Enter a valid phone number';
    return null;
  })();

  const allSlotsFilled = selectedBySlot.every((room) => room.every(Boolean));
  const occupancyMatches =
    selectedBySlot.length === occupancies.length &&
    selectedBySlot.every((room, idx) => room.length === Math.max(1, occupancies[idx]?.adults ?? 1));

  const isFormValid =
    !emailError && !phoneError && allSlotsFilled && occupancyMatches && acceptedTerms;

  const findTraveller = (travellerId: string | null): LinkedTraveller | null => {
    if (!travellerId) return null;
    return travellers.find((t) => t.travellerId === travellerId) ?? null;
  };

  const availableForSlot = (slot: GuestSlot): LinkedTraveller[] => {
    const currentId = selectedBySlot[slot.roomIndex]?.[slot.guestIndex] ?? null;
    return adultTravellers.filter(
      (traveller) =>
        traveller.travellerId === currentId || !selectedIds.includes(traveller.travellerId),
    );
  };

  const assignTraveller = (slot: GuestSlot, travellerId: string) => {
    setSelectedBySlot((prev) =>
      prev.map((room, roomIdx) =>
        roomIdx === slot.roomIndex
          ? room.map((id, guestIdx) => (guestIdx === slot.guestIndex ? travellerId : id))
          : room,
      ),
    );
    setPickerSlot(null);
  };

  const clearTraveller = (slot: GuestSlot) => {
    setSelectedBySlot((prev) =>
      prev.map((room, roomIdx) =>
        roomIdx === slot.roomIndex
          ? room.map((id, guestIdx) => (guestIdx === slot.guestIndex ? null : id))
          : room,
      ),
    );
  };

  const handleContinueToReserve = () => {
    setSubmitted(true);
    if (!isFormValid) return;

    const rooms = selectedBySlot.map((room) => ({
      guests: room.map((travellerId) => {
        const traveller = findTraveller(travellerId);
        const guest: HotelBookingGuest = {
          travellerId: travellerId as string,
          type: 'adult',
          givenName: traveller?.givenName,
          surname: traveller?.surname,
        };
        return guest;
      }),
    }));

    setGuestDetailsDraft({
      holderContact: {
        email: email.trim(),
        phone: {
          countryCode: countryCode.replace(/\D/g, ''),
          number: phoneNumber.replace(/\D/g, ''),
        },
      },
      rooms,
      acceptedTerms: true,
    });

    router.push('/hotel-reserve');
  };

  const openTravellersProfile = () => {
    requestMainTab('profile');
    router.replace('/');
  };

  const showEmailError = (submitted || touched.email) && Boolean(emailError);
  const showPhoneError = (submitted || touched.phone) && Boolean(phoneError);

  if (travellersQuery.isLoading) {
    return <ScreenBootLoader accessibilityLabel="Loading linked travellers" />;
  }

  if (travellersQuery.isError) {
    return (
      <View style={[styles.root, { paddingHorizontal: inset, paddingTop: 24 }]}>
        <HotelSearchStateCard
          variant="error"
          title="We could not load travellers"
          buttonLabel="Retry"
          onRetry={() => void travellersQuery.refetch()}
          isRetrying={travellersQuery.isFetching}
        />
      </View>
    );
  }

  if (adultTravellers.length < requiredAdults) {
    return (
      <View style={[styles.root, { paddingHorizontal: inset, paddingTop: 24 }]}>
        <HotelSearchStateCard
          variant="empty"
          title="Not enough linked travellers"
          subtitle={`This stay needs ${requiredAdults} adult${requiredAdults === 1 ? '' : 's'}, but only ${adultTravellers.length} linked traveller${adultTravellers.length === 1 ? ' is' : 's are'} available.`}
          buttonLabel="Add Travellers"
          onChangeSearch={openTravellersProfile}
        />
      </View>
    );
  }

  if (!quote) {
    return (
      <View style={[styles.root, { paddingHorizontal: inset, paddingTop: 24 }]}>
        <HotelSearchStateCard
          variant="empty"
          title="Booking session missing"
          subtitle="Please review your room price first."
          buttonLabel="Go Back"
          onChangeSearch={() => router.back()}
        />
      </View>
    );
  }

  return (
    <KeyboardAvoidingView
      style={styles.root}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={[styles.scrollContent, { paddingHorizontal: inset }]}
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
            <Feather name="arrow-left" size={16} color={colors.forest} />
            <Text style={styles.backLabel}>Back</Text>
          </View>
        </Pressable>

        <View style={styles.stepperRow}>
          <View style={styles.stepItem}>
            <View style={styles.stepBar} />
            <Text style={styles.stepText}>Review</Text>
          </View>
          <View style={styles.stepItem}>
            <View style={[styles.stepBar, styles.stepBarActive]} />
            <Text style={[styles.stepText, styles.stepTextActive]}>Guests</Text>
          </View>
          <View style={styles.stepItem}>
            <View style={styles.stepBar} />
            <Text style={styles.stepText}>Reserve</Text>
          </View>
        </View>

        <View style={[styles.timerPill, secondsLeft === 0 && styles.timerPillExpired]}>
          <Feather name="clock" size={13} color={secondsLeft === 0 ? '#FFFFFF' : colors.forest} />
          <Text style={[styles.timerText, secondsLeft === 0 && styles.timerTextExpired]}>
            {secondsLeft === 0 ? 'Price expired' : `Price held for ${formatCountdown(secondsLeft)}`}
          </Text>
        </View>

        <View style={styles.headerBlock}>
          <Text style={styles.title}>Who&apos;s staying?</Text>
          <Text style={styles.subtitle}>
            Select linked travellers only. Names come from your CRM profiles.
          </Text>
        </View>

        <Text style={styles.sectionHeading}>CONTACT</Text>
        <View style={styles.card}>
          <View style={styles.fieldBlock}>
            <Text style={styles.fieldLabel}>EMAIL</Text>
            <TextInput
              value={email}
              onChangeText={setEmail}
              onBlur={() => markTouched('email')}
              placeholder="guest@example.com"
              placeholderTextColor={colors.muted}
              keyboardType="email-address"
              autoCapitalize="none"
              autoCorrect={false}
              style={[styles.input, showEmailError && styles.inputError]}
            />
            {showEmailError ? (
              <View style={styles.errorRow}>
                <Feather name="alert-circle" size={13} color="#B42318" />
                <Text style={styles.errorText}>{emailError}</Text>
              </View>
            ) : null}
          </View>

          <View style={styles.fieldBlock}>
            <Text style={styles.fieldLabel}>PHONE</Text>
            <View style={styles.phoneRow}>
              <TextInput
                value={countryCode}
                onChangeText={setCountryCode}
                onBlur={() => markTouched('phone')}
                placeholder="+1"
                placeholderTextColor={colors.muted}
                keyboardType="phone-pad"
                maxLength={5}
                style={[styles.input, styles.countryCodeInput, showPhoneError && styles.inputError]}
              />
              <TextInput
                value={phoneNumber}
                onChangeText={setPhoneNumber}
                onBlur={() => markTouched('phone')}
                placeholder="Phone number"
                placeholderTextColor={colors.muted}
                keyboardType="phone-pad"
                style={[styles.input, styles.phoneNumberInput, showPhoneError && styles.inputError]}
              />
            </View>
            {showPhoneError ? (
              <View style={styles.errorRow}>
                <Feather name="alert-circle" size={13} color="#B42318" />
                <Text style={styles.errorText}>{phoneError}</Text>
              </View>
            ) : null}
          </View>
        </View>

        {selectedBySlot.map((room, roomIdx) => (
          <View key={`room-section-${roomIdx}`} style={styles.roomGroup}>
            <Text style={styles.sectionHeading}>
              ROOM {roomIdx + 1} · {room.length} {room.length === 1 ? 'ADULT' : 'ADULTS'}
            </Text>
            <View style={styles.card}>
              {room.map((travellerId, guestIdx) => {
                const slot = { roomIndex: roomIdx, guestIndex: guestIdx };
                const traveller = findTraveller(travellerId);
                const missing =
                  (submitted || touched[`slot_${roomIdx}_${guestIdx}`]) && !travellerId;
                return (
                  <View
                    key={`guest-${roomIdx}-${guestIdx}`}
                    style={[styles.guestBlock, guestIdx > 0 && styles.guestBlockSpaced]}
                  >
                    <Text style={styles.adultTitle}>Adult {guestIdx + 1}</Text>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Select traveller for room ${roomIdx + 1} adult ${guestIdx + 1}`}
                      onPress={() => {
                        markTouched(`slot_${roomIdx}_${guestIdx}`);
                        setPickerSlot(slot);
                      }}
                    >
                      <View style={[styles.pickerButton, missing && styles.inputError]}>
                        <View style={styles.pickerTextCol}>
                          <Text style={styles.pickerLabel}>
                            {traveller ? linkedTravellerDisplayName(traveller) : 'Select Traveller'}
                          </Text>
                          <Text style={styles.pickerHint}>
                            {traveller ? 'Linked traveller' : 'Choose from your client list'}
                          </Text>
                        </View>
                        <Feather name="chevron-down" size={16} color={colors.muted} />
                      </View>
                    </Pressable>
                    {traveller ? (
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel="Clear Traveller"
                        onPress={() => clearTraveller(slot)}
                        style={styles.clearLink}
                      >
                        <Text style={styles.clearLinkText}>Clear</Text>
                      </Pressable>
                    ) : null}
                    {missing ? (
                      <View style={styles.errorRow}>
                        <Feather name="alert-circle" size={13} color="#B42318" />
                        <Text style={styles.errorText}>Select a linked traveller</Text>
                      </View>
                    ) : null}
                  </View>
                );
              })}
              <Text style={styles.adultsOnlyNote}>
                Only linked travellers can be booked. Free-text names are not allowed.
              </Text>
            </View>
          </View>
        ))}

        <Pressable
          accessibilityRole="checkbox"
          accessibilityState={{ checked: acceptedTerms }}
          onPress={() => setAcceptedTerms((prev) => !prev)}
          style={styles.termsRow}
        >
          <View style={[styles.checkbox, acceptedTerms && styles.checkboxChecked]}>
            {acceptedTerms ? <Feather name="check" size={13} color={colors.sand} /> : null}
          </View>
          <Text style={styles.termsLabel}>
            I accept the{' '}
            <Text style={styles.termsLink} onPress={() => setTermsModalVisible(true)}>
              terms
            </Text>{' '}
            and the cancellation rule
          </Text>
        </Pressable>
      </ScrollView>

      <View style={[styles.bottomBar, { paddingHorizontal: inset, paddingBottom: 24 }]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Continue To Reserve"
          onPress={handleContinueToReserve}
        >
          <View style={[styles.ctaButton, !isFormValid && styles.ctaButtonDisabled]}>
            <Text style={styles.ctaButtonText}>Continue To Reserve</Text>
          </View>
        </Pressable>
      </View>

      <Modal
        visible={pickerSlot !== null}
        transparent
        animationType="slide"
        onRequestClose={() => setPickerSlot(null)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalSheet}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Select Traveller</Text>
              <Pressable onPress={() => setPickerSlot(null)}>
                <Feather name="x" size={20} color={colors.forest} />
              </Pressable>
            </View>
            <ScrollView keyboardShouldPersistTaps="handled">
              {pickerSlot
                ? availableForSlot(pickerSlot).map((traveller) => {
                    const selected =
                      selectedBySlot[pickerSlot.roomIndex]?.[pickerSlot.guestIndex] ===
                      traveller.travellerId;
                    return (
                      <Pressable
                        key={traveller.travellerId}
                        onPress={() => assignTraveller(pickerSlot, traveller.travellerId)}
                      >
                        <View
                          style={[styles.travellerRow, selected && styles.travellerRowSelected]}
                        >
                          <View style={styles.travellerIcon}>
                            <Feather name="user" size={14} color={colors.forest} />
                          </View>
                          <View style={styles.travellerTextCol}>
                            <Text style={styles.travellerName}>
                              {linkedTravellerDisplayName(traveller)}
                            </Text>
                            <Text style={styles.travellerMeta}>Adult · Linked traveller</Text>
                          </View>
                          {selected ? (
                            <Feather name="check" size={16} color={colors.forest} />
                          ) : null}
                        </View>
                      </Pressable>
                    );
                  })
                : null}
              {pickerSlot && availableForSlot(pickerSlot).length === 0 ? (
                <Text style={styles.emptyPicker}>
                  No more travellers available. Clear another slot or add travellers.
                </Text>
              ) : null}
            </ScrollView>
          </View>
        </View>
      </Modal>

      <Modal
        visible={termsModalVisible}
        transparent
        animationType="slide"
        onRequestClose={() => setTermsModalVisible(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalSheet}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Booking terms & cancellation</Text>
              <Pressable onPress={() => setTermsModalVisible(false)}>
                <Feather name="x" size={20} color={colors.forest} />
              </Pressable>
            </View>
            <Text style={styles.modalBody}>
              {quote.cancellationPolicy?.description ||
                'Selected travellers must match government-issued photo ID at check-in. Cancellation and modification rules apply as shown on the rate summary.'}
            </Text>
          </View>
        </View>
      </Modal>
    </KeyboardAvoidingView>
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
    gap: 12,
  },
  backPressable: {
    alignSelf: 'flex-start',
  },
  backRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 4,
  },
  backLabel: {
    fontFamily: fontFamily.manrope.medium,
    fontSize: 14,
    color: colors.forest,
  },
  stepperRow: {
    flexDirection: 'row',
    gap: 8,
  },
  stepItem: {
    flex: 1,
    gap: 6,
  },
  stepBar: {
    height: 3,
    borderRadius: 999,
    backgroundColor: colors.border,
  },
  stepBarActive: {
    backgroundColor: colors.forest,
  },
  stepText: {
    fontFamily: fontFamily.manrope.medium,
    fontSize: 12,
    color: colors.muted,
  },
  stepTextActive: {
    color: colors.forest,
  },
  timerPill: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colors.sand,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  timerPillExpired: {
    backgroundColor: '#8B2635',
  },
  timerText: {
    fontFamily: fontFamily.manrope.semibold,
    fontSize: 12,
    color: colors.forest,
  },
  timerTextExpired: {
    color: '#FFFFFF',
  },
  headerBlock: {
    gap: 4,
  },
  title: {
    fontFamily: fontFamily.cormorant.medium,
    fontSize: 30,
    lineHeight: 34,
    color: colors.forest,
  },
  subtitle: {
    fontFamily: fontFamily.manrope.regular,
    fontSize: 13,
    lineHeight: 18,
    color: colors.muted,
  },
  sectionHeading: {
    marginTop: 4,
    fontFamily: fontFamily.manrope.semibold,
    fontSize: 11,
    letterSpacing: 0.8,
    color: colors.fieldLabel,
  },
  card: {
    backgroundColor: colors.card,
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    paddingHorizontal: 14,
    paddingVertical: 14,
    gap: 12,
  },
  fieldBlock: {
    gap: 6,
  },
  fieldLabel: {
    fontFamily: fontFamily.manrope.semibold,
    fontSize: 11,
    letterSpacing: 0.7,
    color: colors.fieldLabel,
  },
  input: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 12,
    minHeight: 44,
    paddingHorizontal: 12,
    fontFamily: fontFamily.manrope.regular,
    fontSize: 15,
    color: colors.forest,
    backgroundColor: '#FFFFFF',
  },
  inputError: {
    borderColor: '#E5A3A0',
  },
  phoneRow: {
    flexDirection: 'row',
    gap: 8,
  },
  countryCodeInput: {
    width: 78,
  },
  phoneNumberInput: {
    flex: 1,
  },
  errorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  errorText: {
    fontFamily: fontFamily.manrope.medium,
    fontSize: 12,
    color: '#B42318',
  },
  roomGroup: {
    gap: 8,
  },
  guestBlock: {
    gap: 8,
  },
  guestBlockSpaced: {
    marginTop: 8,
    paddingTop: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
  adultTitle: {
    fontFamily: fontFamily.manrope.semibold,
    fontSize: 14,
    color: colors.forest,
  },
  pickerButton: {
    minHeight: 56,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 12,
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  pickerTextCol: {
    flex: 1,
    gap: 2,
  },
  pickerLabel: {
    fontFamily: fontFamily.manrope.medium,
    fontSize: 15,
    color: colors.forest,
  },
  pickerHint: {
    fontFamily: fontFamily.manrope.regular,
    fontSize: 12,
    color: colors.muted,
  },
  clearLink: {
    alignSelf: 'flex-start',
  },
  clearLinkText: {
    fontFamily: fontFamily.manrope.semibold,
    fontSize: 12,
    color: colors.muted,
    textDecorationLine: 'underline',
  },
  adultsOnlyNote: {
    fontFamily: fontFamily.manrope.regular,
    fontSize: 12,
    color: colors.muted,
  },
  termsRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    paddingVertical: 4,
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
    marginTop: 1,
  },
  checkboxChecked: {
    backgroundColor: colors.forest,
    borderColor: colors.forest,
  },
  termsLabel: {
    flex: 1,
    fontFamily: fontFamily.manrope.regular,
    fontSize: 13,
    lineHeight: 19,
    color: colors.forest,
  },
  termsLink: {
    fontFamily: fontFamily.manrope.semibold,
    textDecorationLine: 'underline',
  },
  bottomBar: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
    backgroundColor: colors.background,
    paddingTop: 12,
    paddingBottom: 18,
  },
  ctaButton: {
    backgroundColor: colors.forest,
    borderRadius: 14,
    minHeight: 52,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ctaButtonDisabled: {
    opacity: 0.45,
  },
  ctaButtonText: {
    fontFamily: fontFamily.manrope.semibold,
    fontSize: 15,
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
    paddingHorizontal: 18,
    paddingTop: 16,
    paddingBottom: 28,
    maxHeight: '72%',
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  modalTitle: {
    fontFamily: fontFamily.manrope.semibold,
    fontSize: 16,
    color: colors.forest,
  },
  modalBody: {
    fontFamily: fontFamily.manrope.regular,
    fontSize: 14,
    lineHeight: 21,
    color: colors.muted,
  },
  travellerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  travellerRowSelected: {
    backgroundColor: '#F4F0E7',
    marginHorizontal: -8,
    paddingHorizontal: 8,
    borderRadius: 10,
  },
  travellerIcon: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: colors.sand,
    alignItems: 'center',
    justifyContent: 'center',
  },
  travellerTextCol: {
    flex: 1,
    gap: 2,
  },
  travellerName: {
    fontFamily: fontFamily.manrope.medium,
    fontSize: 15,
    color: colors.forest,
  },
  travellerMeta: {
    fontFamily: fontFamily.manrope.regular,
    fontSize: 12,
    color: colors.muted,
  },
  emptyPicker: {
    paddingVertical: 18,
    fontFamily: fontFamily.manrope.regular,
    fontSize: 13,
    color: colors.muted,
    textAlign: 'center',
  },
});
