import Feather from '@expo/vector-icons/Feather';
import * as Haptics from 'expo-haptics';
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

const INPUT_LINE = 21;

export type MessageComposerHandle = {
  fill: (text: string) => void;
};

type MessageComposerBarProps = {
  ref?: Ref<MessageComposerHandle>;
  getInitialDraft?: () => string;
  /** Called on every edit without causing the parent to re-render. */
  onDraftChange?: (next: string) => void;
  onPressAttach?: () => void;
  onPressAskTrip?: () => void;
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
  /** The thread should stay pinned to the latest message as this bar grows. */
  onComposerGrow?: () => void;
  onFocusChange?: (focused: boolean) => void;
};

/**
 * Docked composer. Actions sit above the field so the input stays wide on small phones.
 * The tab bar is cleared while the keyboard is closed, and the bar docks above the keyboard.
 */
export function MessageComposerBar({
  ref,
  getInitialDraft,
  onDraftChange,
  onPressAttach,
  onPressAskTrip,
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
  onComposerGrow,
  onFocusChange,
}: MessageComposerBarProps) {
  const { width, height } = useWindowDimensions();
  const tabBarBottomInset = useHomeTabBarBottomInset(6);
  const [focused, setFocused] = useState(false);
  const [value, setValue] = useState(() => getInitialDraft?.() ?? '');
  const [sending, setSending] = useState(false);
  const [inputHeight, setInputHeight] = useState(INPUT_LINE);
  const valueRef = useRef(value);
  const sendingRef = useRef(false);

  const typing = focused || keyboardOpen;
  const maxInputHeight = typing
    ? Math.round(Math.min(height * 0.28, height < 700 ? INPUT_LINE * 5 : INPUT_LINE * 7))
    : INPUT_LINE * 4;

  const setTextHeight = (contentHeight: number) => {
    const next = Math.min(maxInputHeight, Math.max(INPUT_LINE, Math.ceil(contentHeight)));
    setInputHeight((prev) => {
      if (prev === next) return prev;
      if (next > prev) onComposerGrow?.();
      return next;
    });
  };

  const onChangeText = (next: string) => {
    valueRef.current = next;
    setValue(next);
    onDraftChange?.(next);
    if (!next) setInputHeight(INPUT_LINE);
  };

  useImperativeHandle(ref, () => ({ fill: onChangeText }));

  const handleSend = async () => {
    const text = valueRef.current;
    if (sendingRef.current || (!text.trim() && !files.length)) return;
    sendingRef.current = true;
    setSending(true);
    try {
      if ((await onSend(text)) && valueRef.current === text) {
        onChangeText('');
        void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined);
      }
    } finally {
      sendingRef.current = false;
      setSending(false);
    }
  };

  const compact = width < 360;
  const pagePad = compact ? 12 : width >= 768 ? 32 : 16;
  const hasFiles = files.length > 0;
  const showActions = Boolean(onPressAttach || onPressAskTrip);
  const compactActions = typing;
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
            paddingBottom: typing ? 8 : tabBarBottomInset,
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
          paddingBottom: typing ? 8 : tabBarBottomInset,
        },
      ]}
    >
      <View style={styles.dock}>
        {linkedContext ? (
          <View style={styles.context}>
            <View style={styles.contextMark}>
              <Feather name="briefcase" size={14} color={colors.forest} />
            </View>
            <View style={styles.contextCopy}>
              <Text style={styles.contextLabel}>
                Asking about this {CHAT_CONTEXT_LABELS[linkedContext.domain].toLowerCase()}
              </Text>
              <Text style={styles.contextTitle} numberOfLines={1}>
                {formatChatContext(linkedContext)}
              </Text>
              {linkedContext.subtitle ? (
                <Text style={styles.contextSub} numberOfLines={1}>
                  {linkedContext.subtitle}
                </Text>
              ) : null}
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Remove linked record"
              disabled={sending}
              onPress={onRemoveContext}
              hitSlop={12}
              style={styles.iconHit}
            >
              <Feather name="x" size={16} color={colors.muted} />
            </Pressable>
          </View>
        ) : null}

        {hasFiles ? (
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
        ) : null}

        {showActions ? (
          <View style={styles.actions}>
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
                style={({ pressed }) => [
                  styles.action,
                  compactActions && styles.actionCompact,
                  (disabled || attaching) && styles.sendDisabled,
                  pressed && styles.pressed,
                ]}
              >
                {attaching ? (
                  <ActivityIndicator size="small" color={colors.forest} />
                ) : (
                  <Feather name="paperclip" size={15} color={colors.forest} />
                )}
                {compactActions ? null : <Text style={styles.actionLabel}>Attach</Text>}
              </Pressable>
            ) : null}

            {onPressAskTrip ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Ask about a trip"
                accessibilityState={{ disabled: disabled || sending }}
                disabled={disabled || attaching || sending}
                onPress={() => {
                  Keyboard.dismiss();
                  onPressAskTrip();
                }}
                style={({ pressed }) => [
                  styles.action,
                  styles.actionTrip,
                  compactActions && styles.actionCompact,
                  disabled && styles.sendDisabled,
                  pressed && styles.pressed,
                ]}
              >
                <Feather name="briefcase" size={15} color={colors.forest} />
                {compactActions ? null : <Text style={styles.actionLabel}>Ask about a trip</Text>}
              </Pressable>
            ) : null}
          </View>
        ) : null}

        <View style={styles.inner}>
          <View style={[styles.inputPill, focused && styles.inputPillFocused]}>
            <TextInput
              value={value}
              onChangeText={onChangeText}
              onFocus={() => {
                setFocused(true);
                onFocusChange?.(true);
              }}
              onBlur={() => {
                setFocused(false);
                onFocusChange?.(false);
              }}
              onContentSizeChange={(event) => setTextHeight(event.nativeEvent.contentSize.height)}
              placeholder={hasFiles ? 'Add a message (optional)' : 'Message Godwit'}
              placeholderTextColor="#8B8D86"
              selectionColor={colors.forest}
              cursorColor={colors.forest}
              multiline
              scrollEnabled={inputHeight >= maxInputHeight}
              maxLength={maxLength}
              editable={!disabled}
              style={[styles.input, { height: inputHeight }]}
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
            {sending ? (
              <ActivityIndicator size="small" color={colors.primaryForeground} />
            ) : (
              <Feather name="send" size={compact ? 16 : 18} color={colors.primaryForeground} />
            )}
          </Pressable>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    width: '100%',
    backgroundColor: colors.background,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.headerBorder,
    paddingTop: 10,
  },
  dock: {
    width: '100%',
    maxWidth: 600,
    alignSelf: 'center',
    gap: 10,
  },
  inner: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 10,
  },
  actions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  action: {
    minHeight: 36,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.card,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  actionTrip: {
    backgroundColor: '#F3EBDD',
    borderColor: colors.sand,
  },
  actionCompact: {
    minWidth: 40,
    paddingHorizontal: 11,
    justifyContent: 'center',
  },
  actionLabel: {
    fontFamily: fontFamily.manrope.semibold,
    fontSize: 12,
    color: colors.forest,
  },
  context: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.sand,
    backgroundColor: '#F3EBDD',
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  contextMark: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.card,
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
  contextSub: {
    fontFamily: fontFamily.manrope.regular,
    fontSize: 11,
    lineHeight: 15,
    color: colors.muted,
  },
  iconHit: {
    width: 32,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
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
  inputPill: {
    flex: 1,
    minWidth: 0,
    minHeight: 48,
    borderRadius: 24,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 16,
    paddingVertical: 13,
    justifyContent: 'center',
  },
  inputPillFocused: {
    borderColor: colors.forest,
    backgroundColor: '#FFFFFF',
  },
  input: {
    width: '100%',
    fontFamily: fontFamily.manrope.regular,
    fontSize: 15,
    lineHeight: INPUT_LINE,
    color: colors.forest,
    paddingTop: 0,
    paddingBottom: 0,
    includeFontPadding: false,
    textAlignVertical: 'top',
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
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: colors.forest,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sendBtnCompact: {
    width: 44,
    height: 44,
    borderRadius: 22,
  },
  sendBtnPressed: {
    opacity: 0.86,
    transform: [{ scale: 0.96 }],
  },
  pressed: {
    opacity: 0.7,
  },
});
