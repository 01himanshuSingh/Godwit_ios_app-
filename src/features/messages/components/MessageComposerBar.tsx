import Feather from '@expo/vector-icons/Feather';
import { Image } from 'expo-image';
import { useImperativeHandle, useRef, useState, type Ref } from 'react';
import {
  ActivityIndicator,
  Keyboard,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';

import { useHomeTabBarBottomInset } from '@/features/home/components/HomeTabBar';
import {
  CHAT_CONTEXT_LABELS,
  formatChatContext,
  formatFileSize,
} from '@/features/messages/data/mapChatMessage';
import type { ChatLinkedContext, ChatPickedFile } from '@/lib/firebase/chat/chatTypes';
import { colors } from '@/ui/tokens/colors';
import { fontFamily } from '@/ui/tokens/typography';

export type MessageComposerHandle = {
  fill: (text: string) => void;
};

type MessageComposerBarProps = {
  ref?: Ref<MessageComposerHandle>;
  getInitialDraft?: () => string;
  /** Called on every edit without causing the parent to re-render. */
  onDraftChange?: (next: string) => void;
  onPressAttach?: () => void;
  attaching?: boolean;
  files?: readonly ChatPickedFile[];
  onRemoveFile?: (index: number) => void;
  linkedContext?: ChatLinkedContext | null;
  onRemoveContext?: () => void;
  /** Resolve true once the message is safely queued, which clears the input. */
  onSend: (text: string) => Promise<boolean>;
  keyboardOpen?: boolean;
  disabled?: boolean;
  disabledMessage?: string;
  maxLength?: number;
};

/**
 * Message composer bar (optional attachment + pill input + forest send button).
 * Clears the floating HomeTabBar when keyboard is closed, and docks flush above the keyboard when open.
 */
export function MessageComposerBar({
  ref,
  getInitialDraft,
  onDraftChange,
  onPressAttach,
  attaching = false,
  files = [],
  onRemoveFile,
  linkedContext,
  onRemoveContext,
  onSend,
  keyboardOpen = false,
  disabled = false,
  disabledMessage,
  maxLength = 8000,
}: MessageComposerBarProps) {
  const { width } = useWindowDimensions();
  const tabBarBottomInset = useHomeTabBarBottomInset(6);
  const [focused, setFocused] = useState(false);
  const [value, setValue] = useState(() => getInitialDraft?.() ?? '');
  const [sending, setSending] = useState(false);
  const valueRef = useRef(value);
  const sendingRef = useRef(false);

  const onChangeText = (next: string) => {
    valueRef.current = next;
    setValue(next);
    onDraftChange?.(next);
  };

  useImperativeHandle(ref, () => ({ fill: onChangeText }));

  const handleSend = async () => {
    const text = valueRef.current;
    if (sendingRef.current || (!text.trim() && !files.length)) return;
    sendingRef.current = true;
    setSending(true);
    try {
      if ((await onSend(text)) && valueRef.current === text) onChangeText('');
    } finally {
      sendingRef.current = false;
      setSending(false);
    }
  };

  const compact = width < 360;
  const pagePad = compact ? 12 : width >= 768 ? 32 : 16;
  const hasFiles = files.length > 0;
  const canSend =
    !disabled &&
    !sending &&
    !attaching &&
    (hasFiles || value.trim().length > 0) &&
    value.trim().length <= maxLength;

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
      {linkedContext ? (
        <View style={styles.context}>
          <Feather name="link" size={14} color={colors.accent} />
          <View style={styles.contextCopy}>
            <Text style={styles.contextLabel}>
              Asking about this {CHAT_CONTEXT_LABELS[linkedContext.domain].toLowerCase()}
            </Text>
            <Text style={styles.contextTitle} numberOfLines={1}>
              {formatChatContext(linkedContext)}
            </Text>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Remove linked record"
            disabled={sending}
            onPress={onRemoveContext}
            hitSlop={12}
          >
            <Feather name="x" size={16} color={colors.muted} />
          </Pressable>
        </View>
      ) : null}

      {hasFiles ? (
        <View style={styles.tray}>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={styles.trayContent}
          >
            {files.map((file, index) => (
              <View key={`${file.uri}-${index}`} style={styles.preview}>
                {file.mimeType.startsWith('image/') ? (
                  <Image
                    source={{ uri: file.uri }}
                    cachePolicy="memory"
                    contentFit="cover"
                    accessibilityLabel={file.name}
                    style={styles.previewImage}
                  />
                ) : (
                  <View style={styles.previewDoc}>
                    <Feather name="file-text" size={18} color={colors.forest} />
                    <View style={styles.contextCopy}>
                      <Text style={styles.contextTitle} numberOfLines={2}>
                        {file.name}
                      </Text>
                      <Text style={styles.contextLabel}>{formatFileSize(file.sizeBytes)}</Text>
                    </View>
                  </View>
                )}
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Remove ${file.name}`}
                  disabled={sending}
                  onPress={() => onRemoveFile?.(index)}
                  hitSlop={10}
                  style={styles.removeFile}
                >
                  <Feather name="x" size={12} color={colors.primaryForeground} />
                </Pressable>
              </View>
            ))}
          </ScrollView>
        </View>
      ) : null}

      <View style={styles.inner}>
        {onPressAttach ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Attach file"
            accessibilityState={{ disabled: disabled || attaching, busy: attaching }}
            disabled={disabled || attaching || sending}
            onPress={() => {
              Keyboard.dismiss();
              onPressAttach();
            }}
            hitSlop={8}
            style={({ pressed }) => [
              styles.attachBtn,
              disabled && styles.sendDisabled,
              pressed && styles.pressed,
            ]}
          >
            {attaching ? (
              <ActivityIndicator size="small" color={colors.forest} />
            ) : (
              <Feather name="paperclip" size={compact ? 18 : 20} color={colors.muted} />
            )}
          </Pressable>
        ) : null}

        <View style={[styles.inputPill, focused && styles.inputPillFocused]}>
          <TextInput
            value={value}
            onChangeText={onChangeText}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            placeholder={hasFiles ? 'Add a message (optional)' : 'Message Godwit'}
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
            if (canSend) void handleSend();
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
  context: {
    width: '100%',
    maxWidth: 600,
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 10,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.card,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  contextCopy: {
    flex: 1,
    minWidth: 0,
  },
  contextLabel: {
    fontFamily: fontFamily.manrope.regular,
    fontSize: 11,
    lineHeight: 15,
    color: colors.muted,
  },
  contextTitle: {
    fontFamily: fontFamily.manrope.medium,
    fontSize: 13,
    lineHeight: 17,
    color: colors.forest,
  },
  tray: {
    width: '100%',
    maxWidth: 600,
    alignSelf: 'center',
    marginBottom: 10,
  },
  trayContent: {
    gap: 10,
    paddingTop: 8,
    paddingRight: 8,
  },
  preview: {
    height: 72,
  },
  previewImage: {
    width: 72,
    height: 72,
    borderRadius: 12,
    backgroundColor: colors.surface,
  },
  previewDoc: {
    width: 170,
    height: 72,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.card,
    paddingHorizontal: 12,
  },
  removeFile: {
    position: 'absolute',
    top: -6,
    right: -6,
    width: 22,
    height: 22,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.forest,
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
