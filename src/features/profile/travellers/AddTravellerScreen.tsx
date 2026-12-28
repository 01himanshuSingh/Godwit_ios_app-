/**
 * Profile → Travellers → Add Traveller.
 *
 * Creates a new CRM-native admins/{adminId}/customers/{customerId}
 * linked to the active clientId. Existing records are never modified.
 */
import Feather from '@expo/vector-icons/Feather';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useCallback, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Keyboard,
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';

import { GodwitAlert as Alert } from '@/ui/feedback/feedbackStore';

import { ProfileSectionShell } from '@/features/profile/components/ProfileSectionShell';
import {
  DEFAULT_TRAVELLER_PHONE_COUNTRY_CODE,
  TRAVELLER_PHONE_COUNTRY_OPTIONS,
} from '@/features/profile/travellers/data/phoneCountryCodes';
import { DateFieldPicker } from '@/features/requests/components/DateFieldPicker';
import { OptionSelectField } from '@/features/requests/components/OptionSelectField';
import { RequestFormField } from '@/features/requests/components/RequestFormField';
import { requestFormLayoutForWidth } from '@/features/requests/shared/requestFormLayout';
import {
  requireText,
  setError,
  type FieldErrors,
} from '@/features/requests/shared/validateRequestForm';
import {
  createClientTravellerId,
  createClientTravellerSafe,
  type CreateClientTravellerInput,
  type CreateClientTravellerResult,
} from '@/lib/firebase/customers';
import {
  getActiveClientProfileSync,
  type ActiveClientProfile,
} from '@/lib/session/activeClientProfile';
import { useActiveClientProfile } from '@/lib/session/useActiveClientProfile';
import { colors } from '@/ui/tokens/colors';
import { fontFamily } from '@/ui/tokens/typography';

const RELATIONSHIP_OPTIONS = [
  'Spouse',
  'Partner',
  'Son',
  'Daughter',
  'Parent',
  'Sibling',
  'Friend',
  'Colleague',
  'Other',
].map((label) => ({ id: label, label }));

function optionalMobile(value: string): string | null {
  const cleaned = value.replace(/\s+/g, '').trim();
  if (!cleaned) return null;
  if (!/^\d{6,15}$/.test(cleaned)) return 'Enter a valid mobile number (digits only).';
  return null;
}

function requireCountryCode(value: string): string | null {
  const code = value.trim();
  if (!code) return 'Country code is required.';
  if (!/^\+\d{1,4}$/.test(code)) return 'Enter a valid country code.';
  return null;
}

function optionalEmail(value: string): string | null {
  const email = value.trim();
  if (!email) return null;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return 'Enter a valid email address.';
  return null;
}

function optionalDob(value: Date | null): string | null {
  if (!value) return null;
  if (!Number.isFinite(value.getTime())) return 'Enter a valid date of birth.';
  if (value.getTime() > Date.now()) return 'Date of birth can’t be in the future.';
  return null;
}

function isSameAccount(adminId: string, clientId: string): boolean {
  const active = getActiveClientProfileSync();
  return Boolean(
    active && active.adminId.trim() === adminId && active.clientId.trim() === clientId,
  );
}

export function AddTravellerScreen() {
  const { profile, isHydrating } = useActiveClientProfile();
  const adminId = profile?.adminId?.trim() ?? '';
  const clientId = profile?.clientId?.trim() ?? '';

  // A different active account must never inherit another account's form.
  return (
    <AddTravellerForm key={`${adminId}:${clientId}`} profile={profile} isHydrating={isHydrating} />
  );
}

