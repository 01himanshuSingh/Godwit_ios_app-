import Feather from '@expo/vector-icons/Feather';
import * as Haptics from 'expo-haptics';
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ComponentProps,
} from 'react';
import {
  AccessibilityInfo,
  Animated,
  Easing,
  Keyboard,
  Modal,
  PanResponder,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { colors } from '@/ui/tokens/colors';
import { fontFamily } from '@/ui/tokens/typography';

import {
  dismissToast,
  getFeedbackState,
  registerFeedbackHost,
  removeDialog,
  subscribeFeedback,
  type FeedbackDialog,
  type FeedbackToast,
  type FeedbackTone,
} from './feedbackStore';

type IconName = ComponentProps<typeof Feather>['name'];

const TONES: Record<
  FeedbackTone,
  { icon: IconName; label: string; color: string; background: string; border: string }
> = {
  success: {
    icon: 'check',
    label: 'COMPLETED',
    color: colors.forest,
    background: '#E8EDDF',
    border: '#CDD6C1',
  },
  error: {
    icon: 'alert-circle',
    label: 'PLEASE TRY AGAIN',
    color: '#8F3D32',
    background: '#F6EAE5',
    border: '#E8D1C9',
  },
  warning: {
    icon: 'info',
    label: 'A NOTE FROM GODWIT',
    color: '#6D5835',
    background: '#F1EAD9',
    border: colors.sand,
  },
  info: {
    icon: 'compass',
    label: 'GODWIT',
    color: colors.forest,
    background: '#F1EDE4',
    border: colors.sand,
  },
};

const SMALL_WORDS = new Set([
  'a',
  'an',
  'and',
  'as',
  'at',
  'for',
  'in',
  'of',
  'on',
  'or',
  'the',
  'to',
]);

function titleCase(value: string): string {
  return value
    .split(' ')
    .map((word, index) => {
      if (!word) return word;
      if (index > 0 && SMALL_WORDS.has(word.toLowerCase())) return word.toLowerCase();
      return word.charAt(0).toUpperCase() + word.slice(1);
    })
    .join(' ');
}

function useReducedMotion() {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    let active = true;
    void AccessibilityInfo.isReduceMotionEnabled().then((value) => {
      if (active) setReduced(value);
    });
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduced);
    return () => {
      active = false;
      sub.remove();
    };
  }, []);
  return reduced;
}

