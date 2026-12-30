import Feather from '@expo/vector-icons/Feather';
import { memo, useSyncExternalStore } from 'react';
import { Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import { MessageAttachments } from '@/features/messages/components/MessageAttachments';
import { MessageAvatar } from '@/features/messages/components/MessageAvatar';
import { MessageStructuredCard } from '@/features/messages/components/MessageStructuredCard';
import { MessageTextBubble } from '@/features/messages/components/MessageTextBubble';
import { CHAT_CONTEXT_LABELS, formatChatContext } from '@/features/messages/data/mapChatMessage';
import { getChatUploadProgress, subscribeChatUploadProgress } from '@/features/messages/outbox';
import type {
  MessageStructuredCardData,
  MessageThreadItemData,
} from '@/features/messages/schemas/messageTypes';
import { colors } from '@/ui/tokens/colors';
import { fontFamily } from '@/ui/tokens/typography';

type MessageThreadItemProps = {
  item: MessageThreadItemData;
  /** Continues a run of messages from the same sender. */
  clustered?: boolean;
  /** Last message in a run shows the timestamp. */
  showMeta?: boolean;
  onPressCardAction?: (card: MessageStructuredCardData) => void;
  onOpenUrl?: (url: string, title?: string) => void;
  onRetryMessage?: (messageId: string) => void;
  onRemoveMessage?: (messageId: string) => void;
};

const deliveryLabels = {
  waiting: 'Waiting to Send',
  sending: 'Sending',
  sent: 'Sent',
  failed: 'Failed',
} as const;

/** Subscribes on its own so upload progress re-renders only this label. */
function UploadLabel({ messageId, time }: { messageId: string; time: string }) {
  const percent = useSyncExternalStore(subscribeChatUploadProgress, () =>
    getChatUploadProgress(messageId),
  );
  const label = percent !== null && percent < 100 ? `Uploading ${percent}%` : 'Sending';
  return <Text style={styles.clientMeta}>{[time, label].filter(Boolean).join(' · ')}</Text>;
}

function MessageThreadItemView({
  item,
  clustered = false,
  showMeta = true,
  onPressCardAction,
  onOpenUrl,
  onRetryMessage,
  onRemoveMessage,
}: MessageThreadItemProps) {
  const { width } = useWindowDimensions();
  const compact = width < 360;
  const wide = width >= 768;
  const isClient = item.sender === 'client';

  const deleted = item.isDeleted ? (
    <View style={[styles.deleted, !isClient && styles.deletedStart]}>
      <Feather name="slash" size={13} color={colors.muted} />
      <Text style={styles.deletedText}>This message was deleted</Text>
    </View>
  ) : null;

  const context = item.linkedContext ? (
    <View style={[styles.context, !isClient && styles.contextStart]} accessible>
      <Text style={styles.contextDomain}>{CHAT_CONTEXT_LABELS[item.linkedContext.domain]}</Text>
      <Text style={styles.contextText} numberOfLines={2}>
        {formatChatContext(item.linkedContext)}
      </Text>
      {item.linkedContext.subtitle ? (
        <Text style={styles.contextSub} numberOfLines={1}>
          {item.linkedContext.subtitle}
        </Text>
      ) : null}
    </View>
  ) : null;

  const attachments = item.attachments?.length ? (
    <MessageAttachments attachments={item.attachments} alignEnd={isClient} onOpenUrl={onOpenUrl} />
  ) : null;

  if (isClient) {
    const status = item.deliveryStatus;
    return (
      <View style={styles.clientGroup}>
        <View
          style={[
            styles.clientColumn,
            compact && styles.clientColumnCompact,
            wide && styles.clientColumnWide,
          ]}
        >
          {deleted}
          {context}
          {attachments}
          {item.text ? (
            <MessageTextBubble text={item.text} sender="client" onOpenUrl={onOpenUrl} />
          ) : null}
          {item.card ? (
            <MessageStructuredCard card={item.card} onPressAction={onPressCardAction} />
          ) : null}
          {status === 'sending' && attachments ? (
            <UploadLabel messageId={item.id} time={item.timestampLabel} />
          ) : showMeta || status === 'waiting' || status === 'sending' || status === 'failed' ? (
            <Text style={[styles.clientMeta, status === 'failed' && styles.failed]}>
              {[showMeta ? item.timestampLabel : null, status ? deliveryLabels[status] : null]
                .filter(Boolean)
                .join(' · ')}
            </Text>
          ) : null}
          {status === 'failed' ? (
            <View style={styles.failedCard}>
              <Text style={styles.failedTitle}>Message not sent</Text>
              {item.deliveryError ? (
                <Text style={styles.failedDetail}>{item.deliveryError}</Text>
              ) : (
                <Text style={styles.failedDetail}>Check your connection, then try again.</Text>
              )}
              <View style={styles.actionRow}>
                {onRetryMessage ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Retry sending message"
                    onPress={() => onRetryMessage(item.id)}
                    style={({ pressed }) => [styles.retryBtn, pressed && styles.pressed]}
                  >
                    <Text style={styles.retryLabel}>Retry</Text>
                  </Pressable>
                ) : null}
                {onRemoveMessage ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Remove unsent message"
                    onPress={() => onRemoveMessage(item.id)}
                    style={({ pressed }) => [styles.removeBtn, pressed && styles.pressed]}
                  >
                    <Text style={styles.removeLabel}>Remove</Text>
                  </Pressable>
                ) : null}
              </View>
            </View>
          ) : null}
        </View>
      </View>
    );
  }

  return (
    <View style={[styles.row, compact && styles.rowCompact]}>
      <View style={[styles.avatarCol, compact && styles.avatarColCompact]}>
        {clustered ? (
          <View style={[styles.avatarSpacer, compact && styles.avatarSpacerCompact]} />
        ) : (
          <MessageAvatar initials={item.senderInitials} compact={compact} />
        )}
      </View>

      <View style={[styles.bodyCol, wide && styles.bodyColWide]}>
        {!clustered && item.senderName ? (
          <Text style={styles.senderName} numberOfLines={1}>
            {item.senderName}
            {item.senderTitle ? ` · ${item.senderTitle}` : ''}
          </Text>
        ) : null}
        {deleted}
        {context}
        {item.text ? (
          <MessageTextBubble text={item.text} sender="concierge" onOpenUrl={onOpenUrl} />
        ) : null}
        {item.card ? (
          <MessageStructuredCard card={item.card} onPressAction={onPressCardAction} />
        ) : null}
        {attachments}

        {item.caption || (showMeta && (item.senderName || item.timestampLabel)) ? (
          <View style={styles.metaBlock}>
            {item.caption ? <Text style={styles.caption}>{item.caption}</Text> : null}
            {showMeta && item.timestampLabel ? (
              <Text style={styles.senderMeta}>{item.timestampLabel}</Text>
            ) : null}
          </View>
        ) : null}
      </View>
    </View>
  );
}