function AddTravellerForm({
  profile,
  isHydrating,
}: {
  profile: ActiveClientProfile | null;
  isHydrating: boolean;
}) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { width } = useWindowDimensions();
  const layout = useMemo(() => requestFormLayoutForWidth(width), [width]);
  const adminId = profile?.adminId?.trim() ?? '';
  const clientId = profile?.clientId?.trim() ?? '';
  const clientName = profile?.name?.trim() ?? '';
  const hasScope = Boolean(adminId && clientId);

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [mobile, setMobile] = useState('');
  const [mobileCountryCode, setMobileCountryCode] = useState(DEFAULT_TRAVELLER_PHONE_COUNTRY_CODE);
  const [dob, setDob] = useState<Date | null>(null);
  const [relationship, setRelationship] = useState('');
  const [nationality, setNationality] = useState('');
  const [altMobile, setAltMobile] = useState('');
  const [address, setAddress] = useState('');
  const [showMore, setShowMore] = useState(false);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [saveError, setSaveError] = useState<CreateClientTravellerResult | null>(null);
  const [saved, setSaved] = useState(false);

  const submissionLock = useRef(false);
  const requestId = useRef<string | null>(null);

  const clearError = useCallback((key: string) => {
    setErrors((prev) => {
      if (!prev[key]) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
    setSaveError((prev) => (prev?.errorKind === 'already_saved' ? prev : null));
  }, []);

  const goToList = useCallback(() => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/profile/travellers');
    }
  }, [router]);

  const openTraveller = useCallback(
    (customerId: string) => {
      if (!isSameAccount(adminId, clientId)) return;
      router.replace(`/profile/travellers/${encodeURIComponent(customerId)}`);
    },
    [adminId, clientId, router],
  );

  const refreshTravellers = useCallback(async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['profile', 'travellers', adminId, clientId] }),
      queryClient.invalidateQueries({ queryKey: ['requests', 'travellers', adminId, clientId] }),
      queryClient.invalidateQueries({
        queryKey: ['hotel-booking', 'linked-travellers', adminId, clientId],
      }),
    ]);
  }, [adminId, clientId, queryClient]);

  const { mutate, isPending: saving } = useMutation({
    mutationFn: async (input: CreateClientTravellerInput) =>
      createClientTravellerSafe(adminId, clientId, input),
    onSuccess: async (result) => {
      if (!result.ok || !result.customerId) {
        submissionLock.current = false;
        setSaveError(result);
        if (result.errorKind === 'already_saved') {
          submissionLock.current = true;
          setSaved(true);
          void refreshTravellers();
        }
        if (result.errorKind === 'duplicate_mobile') {
          setErrors((prev) => ({
            ...prev,
            mobile: result.errorMessage || 'A traveller with this mobile number already exists.',
          }));
        }
        return;
      }

      const customerId = result.customerId;
      setSaved(true);
      setSaveError(null);
      // Don't let a slow list refresh delay confirmation of a successful save.
      void refreshTravellers();
      if (!isSameAccount(adminId, clientId)) return;

      Alert.alert(
        'Traveller Added',
        `${name.trim()} is now linked to your account.`,
        [
          {
            text: 'View Traveller',
            onPress: () => openTraveller(customerId),
          },
          {
            text: 'Done',
            style: 'cancel',
            onPress: goToList,
          },
        ],
        { cancelable: false },
      );
    },
    onError: () => {
      submissionLock.current = false;
      setSaveError({
        ok: false,
        customerId: null,
        errorMessage:
          'Couldn’t add traveller. Your entered details are still here. Please try again.',
      });
    },
  });

  const locked = saving || saved;

  const onSave = useCallback(() => {
    if (submissionLock.current) return;
    Keyboard.dismiss();

    if (!hasScope) {
      Alert.alert('Account details are missing', 'Please sign in again.');
      return;
    }
    if (!isSameAccount(adminId, clientId)) {
      Alert.alert('Account changed', 'Please reopen Add Traveller for your active account.');
      return;
    }

    const nextErrors: FieldErrors = {};
    const cleanedAlt = altMobile.replace(/\s+/g, '');
    setError(nextErrors, 'name', requireText(name, 'Full name'));
    setError(nextErrors, 'email', optionalEmail(email));
    setError(
      nextErrors,
      'mobileCountryCode',
      mobile.trim() ? requireCountryCode(mobileCountryCode) : null,
    );
    setError(nextErrors, 'mobile', optionalMobile(mobile));
    setError(nextErrors, 'dob', optionalDob(dob));
    setError(
      nextErrors,
      'altMobile',
      cleanedAlt && !/^\+?\d{6,15}$/.test(cleanedAlt)
        ? 'Enter a valid alternate mobile number.'
        : null,
    );
    setError(
      nextErrors,
      'address',
      address.trim().length > 120 ? 'Address must be 120 characters or fewer.' : null,
    );

    setErrors(nextErrors);
    setSaveError(null);
    if (Object.keys(nextErrors).length > 0) {
      if (nextErrors.altMobile || nextErrors.address) setShowMore(true);
      return;
    }

    submissionLock.current = true;
    try {
      if (!requestId.current) {
        requestId.current = createClientTravellerId(adminId);
      }
      mutate({
        name,
        email,
        mobile,
        mobileCountryCode,
        dob,
        relationship,
        nationality,
        altMobile,
        address,
        customerId: requestId.current,
      });
    } catch {
      submissionLock.current = false;
      setSaveError({
        ok: false,
        customerId: null,
        errorMessage: 'Couldn’t add traveller. Please try again.',
      });
    }
  }, [
    address,
    adminId,
    altMobile,
    clientId,
    dob,
    email,
    hasScope,
    mobile,
    mobileCountryCode,
    mutate,
    name,
    nationality,
    relationship,
  ]);

  const handleBack = () => {
    if (saving) return;
    const dirty = Boolean(
      name.trim() ||
      email.trim() ||
      mobile.trim() ||
      dob ||
      relationship ||
      nationality.trim() ||
      altMobile.trim() ||
      address.trim(),
    );
    if (!dirty || saved) {
      goToList();
      return;
    }
    Alert.alert('Discard Traveller?', 'The details you entered haven’t been saved.', [
      { text: 'Keep Editing', style: 'cancel' },
      { text: 'Discard', style: 'destructive', onPress: goToList },
    ]);
  };

  return (
    <ProfileSectionShell
      title="Add Traveller"
      subtitle="Add a family member or companion to your account."
      backLabel="Travellers"
      onBack={handleBack}
      layoutPreset="requestForm"
      keyboardShouldPersistTaps="handled"
      automaticallyAdjustKeyboardInsets
    >
      {!isHydrating && !hasScope ? (
        <View style={styles.notice}>
          <Text style={styles.noticeText}>Account details are missing. Please sign in again.</Text>
        </View>
      ) : null}

      <View style={[styles.form, { gap: layout.sectionGap }]}>
        {hasScope ? (
          <View style={styles.linkedCard}>
            <View style={styles.linkedIcon}>
              <Feather name="user-check" size={18} color={colors.sand} />
            </View>
            <View style={styles.linkedCopy}>
              <Text style={styles.linkedEyebrow}>LINKED TO YOUR ACCOUNT</Text>
              <Text style={styles.linkedName}>{clientName || 'Your Godwit Account'}</Text>
              <Text style={styles.linkedDescription}>
                This traveller will be saved to your profile and shared with your Godwit team.
              </Text>
            </View>
          </View>
        ) : null}

        <View
          pointerEvents={locked ? 'none' : 'auto'}
          accessibilityElementsHidden={false}
          style={[
            styles.card,
            {
              paddingHorizontal: layout.cardPadH,
              paddingVertical: layout.cardPadV,
              borderRadius: layout.cardRadius,
              gap: layout.cardGap,
            },
          ]}
        >
          <Text style={styles.sectionTitle} accessibilityRole="header">
            Personal Details
          </Text>

          <RequestFormField
            label="Full name"
            value={name}
            onChangeText={(text) => {
              setName(text);
              clearError('name');
            }}
            placeholder="As on passport"
            autoCapitalize="words"
            autoCorrect={false}
            editable={!locked}
            error={errors.name ?? null}
          />

          <DateFieldPicker
            label="Date of birth"
            value={dob}
            onChange={(next) => {
              setDob(next);
              clearError('dob');
            }}
            placeholder="Optional — choose day, month and year"
            variant="dayMonthYear"
            maximumDate={new Date()}
            error={errors.dob ?? null}
          />

          <OptionSelectField
            label="Relationship"
            options={RELATIONSHIP_OPTIONS}
            value={relationship}
            onChange={(next) => {
              setRelationship(next);
              clearError('relationship');
            }}
            placeholder="Select relationship"
            optional
            emitId
          />
        </View>

        <View
          pointerEvents={locked ? 'none' : 'auto'}
          style={[
            styles.card,
            {
              paddingHorizontal: layout.cardPadH,
              paddingVertical: layout.cardPadV,
              borderRadius: layout.cardRadius,
              gap: layout.cardGap,
            },
          ]}
        >
          <Text style={styles.sectionTitle} accessibilityRole="header">
            Contact Details
          </Text>

          <OptionSelectField
            label="Country code"
            options={TRAVELLER_PHONE_COUNTRY_OPTIONS}
            value={mobileCountryCode}
            onChange={(next) => {
              setMobileCountryCode(next);
              clearError('mobileCountryCode');
            }}
            placeholder="Select country code"
            emitId
            error={errors.mobileCountryCode ?? null}
          />

          <RequestFormField
            label="Mobile (optional)"
            value={mobile}
            onChangeText={(text) => {
              setMobile(text.replace(/[^\d\s]/g, ''));
              clearError('mobile');
            }}
            placeholder="National number"
            autoCapitalize="none"
            keyboardType="phone-pad"
            autoCorrect={false}
            editable={!locked}
            helperText="Leave blank for a child or a traveller without their own mobile number."
            error={errors.mobile ?? null}
          />

          <RequestFormField
            label="Email (optional)"
            value={email}
            onChangeText={(text) => {
              setEmail(text);
              clearError('email');
            }}
            placeholder="name@example.com"
            autoCapitalize="none"
            keyboardType="email-address"
            autoCorrect={false}
            editable={!locked}
            error={errors.email ?? null}
          />
        </View>

        <View
          pointerEvents={locked ? 'none' : 'auto'}
          style={[
            styles.card,
            {
              paddingHorizontal: layout.cardPadH,
              paddingVertical: layout.cardPadV,
              borderRadius: layout.cardRadius,
            },
          ]}
        >
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ expanded: showMore, disabled: locked }}
            disabled={locked}
            onPress={() => setShowMore((prev) => !prev)}
            style={styles.moreToggle}
          >
            <View style={styles.moreCopy}>
              <Text style={styles.sectionTitle}>Additional Details</Text>
              <Text style={styles.moreHint}>
                Optional nationality, alternate mobile and address
              </Text>
            </View>
            <Feather
              name={showMore ? 'chevron-up' : 'chevron-down'}
              size={18}
              color={colors.forest}
            />
          </Pressable>

          {showMore ? (
            <View style={{ gap: layout.cardGap, marginTop: layout.cardGap }}>
              <RequestFormField
                label="Nationality"
                value={nationality}
                onChangeText={(text) => {
                  setNationality(text);
                  clearError('nationality');
                }}
                placeholder="As on passport"
                autoCapitalize="words"
                editable={!locked}
                maxLength={60}
              />
              <RequestFormField
                label="Alternate mobile"
                value={altMobile}
                onChangeText={(text) => {
                  setAltMobile(text.replace(/[^\d\s+]/g, ''));
                  clearError('altMobile');
                }}
                placeholder="Include country code if needed"
                keyboardType="phone-pad"
                autoCorrect={false}
                editable={!locked}
                maxLength={24}
                error={errors.altMobile ?? null}
              />
              <RequestFormField
                label="Address"
                value={address}
                onChangeText={(text) => {
                  setAddress(text);
                  clearError('address');
                }}
                placeholder="Full address"
                autoCapitalize="words"
                multiline
                minHeight={88}
                editable={!locked}
                maxLength={120}
                error={errors.address ?? null}
              />
            </View>
          ) : null}
        </View>

        {saveError ? (
          <View style={styles.errorCard} accessibilityRole="alert" accessibilityLiveRegion="polite">
            <Text style={styles.errorText}>
              {saveError.errorMessage || 'Couldn’t add traveller. Please try again.'}
            </Text>
            {saveError.existingCustomerId ? (
              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  if (saveError.existingCustomerId) openTraveller(saveError.existingCustomerId);
                }}
                style={styles.errorAction}
              >
                <Text style={styles.errorActionText}>View Existing Traveller</Text>
              </Pressable>
            ) : null}
          </View>
        ) : null}

        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Save traveller"
          accessibilityState={{ disabled: locked || !hasScope, busy: saving }}
          disabled={locked || !hasScope}
          onPress={onSave}
          style={styles.savePressable}
        >
          <View style={[styles.saveButton, (locked || !hasScope) && styles.saveDisabled]}>
            {saving ? (
              <ActivityIndicator color={colors.sand} />
            ) : (
              <Text style={styles.saveLabel}>{saved ? 'Traveller Saved' : 'Save Traveller'}</Text>
            )}
          </View>
        </Pressable>

        <Text style={styles.footerNote}>
          After saving, you can add this traveller’s passport, visa and travel preferences.
        </Text>
      </View>
    </ProfileSectionShell>
  );
}

