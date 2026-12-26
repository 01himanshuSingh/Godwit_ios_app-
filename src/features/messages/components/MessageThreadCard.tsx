import { StyleSheet, useWindowDimensions, View } from 'react-native';

import { MessageThreadItem } from '@/features/messages/components/MessageThreadItem';
import type {
  MessageStructuredCardData,
  MessageThreadItemData,
} from '@/features/messages/schemas/messageTypes';

type MessageThreadCardProps = {
  messages: readonly MessageThreadItemData[];
  onPressCardAction?: (card: MessageStructuredCardData) => void;
};

/**
 * Rounded warm-stone thread canvas housing the concierge conversation items.
 */
export function MessageThreadCard({ messages, onPressCardAction }: MessageThreadCardProps) {
  const { width } = useWindowDimensions();
  const compact = width < 360;

  return (
    <View style={[styles.canvas, compact && styles.canvasCompact]}>
      {messages.map((item) => (
        <MessageThreadItem key={item.id} item={item} onPressCardAction={onPressCardAction} />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  canvas: {
    width: '100%',
    borderRadius: 20,
    backgroundColor: '#E3E0D9',
    paddingHorizontal: 14,
    paddingVertical: 18,
    gap: 20,
  },
  canvasCompact: {
    borderRadius: 16,
    paddingHorizontal: 11,
    paddingVertical: 14,
    gap: 16,
  },
});