export const MessageThreadItem = memo(MessageThreadItemView);

const styles = StyleSheet.create({
  deleted: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  deletedStart: {
    alignSelf: 'flex-start',
  },
  deletedText: {
    flexShrink: 1,
    fontFamily: fontFamily.manrope.regular,
    fontSize: 13,
    lineHeight: 18,
    color: colors.muted,
  },
  context: {
    borderRadius: 10,
    backgroundColor: colors.card,
    borderLeftWidth: 3,
    borderLeftColor: colors.accent,
    paddingHorizontal: 10,
    paddingVertical: 7,
    gap: 1,
  },
  contextStart: {
    alignSelf: 'flex-start',
  },
  contextDomain: {
    fontFamily: fontFamily.manrope.semibold,
    fontSize: 10,
    letterSpacing: 1,
    textTransform: 'uppercase',
    color: colors.muted,
  },
  contextText: {
    fontFamily: fontFamily.manrope.medium,
    fontSize: 12,
    lineHeight: 17,
    color: colors.fieldLabel,
  },
  contextSub: {
    fontFamily: fontFamily.manrope.regular,
    fontSize: 11,
    lineHeight: 15,
    color: colors.muted,
  },
  failed: {
    color: '#8A4B32',
  },
  failedCard: {
    alignSelf: 'stretch',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#E2C7B8',
    backgroundColor: '#F8F1EB',
    paddingHorizontal: 12,
    paddingVertical: 10,
    gap: 6,
  },
  failedTitle: {
    fontFamily: fontFamily.manrope.semibold,
    fontSize: 12,
    color: '#8A4B32',
    textAlign: 'right',
  },
  failedDetail: {
    fontFamily: fontFamily.manrope.regular,
    fontSize: 12,
    lineHeight: 16,
    color: '#8A4B32',
    textAlign: 'right',
  },
  actionRow: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 8,
    paddingTop: 2,
  },
  retryBtn: {
    borderRadius: 999,
    backgroundColor: colors.forest,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  retryLabel: {
    fontFamily: fontFamily.manrope.semibold,
    fontSize: 12,
    color: colors.primaryForeground,
  },
  removeBtn: {
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.card,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  removeLabel: {
    fontFamily: fontFamily.manrope.semibold,
    fontSize: 12,
    color: colors.forest,
  },
  pressed: {
    opacity: 0.78,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
  },
  rowCompact: {
    gap: 8,
  },
  avatarCol: {
    paddingTop: 2,
    width: 32,
  },
  avatarColCompact: {
    width: 28,
  },
  avatarSpacer: {
    width: 32,
    height: 32,
  },
  avatarSpacerCompact: {
    width: 28,
    height: 28,
  },
  senderName: {
    fontFamily: fontFamily.manrope.semibold,
    fontSize: 12,
    lineHeight: 16,
    color: colors.fieldLabel,
    paddingLeft: 2,
  },
  bodyCol: {
    flex: 1,
    minWidth: 0,
    maxWidth: 420,
    gap: 8,
  },
  bodyColWide: {
    maxWidth: 520,
  },
  metaBlock: {
    paddingTop: 2,
    paddingLeft: 2,
    gap: 3,
  },
  caption: {
    fontFamily: fontFamily.manrope.medium,
    fontSize: 12,
    lineHeight: 16,
    color: colors.fieldLabel,
  },
  senderMeta: {
    fontFamily: fontFamily.manrope.regular,
    fontSize: 11,
    lineHeight: 15,
    color: colors.muted,
  },
  clientGroup: {
    alignItems: 'flex-end',
  },
  clientColumn: {
    maxWidth: '82%',
    gap: 4,
    alignItems: 'flex-end',
  },
  clientColumnCompact: {
    maxWidth: '90%',
  },
  clientColumnWide: {
    maxWidth: '68%',
  },
  clientMeta: {
    fontFamily: fontFamily.manrope.regular,
    fontSize: 11,
    color: colors.muted,
  },
});
