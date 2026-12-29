import Feather from '@expo/vector-icons/Feather';
import { memo } from 'react';
import { Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import { MessageAvatar } from '@/features/messages/components/MessageAvatar';
import { MessageStructuredCard } from '@/features/messages/components/MessageStructuredCard';
import { MessageTextBubble } from '@/features/messages/components/MessageTextBubble';
import type {
  MessageStructuredCardData,
  MessageThreadItemData,
} from '@/features/messages/schemas/messageTypes';
import { colors } from '@/ui/tokens/colors';
import { fontFamily } from '@/ui/tokens/typography';

type MessageThreadItemProps = {
  item: MessageThreadItemData;
  onPressCardAction?: (card: MessageStructuredCardData) => void;
  onOpenUrl?: (url: string) => void;
  onRetryMessage?: (messageId: string) => void;
  onRemoveMessage?: (messageId: string) => void;
};

const deliveryLabels = {
  waiting: 'Waiting to Send',
  sending: 'Sending',
  sent: 'Sent',
  failed: 'Failed',
} as const;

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

  const context = item.linkedContext ? (
    <View style={styles.context}>
      <Text style={styles.contextText} numberOfLines={2}>
        {[item.linkedContext.referenceCode, item.linkedContext.title].filter(Boolean).join(' · ')}
      </Text>
    </View>
  ) : null;

  const attachments =
    item.attachments?.map((attachment, index) => (
      <Pressable
        key={`${attachment.id}-${index}`}
        accessibilityRole="link"
        accessibilityLabel={`Open attachment ${attachment.name}`}
        disabled={!onOpenUrl}
        onPress={() => onOpenUrl?.(attachment.url)}
        style={({ pressed }) => [styles.attachment, pressed && styles.pressed]}
      >
        <Feather
          name={attachment.mimeType.startsWith('image/') ? 'image' : 'file-text'}
          size={18}
          color={colors.forest}
        />
        <Text style={styles.attachmentName} numberOfLines={2}>
          {attachment.name}
        </Text>
        <Feather name="external-link" size={14} color={colors.muted} />
      </Pressable>
    )) ?? null;

  if (isClient) {
    const status = item.deliveryStatus;
    return (
      <View style={styles.clientGroup}>
        <View style={styles.clientColumn}>
          {context}
          {item.text ? <MessageTextBubble text={item.text} sender="client" /> : null}
          {attachments}
          <Text style={[styles.clientMeta, status === 'failed' && styles.failed]}>
            {[item.timestampLabel, status ? deliveryLabels[status] : null]
              .filter(Boolean)
              .join(' · ')}
          </Text>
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
  context: {
    borderRadius: 10,
    backgroundColor: colors.card,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  contextText: {
    fontFamily: fontFamily.manrope.medium,
    fontSize: 11,
    color: colors.fieldLabel,
  },
  attachment: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    maxWidth: '100%',
    minHeight: 46,
    borderRadius: 14,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 14,
    paddingVertical: 11,
  },
  attachmentName: {
    flexShrink: 1,
    fontFamily: fontFamily.manrope.medium,
    fontSize: 13,
    lineHeight: 18,
    color: colors.forest,
  },
  pressed: {
    opacity: 0.7,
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
