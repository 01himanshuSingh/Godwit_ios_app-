import Feather from '@expo/vector-icons/Feather';
import { useQuery } from '@tanstack/react-query';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { saleChatContext } from '@/features/messages/data/saleChatContext';
import { SheetModal } from '@/features/requests/wizard/sheets/SheetModal';
import { formatTripDateHeader, serviceTypeListLabel } from '@/features/trips/utils/upcomingTripsUi';
import type { ChatLinkedContext } from '@/lib/firebase/chat/chatTypes';
import {
  getClientUpcomingSales,
  type ClientSaleTrip,
} from '@/lib/firebase/sales/getClientUpcomingSales';
import {
  classifyTripsLoadError,
  mapTripsLoadErrorToMessage,
} from '@/lib/firebase/sales/mapTripsLoadError';
import { GodwitExceptionCard } from '@/ui/feedback/GodwitExceptionCard';
import { colors } from '@/ui/tokens/colors';
import { fontFamily } from '@/ui/tokens/typography';

type SaleTripPickerSheetProps = {
  visible: boolean;
  adminId: string;
  clientId: string;
  offline: boolean;
  onClose: () => void;
  onSelect: (context: ChatLinkedContext) => void;
};

function tripMeta(trip: ClientSaleTrip): string {
  const date = trip.travelDateKey ? formatTripDateHeader(trip.travelDateKey) : '';
  const city = trip.destinationCity?.trim() || '';
  return [date, city].filter(Boolean).join(' · ');
}

export function SaleTripPickerSheet({
  visible,
  adminId,
  clientId,
  offline,
  onClose,
  onSelect,
}: SaleTripPickerSheetProps) {
  const canFetch = Boolean(adminId.trim() && clientId.trim());
  const query = useQuery({
    queryKey: ['chat', 'sale-picker', adminId, clientId],
    enabled: visible && canFetch && !offline,
    queryFn: () => getClientUpcomingSales(adminId, clientId),
  });

  const trips = query.data ?? [];
  const loadError = query.error;
  const offlineState =
    offline || (query.isError && classifyTripsLoadError(loadError) === 'offline');

  let body = null;
  if (!canFetch) {
    body = (
      <GodwitExceptionCard
        compact
        title="Account Needed"
        message="Please sign in again to choose a trip."
        kind="auth"
      />
    );
  } else if (offlineState && trips.length === 0) {
    body = (
      <GodwitExceptionCard
        compact
        title="Trips Need a Connection"
        message="Connect to the internet to choose a current or upcoming trip."
        kind="offline"
      />
    );
  } else if (query.isPending && trips.length === 0) {
    body = (
      <View style={styles.center} accessibilityLabel="Loading trips">
        <ActivityIndicator color={colors.forest} />
        <Text style={styles.stateText}>Loading your current and upcoming trips</Text>
      </View>
    );
  } else if (query.isError && trips.length === 0) {
    body = (
      <GodwitExceptionCard
        compact
        title="Couldn’t Load Trips"
        message={mapTripsLoadErrorToMessage(loadError)}
        kind={classifyTripsLoadError(loadError)}
        onRetry={() => void query.refetch()}
      />
    );
  } else if (trips.length === 0) {
    body = (
      <GodwitExceptionCard
        compact
        title="No Trip to Ask About"
        message="You have no current or upcoming trip right now. You can still write a message."
        kind="not_found"
        icon="briefcase"
      />
    );
  } else {
    body = (
      <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
        <Text style={styles.lead}>Choose the trip this question is about.</Text>
        {offlineState ? (
          <Text style={styles.banner}>Showing trips already loaded on this device.</Text>
        ) : null}
        <View style={styles.list}>
          {trips.map((trip) => {
            const meta = tripMeta(trip);
            const reference = trip.confirmationNo?.trim();
            return (
              <Pressable
                key={trip.saleId}
                accessibilityRole="button"
                accessibilityLabel={`Ask about ${trip.displayTitle}`}
                onPress={() => onSelect(saleChatContext(trip))}
                style={({ pressed }) => [styles.card, pressed && styles.pressed]}
              >
                <View style={styles.cardCopy}>
                  <View style={styles.cardTop}>
                    <Text style={styles.type}>{serviceTypeListLabel(trip.serviceType)}</Text>
                    {trip.statusLabel ? (
                      <Text style={styles.status}>{trip.statusLabel}</Text>
                    ) : null}
                  </View>
                  <Text style={styles.title} numberOfLines={2}>
                    {trip.displayTitle}
                  </Text>
                  {reference || meta ? (
                    <Text style={styles.meta} numberOfLines={2}>
                      {[reference, meta].filter(Boolean).join(' · ')}
                    </Text>
                  ) : null}
                </View>
                <Feather name="chevron-right" size={18} color={colors.muted} />
              </Pressable>
            );
          })}
        </View>
      </ScrollView>
    );
  }

  return (
    <SheetModal
      visible={visible}
      onClose={onClose}
      title="Ask about a trip"
      leftAction={{ label: 'Cancel', onPress: onClose }}
      heightRatio={0.78}
      fillHeight
    >
      <View style={[styles.body, trips.length > 0 && styles.bodyList]}>{body}</View>
    </SheetModal>
  );
}

const styles = StyleSheet.create({
  body: {
    flex: 1,
    justifyContent: 'center',
  },
  bodyList: {
    justifyContent: 'flex-start',
  },
  center: {
    alignItems: 'center',
    gap: 12,
    paddingVertical: 24,
  },
  stateText: {
    fontFamily: fontFamily.manrope.regular,
    fontSize: 14,
    lineHeight: 20,
    color: colors.muted,
    textAlign: 'center',
  },
  lead: {
    fontFamily: fontFamily.manrope.regular,
    fontSize: 13,
    lineHeight: 18,
    color: colors.muted,
    marginBottom: 12,
  },
  banner: {
    fontFamily: fontFamily.manrope.regular,
    fontSize: 12,
    lineHeight: 17,
    color: colors.fieldLabel,
    marginBottom: 10,
  },
  list: {
    gap: 10,
    paddingBottom: 12,
  },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.card,
    paddingHorizontal: 14,
    paddingVertical: 14,
  },
  cardCopy: {
    flex: 1,
    minWidth: 0,
    gap: 4,
  },
  cardTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  type: {
    fontFamily: fontFamily.manrope.semibold,
    fontSize: 11,
    letterSpacing: 0.8,
    color: colors.accent,
  },
  status: {
    fontFamily: fontFamily.manrope.medium,
    fontSize: 11,
    color: colors.muted,
  },
  title: {
    fontFamily: fontFamily.manrope.semibold,
    fontSize: 16,
    lineHeight: 21,
    color: colors.forest,
  },
  meta: {
    fontFamily: fontFamily.manrope.regular,
    fontSize: 12,
    lineHeight: 17,
    color: colors.muted,
  },
  pressed: {
    opacity: 0.78,
  },
});