function Toast({ toast, reduced }: { toast: FeedbackToast; reduced: boolean }) {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const [progress] = useState(() => new Animated.Value(0));
  const [drag] = useState(() => new Animated.Value(0));
  const [paused, setPaused] = useState(false);
  const closing = useRef(false);
  const tone = TONES[toast.tone];

  const close = useCallback(() => {
    if (closing.current) return;
    closing.current = true;
    Animated.timing(progress, {
      toValue: 0,
      duration: reduced ? 0 : 180,
      easing: Easing.in(Easing.quad),
      useNativeDriver: true,
    }).start(() => dismissToast(toast.id));
  }, [progress, reduced, toast.id]);

  const closeRef = useRef(close);
  useEffect(() => {
    closeRef.current = close;
  }, [close]);

  useEffect(() => {
    Animated.timing(progress, {
      toValue: 1,
      duration: reduced ? 0 : 260,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();

    if (Platform.OS === 'ios') {
      AccessibilityInfo.announceForAccessibility(
        [toast.title, toast.message].filter(Boolean).join('. '),
      );
    }
    if (Platform.OS !== 'web') {
      const feedback =
        toast.tone === 'success'
          ? Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
          : Haptics.selectionAsync();
      void feedback.catch(() => undefined);
    }
  }, [progress, reduced, toast]);

  useEffect(() => {
    if (paused) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const base = toast.tone === 'error' || (toast.message?.length ?? 0) > 100 ? 6000 : 4200;

    void AccessibilityInfo.isScreenReaderEnabled()
      .catch(() => false)
      .then((screenReader) => {
        if (cancelled) return;
        timer = setTimeout(() => closeRef.current(), screenReader ? base * 2 : base);
      });

    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [paused, toast]);

  const [pan] = useState(() =>
    PanResponder.create({
      onMoveShouldSetPanResponder: (_, gesture) =>
        gesture.dy < -6 && Math.abs(gesture.dy) > Math.abs(gesture.dx),
      onPanResponderGrant: () => setPaused(true),
      onPanResponderMove: (_, gesture) => drag.setValue(Math.min(0, gesture.dy)),
      onPanResponderRelease: (_, gesture) => {
        if (gesture.dy < -28 || gesture.vy < -0.6) {
          dismissToast(toast.id);
        } else {
          Animated.spring(drag, { toValue: 0, useNativeDriver: true }).start();
          setPaused(false);
        }
      },
      onPanResponderTerminate: () => {
        drag.setValue(0);
        setPaused(false);
      },
    }),
  );

  return (
    <View
      pointerEvents="box-none"
      style={[
        styles.toastLayer,
        {
          top: insets.top + 8,
          paddingHorizontal: width < 360 ? 12 : 16,
        },
      ]}
    >
      <Animated.View
        {...pan.panHandlers}
        accessibilityLiveRegion={toast.tone === 'error' ? 'assertive' : 'polite'}
        style={[
          styles.toast,
          {
            opacity: progress,
            transform: [
              {
                translateY: Animated.add(
                  progress.interpolate({ inputRange: [0, 1], outputRange: [-24, 0] }),
                  drag,
                ),
              },
            ],
          },
        ]}
      >
        <View style={styles.toastIcon}>
          <Feather name={tone.icon} size={18} color={colors.sand} />
        </View>
        <Pressable
          accessible={false}
          onPressIn={() => setPaused(true)}
          onPressOut={() => setPaused(false)}
          style={styles.toastCopy}
        >
          <Text style={styles.toastTitle}>{titleCase(toast.title)}</Text>
          {toast.message ? <Text style={styles.toastMessage}>{toast.message}</Text> : null}
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Dismiss notification"
          onPress={close}
          hitSlop={8}
          style={styles.toastClose}
        >
          <Feather name="x" size={17} color={colors.sand} />
        </Pressable>
      </Animated.View>
    </View>
  );
}

function Dialog({
  dialog,
  reduced,
  onClosed,
}: {
  dialog: FeedbackDialog;
  reduced: boolean;
  onClosed: (callback?: () => void) => void;
}) {
  const { width, height } = useWindowDimensions();
  const [progress] = useState(() => new Animated.Value(0));
  const [visible, setVisible] = useState(true);
  const closing = useRef(false);
  const pending = useRef<(() => void) | undefined>(undefined);
  const finished = useRef(false);
  const fallbackTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const compact = width < 360;
  const tone = TONES[dialog.tone];

  const finish = useCallback(() => {
    if (finished.current) return;
    finished.current = true;
    if (fallbackTimer.current) clearTimeout(fallbackTimer.current);
    onClosed(pending.current);
  }, [onClosed]);

  useEffect(() => {
    Keyboard.dismiss();
    Animated.timing(progress, {
      toValue: 1,
      duration: reduced ? 0 : 220,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
  }, [progress, reduced]);

  useEffect(() => {
    return () => {
      if (fallbackTimer.current) clearTimeout(fallbackTimer.current);
    };
  }, []);

  const close = (callback?: () => void) => {
    if (closing.current) return;
    closing.current = true;
    pending.current = callback;
    Animated.timing(progress, {
      toValue: 0,
      duration: reduced ? 0 : 150,
      easing: Easing.in(Easing.quad),
      useNativeDriver: true,
    }).start(() => {
      setVisible(false);
      if (Platform.OS === 'ios') {
        // Wait until iOS has dismissed this modal before opening a picker or another screen.
        fallbackTimer.current = setTimeout(finish, 450);
      } else {
        finish();
      }
    });
  };

  const press = (index: number) => {
    const button = dialog.buttons[index];
    close(() => {
      button?.onPress?.();
    });
  };

  const dismiss = () => {
    if (dialog.options?.cancelable === false) return;
    const cancelIndex = dialog.buttons.findIndex((button) => button.style === 'cancel');
    if (cancelIndex >= 0) {
      press(cancelIndex);
      return;
    }
    if (dialog.buttons.length === 1) {
      press(0);
      return;
    }
    close(() => dialog.options?.onDismiss?.());
  };

  const indexed = dialog.buttons.map((button, index) => ({ button, index }));
  const ordered = [
    ...indexed.filter(({ button }) => button.style !== 'cancel' && button.style !== 'destructive'),
    ...indexed.filter(({ button }) => button.style === 'destructive'),
    ...indexed.filter(({ button }) => button.style === 'cancel'),
  ];

  const icon: IconName =
    dialog.title.toLowerCase() === 'add document'
      ? 'file-plus'
      : dialog.title.toLowerCase().startsWith('discard')
        ? 'edit-3'
        : tone.icon;

  return (
    <Modal
      visible={visible}
      transparent
      animationType="none"
      statusBarTranslucent
      navigationBarTranslucent
      presentationStyle="overFullScreen"
      onRequestClose={dismiss}
      onDismiss={finish}
    >
      <View style={styles.dialogRoot} accessibilityViewIsModal>
        <Animated.View style={[styles.backdrop, { opacity: progress }]}>
          <Pressable
            style={styles.fill}
            onPress={dismiss}
            accessible={false}
            importantForAccessibility="no"
          />
        </Animated.View>

        <Animated.View
          style={[
            styles.dialog,
            {
              maxHeight: height - 48,
              paddingHorizontal: compact ? 18 : 24,
              opacity: progress,
              transform: [
                {
                  scale: progress.interpolate({ inputRange: [0, 1], outputRange: [0.95, 1] }),
                },
                {
                  translateY: progress.interpolate({
                    inputRange: [0, 1],
                    outputRange: [12, 0],
                  }),
                },
              ],
            },
          ]}
        >
          <ScrollView
            bounces={false}
            showsVerticalScrollIndicator={false}
            contentContainerStyle={styles.dialogContent}
          >
            <View style={styles.accent} />
            <View
              style={[
                styles.medallion,
                { backgroundColor: tone.background, borderColor: tone.border },
              ]}
            >
              <Feather name={icon} size={21} color={tone.color} />
            </View>
            <Text style={styles.dialogEyebrow}>GODWIT</Text>
            <Text
              accessibilityRole="header"
              style={[styles.dialogTitle, compact && styles.dialogTitleCompact]}
            >
              {titleCase(dialog.title)}
            </Text>
            {dialog.message ? <Text style={styles.dialogMessage}>{dialog.message}</Text> : null}

            <View style={styles.divider} />
            <View style={styles.actions}>
              {ordered.map(({ button, index }) => {
                const cancel = button.style === 'cancel';
                const destructive = button.style === 'destructive';
                const label = button.text || 'OK';
                return (
                  <Pressable
                    key={`${label}-${index}`}
                    accessibilityRole="button"
                    accessibilityLabel={label}
                    onPress={() => press(index)}
                    style={({ pressed }) => [styles.actionPressable, pressed && styles.pressed]}
                  >
                    <View
                      style={[
                        styles.action,
                        cancel && styles.actionCancel,
                        destructive && styles.actionDestructive,
                      ]}
                    >
                      <Text
                        style={[
                          styles.actionLabel,
                          cancel && styles.actionCancelLabel,
                          destructive && styles.actionDestructiveLabel,
                        ]}
                      >
                        {titleCase(label)}
                      </Text>
                    </View>
                  </Pressable>
                );
              })}
            </View>
          </ScrollView>
        </Animated.View>
      </View>
    </Modal>
  );
}

export function GodwitFeedbackHost() {
  const { toast, dialogs } = useSyncExternalStore(
    subscribeFeedback,
    getFeedbackState,
    getFeedbackState,
  );
  const reduced = useReducedMotion();
  const dialog = dialogs[0];

  useEffect(() => registerFeedbackHost(), []);

  const dialogId = dialog?.id;
  const onClosed = useCallback(
    (callback?: () => void) => {
      if (dialogId !== undefined) removeDialog(dialogId);
      callback?.();
    },
    [dialogId],
  );

  const toastNode = toast ? <Toast key={toast.id} toast={toast} reduced={reduced} /> : null;

  return (
    <>
      {toastNode}
      {dialog ? (
        <Dialog key={dialog.id} dialog={dialog} reduced={reduced} onClosed={onClosed} />
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  fill: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
  },
  toastLayer: {
    position: 'absolute',
    left: 0,
    right: 0,
    alignItems: 'center',
    zIndex: 1000,
    elevation: 30,
  },
  toast: {
    width: '100%',
    maxWidth: 480,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingLeft: 14,
    paddingRight: 6,
    paddingVertical: 12,
    borderRadius: 20,
    backgroundColor: colors.forest,
    borderWidth: 1,
    borderColor: '#46523B',
    shadowColor: '#10180C',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.22,
    shadowRadius: 22,
    elevation: 12,
  },
  toastIcon: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#2B3B23',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#657052',
  },
  toastCopy: {
    flex: 1,
    gap: 3,
  },
  toastTitle: {
    fontFamily: fontFamily.cormorant.medium,
    fontSize: 21,
    lineHeight: 24,
    color: colors.primaryForeground,
  },
  toastMessage: {
    fontFamily: fontFamily.manrope.regular,
    fontSize: 12,
    lineHeight: 18,
    color: colors.sand,
  },
  toastClose: {
    width: 40,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dialogRoot: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 22,
  },
  backdrop: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: 'rgba(27, 41, 21, 0.54)',
  },
  dialog: {
    width: '100%',
    maxWidth: 380,
    borderRadius: 24,
    backgroundColor: '#FAF9F6',
    borderWidth: 1,
    borderColor: '#DDD6C7',
    shadowColor: colors.forest,
    shadowOffset: { width: 0, height: 16 },
    shadowOpacity: 0.24,
    shadowRadius: 32,
    elevation: 16,
  },
  dialogContent: {
    alignItems: 'center',
    paddingTop: 18,
    paddingBottom: 22,
  },
  accent: {
    width: 34,
    height: 3,
    borderRadius: 999,
    backgroundColor: colors.sand,
    marginBottom: 18,
  },
  medallion: {
    width: 52,
    height: 52,
    borderRadius: 26,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 14,
  },
  dialogEyebrow: {
    fontFamily: fontFamily.manrope.semibold,
    fontSize: 10,
    letterSpacing: 1.8,
    color: colors.muted,
    marginBottom: 6,
  },
  dialogTitle: {
    fontFamily: fontFamily.cormorant.medium,
    fontSize: 29,
    lineHeight: 33,
    color: colors.forest,
    textAlign: 'center',
  },
  dialogTitleCompact: {
    fontSize: 25,
    lineHeight: 29,
  },
  dialogMessage: {
    marginTop: 8,
    fontFamily: fontFamily.manrope.regular,
    fontSize: 14,
    lineHeight: 21,
    color: colors.muted,
    textAlign: 'center',
  },
  divider: {
    width: '100%',
    height: StyleSheet.hairlineWidth,
    backgroundColor: '#E1DCD2',
    marginTop: 20,
    marginBottom: 16,
  },
  actions: {
    width: '100%',
    gap: 10,
  },
  actionPressable: {
    width: '100%',
  },
  action: {
    minHeight: 50,
    borderRadius: 999,
    backgroundColor: colors.forest,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 18,
    paddingVertical: 12,
  },
  actionCancel: {
    backgroundColor: '#F1EDE4',
    borderWidth: 1,
    borderColor: colors.border,
  },
  actionDestructive: {
    backgroundColor: '#FBF5F4',
    borderWidth: 1,
    borderColor: '#E6CECB',
  },
  actionLabel: {
    fontFamily: fontFamily.manrope.semibold,
    fontSize: 14,
    lineHeight: 19,
    color: colors.sand,
    textAlign: 'center',
  },
  actionCancelLabel: {
    color: colors.forest,
  },
  actionDestructiveLabel: {
    color: '#9A2E2A',
  },
  pressed: {
    opacity: 0.82,
  },
});
