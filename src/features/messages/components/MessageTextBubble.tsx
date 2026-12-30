import { Linking, StyleSheet, Text, View } from 'react-native';

import { colors } from '@/ui/tokens/colors';
import { fontFamily } from '@/ui/tokens/typography';

type MessageTextBubbleProps = {
  text: string;
  sender?: 'concierge' | 'client';
  onOpenUrl?: (url: string, title?: string) => void;
};

const HTTPS_SPLIT = /(https:\/\/[^\s]+)/gi;

function splitLinks(text: string): string[] {
  return text.split(HTTPS_SPLIT).filter((part) => part.length > 0);
}

function trimUrl(value: string): { href: string; trail: string } {
  const match = value.match(/^(https:\/\/[^\s]+?)([),.;!?]+)?$/i);
  if (!match) return { href: value, trail: '' };
  return { href: match[1], trail: match[2] ?? '' };
}

export function MessageTextBubble({
  text,
  sender = 'concierge',
  onOpenUrl,
}: MessageTextBubbleProps) {
  const isClient = sender === 'client';
  const parts = splitLinks(text);

  return (
    <View style={[styles.bubble, isClient ? styles.bubbleClient : styles.bubbleConcierge]}>
      <Text selectable style={[styles.text, isClient ? styles.textClient : styles.textConcierge]}>
        {parts.map((part, index) => {
          if (!/^https:\/\//i.test(part)) return part;
          const { href, trail } = trimUrl(part);
          return (
            <Text key={`${href}-${index}`}>
              <Text
                accessibilityRole="link"
                onPress={() => {
                  if (onOpenUrl) onOpenUrl(href);
                  else {
                    void Linking.openURL(href).catch(() => undefined);
                  }
                }}
                style={isClient ? styles.linkClient : styles.linkConcierge}
              >
                {href}
              </Text>
              {trail}
            </Text>
          );
        })}
      </Text>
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
  linkConcierge: {
    color: colors.accent,
    textDecorationLine: 'underline',
  },
  linkClient: {
    color: colors.primaryForeground,
    textDecorationLine: 'underline',
  },
});