const styles = StyleSheet.create({
  form: {
    width: '100%',
  },
  notice: {
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    backgroundColor: colors.card,
    paddingHorizontal: 16,
    paddingVertical: 14,
    marginBottom: 8,
  },
  noticeText: {
    fontFamily: fontFamily.manrope.regular,
    fontSize: 13,
    lineHeight: 18,
    color: colors.muted,
  },
  linkedCard: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
    borderRadius: 16,
    backgroundColor: colors.forest,
    padding: 16,
  },
  linkedIcon: {
    width: 38,
    height: 38,
    borderRadius: 19,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.sand,
    alignItems: 'center',
    justifyContent: 'center',
  },
  linkedCopy: {
    flex: 1,
    gap: 3,
  },
  linkedEyebrow: {
    fontFamily: fontFamily.manrope.medium,
    fontSize: 10,
    lineHeight: 14,
    letterSpacing: 0.8,
    color: colors.sand,
  },
  linkedName: {
    fontFamily: fontFamily.cormorant.medium,
    fontSize: 22,
    lineHeight: 27,
    color: colors.primaryForeground,
  },
  linkedDescription: {
    fontFamily: fontFamily.manrope.regular,
    fontSize: 12,
    lineHeight: 18,
    color: colors.sand,
  },
  card: {
    width: '100%',
    backgroundColor: colors.card,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  sectionTitle: {
    fontFamily: fontFamily.cormorant.medium,
    fontSize: 23,
    lineHeight: 28,
    color: colors.forest,
  },
  moreToggle: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  moreCopy: {
    flex: 1,
    gap: 2,
  },
  moreHint: {
    fontFamily: fontFamily.manrope.regular,
    fontSize: 12,
    lineHeight: 17,
    color: colors.muted,
  },
  errorCard: {
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#DDD0BA',
    backgroundColor: '#F7F1E8',
    padding: 14,
    gap: 8,
  },
  errorText: {
    fontFamily: fontFamily.manrope.regular,
    fontSize: 13,
    lineHeight: 19,
    color: '#8F4A3C',
  },
  errorAction: {
    alignSelf: 'flex-start',
    minHeight: 36,
    justifyContent: 'center',
  },
  errorActionText: {
    fontFamily: fontFamily.manrope.medium,
    fontSize: 13,
    lineHeight: 18,
    color: colors.forest,
    textDecorationLine: 'underline',
  },
  savePressable: {
    width: '100%',
    marginTop: 4,
  },
  saveButton: {
    minHeight: 52,
    borderRadius: 999,
    backgroundColor: colors.forest,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 20,
    paddingVertical: 14,
  },
  saveDisabled: {
    opacity: 0.55,
  },
  saveLabel: {
    fontFamily: fontFamily.manrope.medium,
    fontSize: 16,
    lineHeight: 22,
    color: colors.sand,
  },
  footerNote: {
    fontFamily: fontFamily.manrope.regular,
    fontSize: 12,
    lineHeight: 18,
    color: colors.muted,
    textAlign: 'center',
    paddingHorizontal: 12,
  },
});
