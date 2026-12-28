/**
 * Profile → Travellers list.
 *
 * States:
 *   boot      → ScreenBootLoader (Godwit bird)
 *   exception → TravellersExceptionCard
 *   empty     → TravellersEmptyCard
 *   data      → TravellerListCard
 *
 * Never invents travellers; never surfaces adminId / clientId / raw DB errors.
 */
import Feather from '@expo/vector-icons/Feather';
import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useMemo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { ProfileSectionShell } from '@/features/profile/components/ProfileSectionShell';
import { TravellerListCard } from '@/features/profile/travellers/components/TravellerListCard';
import { TravellersEmptyCard } from '@/features/profile/travellers/components/TravellersEmptyCard';
import { TravellersExceptionCard } from '@/features/profile/travellers/components/TravellersExceptionCard';
import type { ClientTraveller } from '@/lib/firebase/customers';
import {
  classifyTravellersLoadError,
  getTravellersForClientSafe,
  mapTravellersLoadErrorToMessage,
} from '@/lib/firebase/customers';
import { useActiveClientProfile } from '@/lib/session/useActiveClientProfile';
import { isScreenBooting, ScreenBootLoader } from '@/ui/loading';
import { colors } from '@/ui/tokens/colors';
import { fontFamily } from '@/ui/tokens/typography';

export function TravellersScreen() {
  const router = useRouter();
  const { profile, isHydrating } = useActiveClientProfile();
  const adminId = profile?.adminId?.trim() ?? '';
  const clientId = profile?.clientId?.trim() ?? '';
  const hasScope = Boolean(adminId && clientId);

  const openTraveller = (traveller: ClientTraveller) => {
    const id = traveller.customerId?.trim();
    if (!id) return;
    router.push(`/profile/travellers/${encodeURIComponent(id)}`);
  };

  const openAddTraveller = () => {
    router.push('/profile/travellers/add');
  };

  const { data, isPending, isError, error, refetch, isFetching } = useQuery({
    queryKey: ['profile', 'travellers', adminId, clientId],
    queryFn: () => getTravellersForClientSafe(adminId, clientId),
    enabled: !isHydrating && hasScope,
    retry: 2,
  });

  const travellers = data?.travellers ?? [];

  const exception = useMemo(() => {
    if (isHydrating) return null;
    if (!hasScope) {
      return {
        kind: classifyTravellersLoadError(new Error('Missing adminId or clientId')),
        message: mapTravellersLoadErrorToMessage(new Error('Missing adminId or clientId')),
        canRetry: false,
      };
    }

    const raw = data?.errorMessage != null ? new Error(data.errorMessage) : isError ? error : null;

    if (!raw) return null;

    const kind = classifyTravellersLoadError(raw);
    return {
      kind,
      message: mapTravellersLoadErrorToMessage(raw),
      canRetry: kind !== 'missing_scope' && kind !== 'auth',
    };
  }, [isHydrating, hasScope, data, isError, error]);

  const loading = isScreenBooting({
    isHydrating,
    enabled: hasScope,
    isPending,
    hasContent: travellers.length > 0,
    hasTerminalError: Boolean(exception),
  });

  if (loading) {
    return <ScreenBootLoader accessibilityLabel="Loading travellers" />;
  }

  const showEmpty = !exception && travellers.length === 0;
  const showList = !exception && travellers.length > 0;
  const canAdd = hasScope && !exception;

  return (
    <ProfileSectionShell
      title="Travellers"
      subtitle="Details, travel documents, loyalty and preferences."
      backLabel="Profile"
      layoutPreset="travellers"
      titleTrailing={
        canAdd ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Add traveller"
            hitSlop={8}
            onPress={openAddTraveller}
          >
            <View style={styles.addPill}>
              <Feather name="plus" size={14} color={colors.forest} />
              <Text style={styles.addLabel}>Add</Text>
            </View>
          </Pressable>
        ) : null
      }
    >
      {exception ? (
        <TravellersExceptionCard
          kind={exception.kind}
          message={exception.message}
          isRetrying={isFetching}
          onRetry={exception.canRetry ? () => void refetch() : undefined}
        />
      ) : null}

      {showEmpty ? <TravellersEmptyCard onAddTraveller={openAddTraveller} /> : null}

      {showList ? (
        <>
          <TravellerListCard travellers={travellers} onPressTraveller={openTraveller} />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Add a new traveller"
            onPress={openAddTraveller}
            style={styles.addCardPressable}
          >
            <View style={styles.addCard}>
              <View style={styles.addCardIcon}>
                <Feather name="user-plus" size={18} color={colors.forest} />
              </View>
              <View style={styles.addCardCopy}>
                <Text style={styles.addCardTitle}>Add New Traveller</Text>
                <Text style={styles.addCardDescription}>
                  Save a family member or companion to your account.
                </Text>
              </View>
              <Feather name="chevron-right" size={16} color={colors.muted} />
            </View>
          </Pressable>
        </>
      ) : null}
    </ProfileSectionShell>
  );
}

const styles = StyleSheet.create({
  addPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.forest,
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  addLabel: {
    fontFamily: fontFamily.manrope.medium,
    fontSize: 12,
    lineHeight: 16,
    color: colors.forest,
  },
  addCardPressable: {
    width: '100%',
    marginTop: 4,
  },
  addCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 16,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.card,
  },
  addCardIcon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: colors.sand,
    alignItems: 'center',
    justifyContent: 'center',
  },
  addCardCopy: {
    flex: 1,
    gap: 2,
  },
  addCardTitle: {
    fontFamily: fontFamily.cormorant.medium,
    fontSize: 21,
    lineHeight: 25,
    color: colors.forest,
  },
  addCardDescription: {
    fontFamily: fontFamily.manrope.regular,
    fontSize: 12,
    lineHeight: 17,
    color: colors.muted,
  },
});
