import Feather from '@expo/vector-icons/Feather';
import { Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import { colors } from '@/ui/tokens/colors';
import { fontFamily } from '@/ui/tokens/typography';

const SUGGESTIONS = [
  'I’d like help planning a trip.',
  'I have a question about an existing trip.',
  'I’d like to make a special request.',
];

type Props = {
  onSelectSuggestion?: (text: string) => void;
};

export function MessagesEmptyCard({ onSelectSuggestion }: Props) {
  const { width } = useWindowDimensions();
  const narrow = width < 360;

  return (
    <View style={[styles.card, { paddingHorizontal: narrow ? 18 : 22 }]}>
      <View style={styles.iconWell}>
        <Feather name="message-square" size={24} color={colors.forest} />
      </View>
      <Text style={[styles.title, { fontSize: narrow ? 22 : 25 }]} accessibilityRole="header">
        Start a Conversation
      </Text>
      <Text style={styles.body}>
        Write to your Godwit travel team about an upcoming journey, a booking, or any special
        request.
      </Text>

      {onSelectSuggestion ? (
        <View style={styles.suggestions}>
          {SUGGESTIONS.map((suggestion) => (
            <Pressable
              key={suggestion}
              accessibilityRole="button"
              onPress={() => onSelectSuggestion(suggestion)}
              style={({ pressed }) => [styles.suggestion, pressed && styles.pressed]}
            >
              <Text style={styles.suggestionText}>{suggestion}</Text>
              <Feather name="arrow-up-right" size={14} color={colors.forest} />
            </Pressable>
          ))}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    width: '100%',
    alignItems: 'center',
    borderRadius: 22,
    backgroundColor: colors.card,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    paddingVertical: 28,
    gap: 12,
  },
  iconWell: {
    width: 56,
    height: 56,
    borderRadius: 28,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.sand,
  },
  title: {
    fontFamily: fontFamily.cormorant.medium,
    color: colors.forest,
    textAlign: 'center',
  },
  body: {
    fontFamily: fontFamily.manrope.regular,
    fontSize: 13,
    lineHeight: 19,
    color: colors.muted,
    textAlign: 'center',
    maxWidth: 320,
  },
  suggestions: {
    alignSelf: 'stretch',
    gap: 8,
    marginTop: 8,
  },
  suggestion: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  suggestionText: {
    flex: 1,
    fontFamily: fontFamily.manrope.medium,
    fontSize: 13,
    color: colors.forest,
  },
  pressed: {
    opacity: 0.7,
  },
});
