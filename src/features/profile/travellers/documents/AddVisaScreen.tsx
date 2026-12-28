/**
 * Traveller Detail → Documents → Add Visa.
 * Fields match CRM: country · file · issue date · expiry date.
 * Submit → TravellerDocsApi.addVisa → callable addTravellerVisa.
 */
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';

import { GodwitAlert as Alert } from '@/ui/feedback/feedbackStore';

import { ProfileSectionShell } from '@/features/profile/components/ProfileSectionShell';
import { promptPickTravellerDocFile } from '@/features/profile/travellers/documents/pickTravellerDocFile';
import { DateFieldPicker } from '@/features/requests/components/DateFieldPicker';
import { RequestFormField } from '@/features/requests/components/RequestFormField';
import { requestFormLayoutForWidth } from '@/features/requests/shared/requestFormLayout';
import {
  firstFieldError,
  requireDate,
  requireText,
  setError,
  type FieldErrors,
} from '@/features/requests/shared/validateRequestForm';
import { TravellerDocsApi, type TravellerDocFile } from '@/lib/firebase/travellerDocs';
import { useActiveClientProfile } from '@/lib/session/useActiveClientProfile';
import { colors } from '@/ui/tokens/colors';
import { fontFamily } from '@/ui/tokens/typography';

function firstParam(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return value[0] ?? '';
  return value ?? '';
}

export function AddVisaScreen() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const params = useLocalSearchParams<{ customerId: string }>();
  const customerId = firstParam(params.customerId).trim();
  const { profile } = useActiveClientProfile();
  const adminId = profile?.adminId?.trim() ?? '';
  const { width } = useWindowDimensions();
  const layout = useMemo(() => requestFormLayoutForWidth(width), [width]);

  const [country, setCountry] = useState('');
  const [file, setFile] = useState<TravellerDocFile | null>(null);
  const [issueDate, setIssueDate] = useState<Date | null>(null);
  const [expiryEnd, setExpiryEnd] = useState<Date | null>(null);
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
      if (!file || !issueDate || !expiryEnd) {
        throw new Error('Please complete all fields.');
      }
      const clientRequestId = await TravellerDocsApi.createRequestId();
      const result = await TravellerDocsApi.addVisa({
        customerId,
        country,
        issueDate,
        expiryEnd,
        file,
        clientRequestId,
      });
      if (!result.ok) {
        throw new Error(result.errorMessage || 'Couldn’t save visa.');
      }
      return result;
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({
        queryKey: ['profile', 'traveller', 'travel-docs', adminId, customerId],
      });
      Alert.alert('Visa saved', 'It will appear in Documents and in Godwit CRM.', [
        { text: 'Done', onPress: () => router.back() },
      ]);
    },
    onError: (error) => {
      Alert.alert(
        'Couldn’t save visa',
        error instanceof Error ? error.message : 'Please try again.',
      );
    },
  });

  const onSave = useCallback(() => {
    if (!customerId) {
      Alert.alert('Traveller missing', 'Go back and open the traveller again.');
      return;
    }
    const next: FieldErrors = {};
    setError(next, 'country', requireText(country, 'Visa country'));
    if (!file) setError(next, 'file', 'Visa document is required.');
    setError(next, 'issueDate', requireDate(issueDate, 'Issue date'));
    setError(next, 'expiryEnd', requireDate(expiryEnd, 'Expiry date'));
    if (
      issueDate &&
      expiryEnd &&
      !next.issueDate &&
      !next.expiryEnd &&
      expiryEnd.getTime() < issueDate.getTime()
    ) {
      setError(next, 'expiryEnd', 'Expiry date must be on or after the issue date.');
    }
    setErrors(next);
    const first = firstFieldError(next);
    if (first) {
      Alert.alert('Missing details', first);
      return;
    }
    mutate();
  }, [country, customerId, expiryEnd, file, issueDate, mutate]);

  return (
    <ProfileSectionShell
      title="Add Visa"
      subtitle="Country, file and dates — same as Godwit CRM."
      backLabel="Documents"
      layoutPreset="requestForm"
      keyboardShouldPersistTaps="handled"
    >
      <View style={[styles.form, { gap: layout.sectionGap }]}>
        <RequestFormField
          label="Visa country"
          value={country}
          onChangeText={(text) => {
            setCountry(text);
            clearError('country');
          }}
          placeholder="e.g. Schengen, USA"
          autoCapitalize="words"
          error={errors.country ?? null}
        />

        <View style={styles.field}>
          <Text style={styles.label}>Visa document</Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Choose visa document"
            onPress={() =>
              promptPickTravellerDocFile((picked) => {
                setFile(picked);
                clearError('file');
              })
            }
            style={[styles.fileButton, errors.file ? styles.inputError : null]}
          >
            <Text style={file ? styles.fileName : styles.placeholder} numberOfLines={2}>
              {file ? file.name : 'Camera, gallery or PDF'}
            </Text>
          </Pressable>
          {errors.file ? <Text style={styles.error}>{errors.file}</Text> : null}
        </View>

        <DateFieldPicker
          label="Issue date"
          value={issueDate}
          onChange={(next) => {
            setIssueDate(next);
            clearError('issueDate');
          }}
          placeholder="Select issue date"
          variant="dayMonthYear"
          maximumDate={new Date()}
          error={errors.issueDate ?? null}
        />

        <DateFieldPicker
          label="Expiry date"
          value={expiryEnd}
          onChange={(next) => {
            setExpiryEnd(next);
            clearError('expiryEnd');
          }}
          placeholder="Select expiry date"
          variant="dayMonthYear"
          error={errors.expiryEnd ?? null}
        />

        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Save visa"
          accessibilityState={{ disabled: saving, busy: saving }}
          disabled={saving}
          onPress={onSave}
          style={styles.savePressable}
        >
          <View style={[styles.saveButton, saving && styles.saveDisabled]}>
            {saving ? (
              <ActivityIndicator color={colors.sand} />
            ) : (
              <Text style={styles.saveLabel}>Save Visa</Text>
            )}
          </View>
        </Pressable>
      </View>
    </ProfileSectionShell>
  );
}

const styles = StyleSheet.create({
  form: { width: '100%' },
  field: { width: '100%', gap: 6 },
  label: {
    fontFamily: fontFamily.manrope.medium,
    fontSize: 11,
    letterSpacing: 1.1,
    textTransform: 'uppercase',
    color: colors.fieldLabel,
  },
  fileButton: {
    minHeight: 44,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: '#FFFFFF',
    justifyContent: 'center',
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  inputError: { borderColor: '#B42318' },
  fileName: {
    fontFamily: fontFamily.manrope.regular,
    fontSize: 15,
    lineHeight: 20,
    color: colors.forest,
  },
  placeholder: {
    fontFamily: fontFamily.manrope.regular,
    fontSize: 15,
    lineHeight: 20,
    color: '#B5B1A8',
  },
  error: {
    fontFamily: fontFamily.manrope.regular,
    fontSize: 12,
    lineHeight: 16,
    color: '#8F4A3C',
  },
  savePressable: { width: '100%', marginTop: 8 },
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
  saveDisabled: { opacity: 0.55 },
  saveLabel: {
    fontFamily: fontFamily.manrope.medium,
    fontSize: 16,
    lineHeight: 22,
    color: colors.sand,
  },
});
