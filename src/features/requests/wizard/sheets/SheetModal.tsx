/**
 * Full-height / medium bottom sheet shell (Modal + slide + keyboard avoidance).
 * Clamps fillHeight cleanly while keyboard is open so fixed top search bars
 * never clip under the status bar on small iPhones or Android devices,
 * and never double-offsets or exposes underlying screens under Android "resize" mode.
 */
import { useEffect, useState, type ReactNode } from 'react';
import {
  Keyboard,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { colors } from '@/ui/tokens/colors';
import { fontFamily } from '@/ui/tokens/typography';

type SheetModalProps = {
  visible: boolean;
  onClose: () => void;
  title?: string;
  leftAction?: { label: string; onPress: () => void };
  rightAction?: { label: string; onPress: () => void };
  /** fraction of screen height for sheet body (default 0.92) */
  heightRatio?: number;
  /**
   * Lock sheet to heightRatio so scrollable children (calendars, lists)
   * get a real flex height instead of clipping under maxHeight.
   */
  fillHeight?: boolean;
  /** Keep text inputs and suggestions clearly visible above the keyboard (default true). */
  avoidKeyboard?: boolean;
  children: ReactNode;
  footer?: ReactNode;
  contentStyle?: StyleProp<ViewStyle>;
};

export function SheetModal({
  visible,
  onClose,
  title,
  leftAction,
  rightAction,
  heightRatio = 0.92,
  fillHeight = false,
  avoidKeyboard = true,
  children,
  footer,
  contentStyle,
}: SheetModalProps) {
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const [keyboardHeight, setKeyboardHeight] = useState(0);
  const [backdropHeight, setBackdropHeight] = useState(0);
  const [idleBackdropHeight, setIdleBackdropHeight] = useState(0);

  useEffect(() => {
    if (!visible || !avoidKeyboard) return;
    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const showSub = Keyboard.addListener(showEvent, (event) => {
      setKeyboardHeight(event.endCoordinates.height);
    });
    const hideSub = Keyboard.addListener(hideEvent, () => {
      setKeyboardHeight(0);
    });
    return () => {
      showSub.remove();
      hideSub.remove();
      setKeyboardHeight(0);
    };
  }, [avoidKeyboard, visible]);

  const effectiveKeyboard = visible && avoidKeyboard ? keyboardHeight : 0;

  // Detect whether Android already resized the Modal window above the keyboard by comparing
  // the current backdrop height to the height recorded while the keyboard was closed.
  const androidAlreadyResized =
    Platform.OS === 'android' &&
    effectiveKeyboard > 0 &&
    idleBackdropHeight > 0 &&
    backdropHeight > 0 &&
    idleBackdropHeight - backdropHeight >= effectiveKeyboard * 0.5;

  const androidInternalKbPad =
    Platform.OS === 'android' && effectiveKeyboard > 0 && !androidAlreadyResized
      ? effectiveKeyboard
      : 0;

  const containerHeight = backdropHeight > 0 ? backdropHeight : height;
  const maxAvailableHeight = Math.max(
    260,
    containerHeight - (Platform.OS === 'ios' ? effectiveKeyboard : 0) - insets.top - 12,
  );
  const baseFilledHeight = Math.round(
    (idleBackdropHeight > 0 ? idleBackdropHeight : height) * heightRatio,
  );
  const filledHeight = Math.min(baseFilledHeight, maxAvailableHeight);

  // Keep any non-resized Android keyboard offset inside the opaque white sheet itself
  // so underlying wizard footers can never peek through beneath the sheet.
  const bottomPad =
    effectiveKeyboard > 0 ? androidInternalKbPad + 10 : Math.max(insets.bottom, 18) + 8;

  const sheetNode = (
    <View
      style={[
        styles.sheet,
        fillHeight
          ? { height: filledHeight, maxHeight: filledHeight }
          : { maxHeight: filledHeight },
        {
          paddingBottom: bottomPad,
        },
      ]}
    >
      <View style={styles.handle} />
      {(title || leftAction || rightAction) && (
        <View style={styles.header}>
          <View style={styles.headerSide}>
            {leftAction ? (
              <Pressable onPress={leftAction.onPress} hitSlop={8}>
                <Text style={styles.headerAction}>{leftAction.label}</Text>
              </Pressable>
            ) : null}
          </View>
          {title ? (
            <Text style={styles.title} numberOfLines={1}>
              {title}
            </Text>
          ) : (
            <View style={styles.titleSpacer} />
          )}
          <View style={[styles.headerSide, styles.headerSideRight]}>
            {rightAction ? (
              <Pressable onPress={rightAction.onPress} hitSlop={8}>
                <Text style={styles.headerAction}>{rightAction.label}</Text>
              </Pressable>
            ) : null}
          </View>
        </View>
      )}
      <View style={[styles.body, fillHeight && styles.bodyFill, contentStyle]}>{children}</View>
      {footer}
    </View>
  );

  return (
    <Modal
      visible={visible}
      animationType="slide"
      transparent
      statusBarTranslucent
      navigationBarTranslucent
      presentationStyle="overFullScreen"
      onRequestClose={() => {
        Keyboard.dismiss();
        onClose();
      }}
    >
      <View
        style={styles.backdrop}
        accessibilityViewIsModal
        onLayout={(e) => {
          const nextH = e.nativeEvent.layout.height;
          setBackdropHeight(nextH);
          if (effectiveKeyboard === 0 && nextH > 0) {
            setIdleBackdropHeight(nextH);
          }
        }}
      >
        <Pressable
          style={styles.dismissArea}
          onPress={() => {
            Keyboard.dismiss();
            onClose();
          }}
          accessibilityLabel="Dismiss"
        />
        {avoidKeyboard && Platform.OS === 'ios' ? (
          <KeyboardAvoidingView behavior="padding" style={styles.keyboardWrap}>
            {sheetNode}
          </KeyboardAvoidingView>
        ) : (
          <View style={styles.keyboardWrap}>{sheetNode}</View>
        )}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(27, 41, 21, 0.52)',
    justifyContent: 'flex-end',
  },
  dismissArea: {
    flex: 1,
  },
  keyboardWrap: {
    width: '100%',
    justifyContent: 'flex-end',
  },
  sheet: {
    width: '100%',
    maxWidth: 560,
    alignSelf: 'center',
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    overflow: 'hidden',
  },
  handle: {
    alignSelf: 'center',
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.border,
    marginTop: 10,
    marginBottom: 6,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingBottom: 12,
    minHeight: 44,
  },
  headerSide: {
    width: 72,
  },
  headerSideRight: {
    alignItems: 'flex-end',
  },
  headerAction: {
    fontFamily: fontFamily.manrope.medium,
    fontSize: 15,
    color: colors.accent,
  },
  title: {
    flex: 1,
    textAlign: 'center',
    fontFamily: fontFamily.cormorant.regular,
    fontSize: 22,
    color: colors.forest,
  },
  titleSpacer: {
    flex: 1,
  },
  body: {
    flexGrow: 1,
    paddingHorizontal: 16,
  },
  bodyFill: {
    flex: 1,
    minHeight: 0,
  },
});
