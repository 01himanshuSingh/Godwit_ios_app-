import { StyleSheet, Text, useWindowDimensions, View } from 'react-native';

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
};

export function MessageThreadItem({ item, onPressCardAction }: MessageThreadItemProps) {
  const { width } = useWindowDimensions();
  const compact = width < 360;
  const isClient = item.sender === 'client';

  if (isClient) {
    return (
      <View style={styles.clientGroup}>
        <View style={styles.clientColumn}>
          {item.text ? <MessageTextBubble text={item.text} sender="client" /> : null}
          <Text style={styles.clientMeta}>{item.timestampLabel}</Text>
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
        {item.text ? <MessageTextBubble text={item.text} sender="concierge" /> : null}
        {item.card ? (
          <MessageStructuredCard card={item.card} onPressAction={onPressCardAction} />
        ) : null}

        {item.caption || item.timestampLabel ? (
          <View style={styles.metaBlock}>
            {item.caption ? <Text style={styles.caption}>{item.caption}</Text> : null}
            <Text style={styles.senderMeta}>
              {item.senderName} · {item.timestampLabel}
            </Text>
          </View>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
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
