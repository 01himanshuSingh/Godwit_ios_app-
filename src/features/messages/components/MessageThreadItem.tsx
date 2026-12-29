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
  onPressCardAction,
  onOpenUrl,
  onRetryMessage,
  onRemoveMessage,
}: MessageThreadItemProps) {
  const { width } = useWindowDimensions();
  const compact = width < 360;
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
        <View style={styles.clientColumn}>
          {deleted}
          {context}
          {attachments}
          {item.text ? <MessageTextBubble text={item.text} sender="client" /> : null}
          {item.card ? (
            <MessageStructuredCard card={item.card} onPressAction={onPressCardAction} />
          ) : null}
          {status === 'sending' && attachments ? (
            <UploadLabel messageId={item.id} time={item.timestampLabel} />
          ) : (
            <Text style={[styles.clientMeta, status === 'failed' && styles.failed]}>
              {[item.timestampLabel, status ? deliveryLabels[status] : null]
                .filter(Boolean)
                .join(' · ')}
            </Text>
          )}
          {status === 'failed' ? (
            <View style={styles.failedActions}>
              {item.deliveryError ? (
                <Text style={styles.failedDetail}>{item.deliveryError}</Text>
              ) : null}
              <View style={styles.actionRow}>
                {onRetryMessage ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Retry sending message"
                    onPress={() => onRetryMessage(item.id)}
                    hitSlop={8}
                  >
                    <Text style={styles.action}>Retry</Text>
                  </Pressable>
                ) : null}
                {onRemoveMessage ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Remove unsent message"
                    onPress={() => onRemoveMessage(item.id)}
                    hitSlop={8}
                  >
                    <Text style={styles.action}>Remove</Text>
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
      <View style={styles.avatarCol}>
        <MessageAvatar initials={item.senderInitials} compact={compact} />
      </View>

      <View style={styles.bodyCol}>
        {deleted}
        {context}
        {item.text ? <MessageTextBubble text={item.text} sender="concierge" /> : null}
        {item.card ? (
          <MessageStructuredCard card={item.card} onPressAction={onPressCardAction} />
        ) : null}
        {attachments}

        {item.caption || item.timestampLabel ? (
          <View style={styles.metaBlock}>
            {item.caption ? <Text style={styles.caption}>{item.caption}</Text> : null}
            <Text style={styles.senderMeta}>
              {[item.senderName, item.senderTitle, item.timestampLabel].filter(Boolean).join(' · ')}
            </Text>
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
  failedActions: {
    alignItems: 'flex-end',
    gap: 4,
  },
  failedDetail: {
    fontFamily: fontFamily.manrope.regular,
    fontSize: 11,
    lineHeight: 15,
    color: '#8A4B32',
    textAlign: 'right',
  },
  actionRow: {
    flexDirection: 'row',
    gap: 16,
    paddingVertical: 2,
  },
  action: {
    fontFamily: fontFamily.manrope.semibold,
    fontSize: 12,
    color: colors.forest,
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
  },
  bodyCol: {
    flex: 1,
    minWidth: 0,
    maxWidth: 420,
    gap: 8,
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
  clientMeta: {
    fontFamily: fontFamily.manrope.regular,
    fontSize: 11,
    color: colors.muted,
  },
});
