import Feather from '@expo/vector-icons/Feather';
import { useState } from 'react';
import {
  Keyboard,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';

import { useHomeTabBarBottomInset } from '@/features/home/components/HomeTabBar';
import { colors } from '@/ui/tokens/colors';
import { fontFamily } from '@/ui/tokens/typography';

type MessageComposerBarProps = {
  value: string;
  onChangeText: (next: string) => void;
  onPressAttach?: () => void;
  onPressSend?: () => void;
  keyboardOpen?: boolean;
  disabled?: boolean;
  disabledMessage?: string;
  sending?: boolean;
  maxLength?: number;
};

/**
 * Static concierge message composer bar (attachment + pill input + forest send button).
 * Clears the floating HomeTabBar when keyboard is closed, and docks flush above the keyboard when open.
 */
export function MessageComposerBar({
  value,
  onChangeText,
  onPressAttach,
  onPressSend,
  keyboardOpen = false,
  disabled = false,
  disabledMessage,
  sending = false,
  maxLength = 8000,
}: MessageComposerBarProps) {
  const { width } = useWindowDimensions();
  const tabBarBottomInset = useHomeTabBarBottomInset(6);
  const [focused, setFocused] = useState(false);

  const compact = width < 360;
  const pagePad = compact ? 12 : width >= 768 ? 32 : 16;
  const canSend =
    !disabled && !sending && value.trim().length > 0 && value.trim().length <= maxLength;

  if (disabled && disabledMessage) {
    return (
      <View
        style={[
          styles.wrapper,
          {
            paddingHorizontal: pagePad,
            paddingBottom: keyboardOpen ? 10 : tabBarBottomInset,
          },
        ]}
      >
        <View style={styles.closed} accessibilityLiveRegion="polite">
          <Feather name="lock" size={15} color={colors.muted} />
          <Text style={styles.closedText}>{disabledMessage}</Text>
        </View>
      </View>
    );
  }

  return (
    <View
      style={[
        styles.wrapper,
        {
          paddingHorizontal: pagePad,
          paddingBottom: keyboardOpen ? 10 : tabBarBottomInset,
        },
      ]}
    >
      <View style={styles.inner}>
        {onPressAttach ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Attach file"
            disabled={disabled}
            onPress={() => {
              Keyboard.dismiss();
              onPressAttach();
            }}
            hitSlop={8}
            style={({ pressed }) => [styles.attachBtn, pressed && styles.pressed]}
          >
            <Feather name="paperclip" size={compact ? 18 : 20} color={colors.muted} />
          </Pressable>
        ) : null}

        <View style={[styles.inputPill, focused && styles.inputPillFocused]}>
          <TextInput
            value={value}
            onChangeText={onChangeText}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            placeholder="Message Godwit"
            placeholderTextColor="#8B8D86"
            selectionColor={colors.forest}
            cursorColor={colors.forest}
            multiline
            maxLength={maxLength}
            editable={!disabled}
            style={styles.input}
            accessibilityLabel="Message Godwit"
          />
          {value.length >= maxLength - 500 ? (
            <Text style={styles.counter}>
              {value.length} / {maxLength}
            </Text>
          ) : null}
        </View>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Send message"
          accessibilityState={{ disabled: !canSend, busy: sending }}
          disabled={!canSend}
          onPress={() => {
            if (canSend) onPressSend?.();
          }}
          style={({ pressed }) => [
            styles.sendBtn,
            compact && styles.sendBtnCompact,
            !canSend && styles.sendDisabled,
            pressed && styles.sendBtnPressed,
          ]}
        >
          <Feather name="send" size={compact ? 16 : 18} color={colors.primaryForeground} />
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    width: '100%',
    backgroundColor: colors.background,
    paddingTop: 10,
  },
  inner: {
    width: '100%',
    maxWidth: 600,
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  attachBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
  },
  inputPill: {
    flex: 1,
    minWidth: 0,
    minHeight: 46,
    borderRadius: 23,
    backgroundColor: '#F7F6F4',
    borderWidth: 1,
    borderColor: '#CCC7BD',
    paddingHorizontal: 16,
    justifyContent: 'center',
  },
  inputPillFocused: {
    borderColor: colors.forest,
    borderWidth: 1.5,
    backgroundColor: '#FFFFFF',
  },
  input: {
    fontFamily: fontFamily.manrope.regular,
    fontSize: 15,
    lineHeight: 20,
    color: colors.forest,
    paddingVertical: 10,
    includeFontPadding: false,
    textAlignVertical: 'center',
    maxHeight: 120,
  },
  counter: {
    alignSelf: 'flex-end',
    paddingBottom: 6,
    fontFamily: fontFamily.manrope.regular,
    fontSize: 10,
    color: colors.muted,
  },
  sendDisabled: {
    opacity: 0.4,
  },
  closed: {
    width: '100%',
    maxWidth: 600,
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    minHeight: 46,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 16,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.border,
  },
  closedText: {
    flexShrink: 1,
    fontFamily: fontFamily.manrope.regular,
    fontSize: 13,
    lineHeight: 18,
    color: colors.muted,
    textAlign: 'center',
  },
  sendBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.forest,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#1B2915',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.18,
    shadowRadius: 8,
    elevation: 4,
  },
  sendBtnCompact: {
    width: 40,
    height: 40,
    borderRadius: 20,
  },
  sendBtnPressed: {
    opacity: 0.86,
    transform: [{ scale: 0.96 }],
  },
  pressed: {
    opacity: 0.7,
  },
});
