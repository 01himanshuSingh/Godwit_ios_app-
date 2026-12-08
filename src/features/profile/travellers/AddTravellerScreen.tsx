/**
 * Profile → Travellers → Add Traveller.
 *
 * Writes CRM-native admins/{adminId}/customers/{customerId}
 * linked to the logged-in clientId. Only additive audit field: createdVia.
 */
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';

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
  firstFieldError,
  requireText,
  setError,
  type FieldErrors,
} from '@/features/requests/shared/validateRequestForm';
import { createClientTravellerSafe } from '@/lib/firebase/customers';
import { useActiveClientProfile } from '@/lib/session/useActiveClientProfile';
import { colors } from '@/ui/tokens/colors';
import { fontFamily } from '@/ui/tokens/typography';

function requireMobileDigits(value: string): string | null {
  const cleaned = value.replace(/\s+/g, '').trim();
  if (!cleaned) return 'Mobile number is required.';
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
  if (value.getTime() > Date.now()) return 'Date of birth can’t be in the future.';
  return null;
}

export function AddTravellerScreen() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { width } = useWindowDimensions();
  const layout = useMemo(() => requestFormLayoutForWidth(width), [width]);
  const { profile, isHydrating } = useActiveClientProfile();
  const adminId = profile?.adminId?.trim() ?? '';
  const clientId = profile?.clientId?.trim() ?? '';
  const hasScope = Boolean(adminId && clientId);

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [mobile, setMobile] = useState('');
  const [mobileCountryCode, setMobileCountryCode] = useState(DEFAULT_TRAVELLER_PHONE_COUNTRY_CODE);
  const [dob, setDob] = useState<Date | null>(null);
  const [errors, setErrors] = useState<FieldErrors>({});

  const clearError = useCallback((key: string) => {
    setErrors((prev) => {
      if (!prev[key]) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
  }, []);

  const { mutate, isPending: saving } = useMutation({
    mutationFn: async () => {
      const result = await createClientTravellerSafe(adminId, clientId, {
        name,
        email,
        mobile,
        mobileCountryCode,
        dob,
      });
      if (!result.ok || !result.customerId) {
        throw new Error(result.errorMessage || 'Couldn’t add traveller. Please try again.');
      }
      return result.customerId;
    },
    onSuccess: async (customerId) => {
      await queryClient.invalidateQueries({
        queryKey: ['profile', 'travellers', adminId, clientId],
      });
      Alert.alert('Traveller added', 'They’ll appear in your travellers list.', [
        {
          text: 'View',
          onPress: () => {
            router.replace(`/profile/travellers/${encodeURIComponent(customerId)}`);
          },
        },
        {
          text: 'Done',
          style: 'cancel',
          onPress: () => router.back(),
        },
      ]);
    },
    onError: (error) => {
      Alert.alert(
        'Couldn’t add traveller',
        error instanceof Error ? error.message : 'Please try again.',
      );
    },
  });

  const onSave = useCallback(() => {
    if (!hasScope) {
      Alert.alert('Account details are missing', 'Please sign in again.');
      return;
    }

    const nextErrors: FieldErrors = {};
    setError(nextErrors, 'name', requireText(name, 'Full name'));
    setError(nextErrors, 'email', optionalEmail(email));
    setError(nextErrors, 'mobileCountryCode', requireCountryCode(mobileCountryCode));
    setError(nextErrors, 'mobile', requireMobileDigits(mobile));
    setError(nextErrors, 'dob', optionalDob(dob));

    setErrors(nextErrors);
    const first = firstFieldError(nextErrors);
    if (first) {
      Alert.alert('Missing details', first);
      return;
    }

    mutate();
  }, [dob, email, hasScope, mobile, mobileCountryCode, mutate, name]);

  return (
    <ProfileSectionShell
      title="Add traveller"
      subtitle="Add a family member or companion to this account."
      backLabel="Travellers"
      layoutPreset="requestForm"
      keyboardShouldPersistTaps="handled"
    >
      {!isHydrating && !hasScope ? (
        <View style={styles.notice}>
          <Text style={styles.noticeText}>Account details are missing. Please sign in again.</Text>
        </View>
      ) : null}

      <View style={[styles.form, { gap: layout.sectionGap }]}>
        <RequestFormField
          label="Full name"
          value={name}
          onChangeText={(text) => {
            setName(text);
            clearError('name');
          }}
          placeholder="As on passport"
          autoCapitalize="words"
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

        <RequestFormField
          label="Email"
          value={email}
          onChangeText={(text) => {
            setEmail(text);
            clearError('email');
          }}
          placeholder="Optional"
          autoCapitalize="none"
          keyboardType="email-address"
          autoCorrect={false}
          error={errors.email ?? null}
        />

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
          label="Mobile"
          value={mobile}
          onChangeText={(text) => {
            setMobile(text.replace(/[^\d\s]/g, ''));
            clearError('mobile');
          }}
          placeholder="National number"
          autoCapitalize="none"
          keyboardType="phone-pad"
          autoCorrect={false}
          error={errors.mobile ?? null}
        />

        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Save traveller"
          accessibilityState={{ disabled: saving || !hasScope, busy: saving }}
          disabled={saving || !hasScope}
          onPress={onSave}
          style={styles.savePressable}
        >
          <View style={[styles.saveButton, (saving || !hasScope) && styles.saveDisabled]}>
            {saving ? (
              <ActivityIndicator color={colors.sand} />
            ) : (
              <Text style={styles.saveLabel}>Save traveller</Text>
            )}
          </View>
        </Pressable>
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
  savePressable: {
    width: '100%',
    marginTop: 8,
  },
  saveButton: {
    width: '100%',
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
});
