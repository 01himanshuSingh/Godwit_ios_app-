import { StyleSheet, Text, View } from 'react-native';

import { colors } from '@/ui/tokens/colors';
import { fontFamily } from '@/ui/tokens/typography';

type MessageTextBubbleProps = {
  text: string;
  sender?: 'concierge' | 'client';
};

export function MessageTextBubble({ text, sender = 'concierge' }: MessageTextBubbleProps) {
  const isClient = sender === 'client';

  return (
    <View style={[styles.bubble, isClient ? styles.bubbleClient : styles.bubbleConcierge]}>
      <Text style={[styles.text, isClient ? styles.textClient : styles.textConcierge]}>{text}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  bubble: {
    borderRadius: 16,
    paddingHorizontal: 15,
    paddingVertical: 12,
  },
  bubbleConcierge: {
    backgroundColor: '#F7F6F4',
    shadowColor: '#1B2915',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.04,
    shadowRadius: 8,
    elevation: 1,
  },
  bubbleClient: {
    backgroundColor: colors.forest,
  },
  text: {
    fontFamily: fontFamily.manrope.regular,
    fontSize: 14,
    lineHeight: 20,
  },
  textConcierge: {
    color: colors.forest,
  },
  textClient: {
    color: colors.primaryForeground,
  },
});
