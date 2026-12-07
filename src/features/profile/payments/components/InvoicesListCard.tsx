/**
 * Payments → INVOICES (tab body).
 * Single white card of icon rows + pending count + in-card Load more.
 * CRM ClientInvoiceItem fields only. Responsive type for mobile.
 */
import Feather from '@expo/vector-icons/Feather';
import { useRouter } from 'expo-router';
import { useCallback, useMemo } from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';

import { InvoiceListItemCard } from '@/features/profile/payments/components/InvoiceListItemCard';
import { paymentsTypeScaleForWidth } from '@/features/profile/payments/paymentsTypeScale';
import type { ClientInvoiceItem } from '@/lib/firebase/payments';
import { colors } from '@/ui/tokens/colors';
import { fontFamily } from '@/ui/tokens/typography';

type InvoicesListCardProps = {
  invoices: ClientInvoiceItem[];
  hasMore?: boolean;
  isFetchingMore?: boolean;
  isLoading?: boolean;
  isScanning?: boolean;
  onLoadMore?: () => void;
};

export function InvoicesListCard({
  invoices,
  hasMore = false,
  isFetchingMore = false,
  isLoading = false,
  isScanning = false,
  onLoadMore,
}: InvoicesListCardProps) {
  const router = useRouter();
  const { width } = useWindowDimensions();
  const type = useMemo(() => paymentsTypeScaleForWidth(width), [width]);

  const openInvoice = useCallback(
    (saleId: string) => {
      router.push(`/profile/payments/${encodeURIComponent(saleId)}`);
    },
    [router],
  );

  const pendingLabel = invoices.length > 0 ? `${invoices.length} PENDING SETTLEMENT` : null;
  const showBusyEmpty = (isLoading || isScanning) && invoices.length === 0;

  return (
    <View style={styles.section}>
      <View style={styles.header}>
        <Text style={[styles.sectionLabel, { fontSize: type.section }]}>INVOICES</Text>
        {pendingLabel ? (
          <Text style={[styles.pendingLabel, { fontSize: type.sectionMeta }]}>{pendingLabel}</Text>
        ) : null}
      </View>

      <View style={styles.card}>
        {showBusyEmpty ? (
          <View style={styles.emptyScanning}>
            <ActivityIndicator color={colors.forest} />
            <Text style={[styles.empty, { fontSize: type.body, lineHeight: type.bodyLine }]}>
              {isScanning ? 'Looking for invoices…' : 'Loading invoices…'}
            </Text>
          </View>
        ) : invoices.length === 0 ? (
          <View style={styles.emptyWrap}>
            <Text style={[styles.empty, { fontSize: type.body, lineHeight: type.bodyLine }]}>
              No invoices yet.
            </Text>
          </View>
        ) : (
          invoices.map((item, index) => (
            <InvoiceListItemCard
              key={item.saleId}
              item={item}
              showDivider={index > 0}
              onPress={() => openInvoice(item.saleId)}
            />
          ))
        )}

        {hasMore && invoices.length > 0 ? (
          <>
            <View style={styles.loadMoreDivider} />
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={isFetchingMore ? 'Loading more' : 'Load more'}
              disabled={isFetchingMore || !onLoadMore}
              onPress={onLoadMore}
              style={styles.loadMoreHit}
            >
              <View style={styles.loadMoreRow}>
                {isFetchingMore ? (
                  <ActivityIndicator size="small" color={colors.forest} />
                ) : (
                  <>
                    <Text
                      style={[
                        styles.loadMoreLabel,
                        { fontSize: type.loadMore, lineHeight: type.loadMoreLine },
                      ]}
                    >
                      Load more
                    </Text>
                    <Feather name="chevron-down" size={15} color={colors.forest} />
                  </>
                )}
              </View>
            </Pressable>
          </>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  section: {
    width: '100%',
    gap: 10,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  sectionLabel: {
    fontFamily: fontFamily.manrope.semibold,
    letterSpacing: 0.9,
    color: colors.muted,
    textTransform: 'uppercase',
    flexShrink: 1,
  },
  pendingLabel: {
    fontFamily: fontFamily.manrope.medium,
    letterSpacing: 0.7,
    color: colors.muted,
    textTransform: 'uppercase',
    flexShrink: 0,
  },
  card: {
    width: '100%',
    borderRadius: 20,
    backgroundColor: '#FFFFFF',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    overflow: 'hidden',
  },
  emptyWrap: {
    paddingHorizontal: 16,
    paddingVertical: 18,
  },
  emptyScanning: {
    paddingHorizontal: 16,
    paddingVertical: 22,
    alignItems: 'center',
    gap: 10,
  },
  empty: {
    fontFamily: fontFamily.manrope.regular,
    color: colors.muted,
  },
  loadMoreDivider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: colors.border,
  },
  loadMoreHit: {
    width: '100%',
  },
  loadMoreRow: {
    minHeight: 46,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 12,
  },
  loadMoreLabel: {
    fontFamily: fontFamily.manrope.medium,
    color: colors.forest,
  },
});
