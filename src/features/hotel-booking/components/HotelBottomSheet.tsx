import Feather from '@expo/vector-icons/Feather';
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  Animated,
  Easing,
  KeyboardAvoidingView,
  Modal,
  PanResponder,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { colors } from '@/ui/tokens/colors';
import { fontFamily } from '@/ui/tokens/typography';

type HotelBottomSheetProps = {
  visible: boolean;
  title: string;
  subtitle?: string;
  onClose: () => void;
  /** Maximum sheet height as a fraction of window height (default 0.82). */
  maxHeightRatio?: number;
  /** Enable KeyboardAvoidingView when sheet contains text inputs. */
  avoidKeyboard?: boolean;
  children: ReactNode;
  footer?: ReactNode;
};

const DISMISS_DRAG_THRESHOLD = 72;

/**
 * Edge-to-edge bottom slide card for hotel booking flows.
 * - Uses transparent Modal with statusBarTranslucent + navigationBarTranslucent
 *   so the dimmed scrim and white sheet sit flush to the bottom edge on both
 *   iOS and Android (no gap above the home indicator or Godwit footer).
 * - Fades the backdrop independently while sliding the card up from y=0.
 * - Supports swipe-down on the grabber/header, backdrop tap, and hardware back.
 */
export function HotelBottomSheet({
  visible,
  title,
  subtitle,
  onClose,
  maxHeightRatio = 0.82,
  avoidKeyboard = false,
  children,
  footer,
}: HotelBottomSheetProps) {
  const { height } = useWindowDimensions();
  const insets = useSafeAreaInsets();

  const [backdropOpacity] = useState(() => new Animated.Value(0));
  const [translateY] = useState(() => new Animated.Value(400));

  const animateClose = useCallback(() => {
    backdropOpacity.stopAnimation();
    translateY.stopAnimation();
    Animated.parallel([
      Animated.timing(backdropOpacity, {
        toValue: 0,
        duration: 160,
        easing: Easing.out(Easing.quad),
        useNativeDriver: true,
      }),
      Animated.timing(translateY, {
        toValue: Math.max(height * 0.65, 360),
        duration: 190,
        easing: Easing.in(Easing.cubic),
        useNativeDriver: true,
      }),
    ]).start(({ finished }) => {
      if (finished) {
        onClose();
      }
    });
  }, [backdropOpacity, height, onClose, translateY]);

  useEffect(() => {
    if (!visible) return;
    translateY.setValue(Math.max(height * 0.55, 320));
    backdropOpacity.setValue(0);

    Animated.parallel([
      Animated.timing(backdropOpacity, {
        toValue: 1,
        duration: 210,
        easing: Easing.out(Easing.quad),
        useNativeDriver: true,
      }),
      Animated.spring(translateY, {
        toValue: 0,
        damping: 26,
        stiffness: 260,
        mass: 0.9,
        useNativeDriver: true,
      }),
    ]).start();
  }, [backdropOpacity, height, translateY, visible]);

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => false,
        onMoveShouldSetPanResponder: (_, gesture) =>
          gesture.dy > 6 && Math.abs(gesture.dy) > Math.abs(gesture.dx),
        onPanResponderMove: (_, gesture) => {
          if (gesture.dy > 0) {
            translateY.setValue(gesture.dy);
          }
        },
        onPanResponderRelease: (_, gesture) => {
          if (gesture.dy > DISMISS_DRAG_THRESHOLD || gesture.vy > 1.1) {
            animateClose();
          } else {
            Animated.spring(translateY, {
              toValue: 0,
              damping: 24,
              stiffness: 280,
              useNativeDriver: true,
            }).start();
          }
        },
        onPanResponderTerminate: () => {
          Animated.spring(translateY, {
            toValue: 0,
            damping: 24,
            stiffness: 280,
            useNativeDriver: true,
          }).start();
        },
      }),
    [animateClose, translateY],
  );

  if (!visible) return null;

  const bottomPadding = Math.max(insets.bottom, 16) + 8;
  const maxSheetHeight = Math.round(height * maxHeightRatio);

  const sheetCard = (
    <Animated.View
      style={[
        styles.sheet,
        {
          maxHeight: maxSheetHeight,
          paddingBottom: bottomPadding,
          transform: [{ translateY }],
        },
      ]}
    >
      <View {...panResponder.panHandlers} style={styles.dragArea}>
        <View style={styles.handle} />
        <View style={styles.header}>
          <View style={styles.titleCol}>
            <Text style={styles.title} numberOfLines={1}>
              {title}
            </Text>
            {subtitle ? (
              <Text style={styles.subtitle} numberOfLines={1}>
                {subtitle}
              </Text>
            ) : null}
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Close ${title}`}
            hitSlop={10}
            onPress={animateClose}
            style={({ pressed }) => [styles.closeBtn, pressed && styles.closeBtnPressed]}
          >
            <Feather name="x" size={18} color={colors.forest} />
          </Pressable>
        </View>
      </View>

      <View style={styles.body}>{children}</View>

      {footer ? <View style={styles.footer}>{footer}</View> : null}
    </Animated.View>
  );

  return (
    <Modal
      visible={visible}
      transparent
      statusBarTranslucent
      navigationBarTranslucent
      presentationStyle="overFullScreen"
      animationType="none"
      onRequestClose={animateClose}
    >
      <View style={styles.modalRoot} accessibilityViewIsModal>
        <Animated.View style={[styles.scrim, { opacity: backdropOpacity }]}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Dismiss ${title}`}
            style={StyleSheet.absoluteFill}
            onPress={animateClose}
          />
        </Animated.View>

        {avoidKeyboard ? (
          <KeyboardAvoidingView
            behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
            style={styles.keyboardWrap}
          >
            {sheetCard}
          </KeyboardAvoidingView>
        ) : (
          sheetCard
        )}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  modalRoot: {
    flex: 1,
    justifyContent: 'flex-end',
    alignItems: 'center',
  },
  scrim: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: 'rgba(27, 41, 21, 0.46)',
  },
  keyboardWrap: {
    width: '100%',
    alignItems: 'center',
    justifyContent: 'flex-end',
  },
  sheet: {
    width: '100%',
    maxWidth: 560,
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: 20,
    paddingTop: 10,
    shadowColor: '#1B2915',
    shadowOffset: { width: 0, height: -6 },
    shadowOpacity: 0.14,
    shadowRadius: 18,
    elevation: 16,
  },
  dragArea: {
    paddingBottom: 6,
  },
  handle: {
    width: 38,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.border,
    alignSelf: 'center',
    marginBottom: 14,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    marginBottom: 8,
  },
  titleCol: {
    flex: 1,
    gap: 2,
  },
  title: {
    fontFamily: fontFamily.cormorant.medium,
    fontSize: 26,
    lineHeight: 30,
    color: colors.forest,
  },
  subtitle: {
    fontFamily: fontFamily.manrope.regular,
    fontSize: 12,
    color: colors.muted,
  },
  closeBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: colors.card,
    alignItems: 'center',
    justifyContent: 'center',
  },
  closeBtnPressed: {
    opacity: 0.72,
  },
  body: {
    flexShrink: 1,
  },
  footer: {
    paddingTop: 14,
    marginTop: 6,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
});
