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
    maxWidth: '100%',
    paddingHorizontal: 14,
    paddingVertical: 11,
  },
  bubbleConcierge: {
    alignSelf: 'flex-start',
    borderTopLeftRadius: 6,
    borderTopRightRadius: 18,
    borderBottomRightRadius: 18,
    borderBottomLeftRadius: 18,
    backgroundColor: '#F7F6F4',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(27, 41, 21, 0.06)',
  },
  bubbleClient: {
    alignSelf: 'flex-end',
    borderTopLeftRadius: 18,
    borderTopRightRadius: 6,
    borderBottomRightRadius: 18,
    borderBottomLeftRadius: 18,
    backgroundColor: colors.forest,
  },
  text: {
    fontFamily: fontFamily.manrope.regular,
    fontSize: 15,
    lineHeight: 21,
  },
  textConcierge: {
    color: colors.forest,
  },
  textClient: {
    color: colors.primaryForeground,
  },
});
