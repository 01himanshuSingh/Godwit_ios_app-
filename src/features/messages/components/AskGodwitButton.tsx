import Feather from '@expo/vector-icons/Feather';
import { Pressable, StyleSheet, Text, type StyleProp, type ViewStyle } from 'react-native';

import { useAskGodwit } from '@/features/messages/providers/ChatProvider';
import type { ChatLinkedContext } from '@/lib/firebase/chat/chatTypes';
import { colors } from '@/ui/tokens/colors';
import { fontFamily } from '@/ui/tokens/typography';

type AskGodwitButtonProps = {
  context: ChatLinkedContext;
  /** Owner of the record. The button is hidden if it differs from the chat account. */
  adminId: string;
  clientId: string;
  style?: StyleProp<ViewStyle>;
};

/** Opens Messages with this record attached to the next message. */
export function AskGodwitButton({ context, adminId, clientId, style }: AskGodwitButtonProps) {
  const chat = useAskGodwit();
  if (!chat || chat.adminId !== adminId || chat.clientId !== clientId || !context.entityId) {
    return null;
  }

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Ask Godwit about ${context.title}`}
      onPress={() => chat.ask(context)}
      style={({ pressed }) => [styles.button, style, pressed && styles.pressed]}
    >
      <Feather name="message-circle" size={17} color={colors.forest} />
      <Text style={styles.label}>Ask Godwit</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    width: '100%',
    minHeight: 50,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.forest,
    paddingHorizontal: 16,
  },
  label: {
    fontFamily: fontFamily.manrope.semibold,
    fontSize: 15,
    color: colors.forest,
  },
  pressed: {
    opacity: 0.7,
  },
});
