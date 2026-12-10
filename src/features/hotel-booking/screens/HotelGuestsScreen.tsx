import Feather from '@expo/vector-icons/Feather';
import { useRouter } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import {
  Alert,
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
  type HotelBookingRoom,
} from '@/features/hotel-booking/api/hotelBooking';
import { getActiveBookingQuote } from '@/features/hotel-booking/api/hotelPriceCheck';
import { homeContentInset } from '@/features/home/layout/homeContentInset';
import { colors } from '@/ui/tokens/colors';
import { fontFamily } from '@/ui/tokens/typography';

type GuestFormEntry = {
  givenName: string;
  surname: string;
};

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function formatCountdown(totalSeconds: number): string {
  const safe = Math.max(0, totalSeconds);
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function HotelGuestsScreen() {
  const router = useRouter();
  const { width } = useWindowDimensions();
  const inset = useMemo(() => homeContentInset(width), [width]);

  const quote = getActiveBookingQuote();
  const occupancies = useMemo(
    () => (quote?.occupancies?.length ? quote.occupancies : [{ adults: 2 }]),
    [quote?.occupancies],
  );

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

  const [email, setEmail] = useState('');
  const [countryCode, setCountryCode] = useState('+1');
  const [phoneNumber, setPhoneNumber] = useState('');
  const [roomsGuests, setRoomsGuests] = useState<GuestFormEntry[][]>(() =>
    occupancies.map((occ) =>
      Array.from({ length: Math.max(1, occ.adults) }, () => ({
        givenName: '',
        surname: '',
      })),
    ),
  );
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const [submitted, setSubmitted] = useState(false);
  const [termsModalVisible, setTermsModalVisible] = useState(false);

  const markTouched = (key: string) => {
    setTouched((prev) => (prev[key] ? prev : { ...prev, [key]: true }));
  };

  const updateGuestField = (
    roomIdx: number,
    guestIdx: number,
    field: 'givenName' | 'surname',
    value: string,
  ) => {
    setRoomsGuests((prev) =>
      prev.map((room, rIdx) =>
        rIdx === roomIdx
          ? room.map((guest, gIdx) => (gIdx === guestIdx ? { ...guest, [field]: value } : guest))
          : room,
      ),
    );
  };

  const emailError = useMemo(() => {
    const trimmed = email.trim();
    if (!trimmed) return 'Email is required';
    if (!EMAIL_REGEX.test(trimmed)) return 'Enter a valid email address';
    return null;
  }, [email]);

  const phoneError = useMemo(() => {
    const cleanCode = countryCode.replace(/\D/g, '');
    const cleanNum = phoneNumber.replace(/\D/g, '');
    if (!cleanCode) return 'Enter a valid country code';
    if (cleanNum.length < 7) return 'Enter a valid phone number';
    return null;
  }, [countryCode, phoneNumber]);

  const allGuestsValid = useMemo(
    () =>
      roomsGuests.every((room) =>
        room.every((g) => g.givenName.trim().length > 0 && g.surname.trim().length > 0),
      ),
    [roomsGuests],
  );

  const isFormValid = !emailError && !phoneError && allGuestsValid && acceptedTerms;

  const handleContinueToPayment = () => {
    setSubmitted(true);
    if (!isFormValid) return;

    const formattedRooms: HotelBookingRoom[] = roomsGuests.map((room) => ({
      guests: room.map((g) => ({
        type: 'adult',
        givenName: g.givenName.trim().toUpperCase(),
        surname: g.surname.trim().toUpperCase(),
      })),
    }));

    setGuestDetailsDraft({
      holderContact: {
        email: email.trim(),
        phone: {
          countryCode: countryCode.replace(/\D/g, ''),
          number: phoneNumber.replace(/\D/g, ''),
        },
      },
      rooms: formattedRooms,
      acceptedTerms: true,
    });

    Alert.alert(
      'Guest details saved',
      'Ready for Payment screen (S8) and createHotelBooking (S9).',
    );
  };

  const showEmailError = (submitted || touched.email) && Boolean(emailError);
  const showPhoneError = (submitted || touched.phone) && Boolean(phoneError);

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
          accessibilityLabel="Go back"
          onPress={() => router.back()}
          style={styles.backPressable}
        >
          <View style={styles.backRow}>
            <Feather name="arrow-left" size={16} color={colors.forest} />
            <Text style={styles.backLabel}>Back</Text>
          </View>
        </Pressable>

        {/* 3-Step Progress Bar */}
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
            <Text style={styles.stepText}>Pay</Text>
          </View>
        </View>

        {/* Countdown Pill */}
        {quote ? (
          <View style={[styles.timerPill, secondsLeft === 0 && styles.timerPillExpired]}>
            <Feather name="clock" size={13} color={secondsLeft === 0 ? '#FFFFFF' : colors.forest} />
            <Text style={[styles.timerText, secondsLeft === 0 && styles.timerTextExpired]}>
              {secondsLeft === 0
                ? 'Price expired'
                : `Price held for ${formatCountdown(secondsLeft)}`}
            </Text>
          </View>
        ) : null}

        <View style={styles.headerBlock}>
          <Text style={styles.title}>Who&apos;s staying?</Text>
          <Text style={styles.subtitle}>Names must match the guest&apos;s ID.</Text>
        </View>

        {/* Contact Section */}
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

        {/* Rooms & Adults Sections */}
        {roomsGuests.map((room, roomIdx) => (
          <View key={`room-section-${roomIdx}`} style={styles.roomGroup}>
            <Text style={styles.sectionHeading}>
              ROOM {roomIdx + 1} · {room.length} {room.length === 1 ? 'ADULT' : 'ADULTS'}
            </Text>

            <View style={styles.card}>
              {room.map((guest, guestIdx) => {
                const firstKey = `r${roomIdx}_g${guestIdx}_first`;
                const lastKey = `r${roomIdx}_g${guestIdx}_last`;
                const firstError =
                  (submitted || touched[firstKey]) && guest.givenName.trim().length === 0;
                const lastError =
                  (submitted || touched[lastKey]) && guest.surname.trim().length === 0;

                return (
                  <View
                    key={`guest-${roomIdx}-${guestIdx}`}
                    style={[styles.guestBlock, guestIdx > 0 && styles.guestBlockSpaced]}
                  >
                    <Text style={styles.adultTitle}>Adult {guestIdx + 1}</Text>

                    <View style={styles.fieldBlock}>
                      <Text style={styles.fieldLabel}>FIRST NAME</Text>
                      <TextInput
                        value={guest.givenName}
                        onChangeText={(val) =>
                          updateGuestField(roomIdx, guestIdx, 'givenName', val)
                        }
                        onBlur={() => markTouched(firstKey)}
                        placeholder="Enter first name"
                        placeholderTextColor={colors.muted}
                        autoCapitalize="words"
                        style={[styles.input, firstError && styles.inputError]}
                      />
                      {firstError ? (
                        <View style={styles.errorRow}>
                          <Feather name="alert-circle" size={13} color="#B42318" />
                          <Text style={styles.errorText}>First name is required</Text>
                        </View>
                      ) : null}
                    </View>

                    <View style={styles.fieldBlock}>
                      <Text style={styles.fieldLabel}>LAST NAME</Text>
                      <TextInput
                        value={guest.surname}
                        onChangeText={(val) => updateGuestField(roomIdx, guestIdx, 'surname', val)}
                        onBlur={() => markTouched(lastKey)}
                        placeholder="Enter last name"
                        placeholderTextColor={colors.muted}
                        autoCapitalize="words"
                        style={[styles.input, lastError && styles.inputError]}
                      />
                      {lastError ? (
                        <View style={styles.errorRow}>
                          <Feather name="alert-circle" size={13} color="#B42318" />
                          <Text style={styles.errorText}>Last name is required</Text>
                        </View>
                      ) : null}
                    </View>
                  </View>
                );
              })}

              <Text style={styles.adultsOnlyNote}>Adults only for now.</Text>
            </View>
          </View>
        ))}

        {/* Terms Checkbox */}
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

      {/* Sticky Bottom CTA */}
      <View style={[styles.bottomBar, { paddingHorizontal: inset }]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Continue to payment"
          onPress={handleContinueToPayment}
        >
          <View style={[styles.ctaButton, !isFormValid && styles.ctaButtonDisabled]}>
            <Text style={styles.ctaButtonText}>Continue to payment</Text>
          </View>
        </Pressable>
      </View>

      {/* Terms Modal */}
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
              {quote?.cancellationPolicy?.description ||
                'Guest names must match government-issued photo ID at check-in. Cancellation and modification rules apply as shown on the rate summary.'}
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
    fontSize: 13,
    color: colors.forest,
  },
  stepperRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 2,
  },
  stepItem: {
    flex: 1,
    gap: 6,
  },
  stepBar: {
    height: 2,
    borderRadius: 1,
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
    fontFamily: fontFamily.manrope.semibold,
    color: colors.forest,
  },
  timerPill: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#EAE3D5',
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  timerPillExpired: {
    backgroundColor: '#B42318',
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
    marginTop: 2,
  },
  title: {
    fontFamily: fontFamily.cormorant.regular,
    fontSize: 32,
    lineHeight: 36,
    color: colors.forest,
  },
  subtitle: {
    fontFamily: fontFamily.manrope.regular,
    fontSize: 14,
    color: colors.muted,
  },
  sectionHeading: {
    marginTop: 6,
    fontFamily: fontFamily.manrope.semibold,
    fontSize: 11,
    letterSpacing: 0.8,
    color: colors.muted,
  },
  roomGroup: {
    gap: 10,
  },
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    padding: 16,
    gap: 14,
  },
  guestBlock: {
    gap: 12,
  },
  guestBlockSpaced: {
    paddingTop: 14,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
  adultTitle: {
    fontFamily: fontFamily.manrope.semibold,
    fontSize: 14,
    color: colors.forest,
  },
  fieldBlock: {
    gap: 6,
  },
  fieldLabel: {
    fontFamily: fontFamily.manrope.semibold,
    fontSize: 10,
    letterSpacing: 0.8,
    color: colors.muted,
  },
  input: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 10,
    paddingHorizontal: 12,
    minHeight: 46,
    fontFamily: fontFamily.manrope.regular,
    fontSize: 14,
    color: colors.forest,
  },
  inputError: {
    borderColor: '#B42318',
    borderWidth: 1.5,
  },
  phoneRow: {
    flexDirection: 'row',
    gap: 10,
  },
  countryCodeInput: {
    width: 78,
    textAlign: 'center',
  },
  phoneNumberInput: {
    flex: 1,
  },
  errorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  errorText: {
    fontFamily: fontFamily.manrope.medium,
    fontSize: 12,
    color: '#B42318',
  },
  adultsOnlyNote: {
    fontFamily: fontFamily.manrope.regular,
    fontSize: 12,
    color: colors.muted,
    marginTop: 2,
  },
  termsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 6,
  },
  checkbox: {
    width: 20,
    height: 20,
    borderRadius: 5,
    borderWidth: 1.2,
    borderColor: colors.border,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkboxChecked: {
    backgroundColor: colors.forest,
    borderColor: colors.forest,
  },
  termsLabel: {
    flex: 1,
    fontFamily: fontFamily.manrope.regular,
    fontSize: 13,
    color: colors.forest,
  },
  termsLink: {
    fontFamily: fontFamily.manrope.semibold,
    textDecorationLine: 'underline',
  },
  bottomBar: {
    backgroundColor: '#FFFFFF',
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
    paddingVertical: 14,
  },
  ctaButton: {
    backgroundColor: colors.forest,
    borderRadius: 10,
    minHeight: 50,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ctaButtonDisabled: {
    backgroundColor: '#A9B0A6',
  },
  ctaButtonText: {
    fontFamily: fontFamily.manrope.semibold,
    fontSize: 15,
    color: '#FFFFFF',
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
});
