import { FlashList, type FlashListRef } from '@shopify/flash-list';
import { useCallback, useMemo, type Ref } from 'react';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native';

import { MessageThreadItem } from '@/features/messages/components/MessageThreadItem';
import { sameChatCluster } from '@/features/messages/data/chatCluster';
import type {
  MessageStructuredCardData,
  MessageThreadItemData,
} from '@/features/messages/schemas/messageTypes';
import { colors } from '@/ui/tokens/colors';
import { fontFamily } from '@/ui/tokens/typography';

type ThreadRow =
  | { kind: 'date'; id: string; label: string }
  | {
      kind: 'message';
      id: string;
      message: MessageThreadItemData;
      clustered: boolean;
      lastInCluster: boolean;
    };

type MessageThreadCardProps = {
  /** Chronological order, oldest first. */
  messages: readonly MessageThreadItemData[];
  onPressCardAction?: (card: MessageStructuredCardData) => void;
  onOpenUrl?: (url: string, title?: string) => void;
  onRetryMessage?: (messageId: string) => void;
  onRemoveMessage?: (messageId: string) => void;
  onLoadOlder?: () => void;
  hasMore?: boolean;
  loadingOlder?: boolean;
  olderError?: string | null;
  onScroll?: (event: NativeSyntheticEvent<NativeScrollEvent>) => void;
  scrollEventThrottle?: number;
  listRef?: Ref<FlashListRef<ThreadRow>>;
};

const maintainVisibleContentPosition = {
  startRenderingFromBottom: true,
  autoscrollToBottomThreshold: 0.2,
  animateAutoScrollToBottom: true,
};

export type MessageThreadListRef = FlashListRef<ThreadRow>;

const keyExtractor = (item: ThreadRow) => item.id;

/** Recycle rows only among messages with a similar layout. */
function getItemType(item: ThreadRow): string {
  if (item.kind === 'date') return 'date';
  const { sender, isDeleted, card, attachments, linkedContext } = item.message;
  let content = linkedContext ? 'linked' : 'text';
  if (isDeleted) content = 'deleted';
  else if (card) content = `card-${card.kind}`;
  else if (attachments?.length) {
    content = attachments.some((file) => file.previewUri) ? 'image' : 'file';
  }
  return `${sender}:${content}:${item.clustered ? 'c' : 'h'}${item.lastInCluster ? 'e' : 'm'}`;
}

/** Virtualized warm-stone conversation canvas with date separators. */
export function MessageThreadCard({
  messages,
  onPressCardAction,
  onOpenUrl,
  onRetryMessage,
  onRemoveMessage,
  onLoadOlder,
  hasMore = false,
  loadingOlder = false,
  olderError = null,
  onScroll,
  scrollEventThrottle = 16,
  listRef,
}: MessageThreadCardProps) {
  const { width } = useWindowDimensions();
  const compact = width < 360;

  const rows = useMemo(() => {
    const result: ThreadRow[] = [];
    let previousDate: string | undefined;
    // An unsent message from an earlier day sits last, so a date can appear twice.
    const dateCounts = new Map<string, number>();
    for (const message of messages) {
      const date =
        message.createdAtMs != null ? new Date(message.createdAtMs).toDateString() : undefined;
      if (date && date !== previousDate) {
        const count = dateCounts.get(date) ?? 0;
        dateCounts.set(date, count + 1);
        result.push({
          kind: 'date',
          id: count ? `date-${date}-${count}` : `date-${date}`,
          label: message.dateLabel || date,
        });
        previousDate = date;
      }
      result.push({
        kind: 'message',
        id: `message-${message.id}`,
        message,
        clustered: false,
        lastInCluster: true,
      });
    }

    for (let index = 0; index < result.length; index += 1) {
      const row = result[index];
      if (row.kind !== 'message') continue;
      const previous = index > 0 ? result[index - 1] : undefined;
      const next = index + 1 < result.length ? result[index + 1] : undefined;
      row.clustered =
        previous?.kind === 'message' && sameChatCluster(previous.message, row.message);
      row.lastInCluster = !(next?.kind === 'message' && sameChatCluster(row.message, next.message));
    }
    return result;
  }, [messages]);

  const renderItem = useCallback(
    ({ item }: { item: ThreadRow }) => {
      if (item.kind === 'date') {
        return (
          <View style={styles.dateRow}>
            <View style={styles.datePill}>
              <Text style={styles.dateText}>{item.label}</Text>
            </View>
          </View>
        );
      }
      return (
        <View style={[styles.messageRow, !item.lastInCluster && styles.messageRowClustered]}>
          <MessageThreadItem
            item={item.message}
            clustered={item.clustered}
            showMeta={item.lastInCluster}
            onPressCardAction={onPressCardAction}
            onOpenUrl={onOpenUrl}
            onRetryMessage={onRetryMessage}
            onRemoveMessage={onRemoveMessage}
          />
        </View>
      );
    },
    [onOpenUrl, onPressCardAction, onRemoveMessage, onRetryMessage],
  );

  const header = hasMore ? (
    <View style={styles.older}>
      {loadingOlder ? (
        <ActivityIndicator size="small" color={colors.forest} />
      ) : (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Load older messages"
          onPress={onLoadOlder}
          hitSlop={8}
          style={styles.olderButton}
        >
          <Text style={[styles.olderText, olderError && styles.olderError]}>
            {olderError ? 'Couldn’t load older messages. Try again' : 'Load older messages'}
          </Text>
        </Pressable>
      )}
    </View>
  ) : null;

  return (
    <View style={[styles.canvas, compact && styles.canvasCompact]}>
      <FlashList
        ref={listRef}
        data={rows}
        renderItem={renderItem}
        keyExtractor={keyExtractor}
        getItemType={getItemType}
        ListHeaderComponent={header}
        contentContainerStyle={[styles.content, compact && styles.contentCompact]}
        maintainVisibleContentPosition={maintainVisibleContentPosition}
        onStartReached={() => {
          if (hasMore && !loadingOlder && !olderError) onLoadOlder?.();
        }}
        onStartReachedThreshold={0.2}
        onScroll={onScroll}
        scrollEventThrottle={scrollEventThrottle}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'}
        showsVerticalScrollIndicator={false}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  canvas: {
    flex: 1,
    minHeight: 0,
    width: '100%',
    maxWidth: 600,
    alignSelf: 'center',
    borderRadius: 16,
    backgroundColor: '#E3E0D9',
    overflow: 'hidden',
  },
  canvasCompact: {
    borderRadius: 14,
  },
  content: {
    paddingHorizontal: 12,
    paddingVertical: 12,
  },
  contentCompact: {
    paddingHorizontal: 11,
  },
  messageRow: {
    paddingBottom: 16,
  },
  messageRowClustered: {
    paddingBottom: 6,
  },
  dateRow: {
    alignItems: 'center',
    paddingBottom: 16,
  },
  datePill: {
    borderRadius: 999,
    backgroundColor: colors.card,
    paddingHorizontal: 12,
    paddingVertical: 5,
  },
  dateText: {
    fontFamily: fontFamily.manrope.medium,
    fontSize: 11,
    color: colors.muted,
  },
  older: {
    alignItems: 'center',
    paddingBottom: 16,
  },
  olderButton: {
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  olderText: {
    fontFamily: fontFamily.manrope.medium,
    fontSize: 12,
    color: colors.forest,
  },
  olderError: {
    color: '#8A4B32',
  },
});
