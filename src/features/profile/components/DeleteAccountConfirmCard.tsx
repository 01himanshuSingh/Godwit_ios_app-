/**
 * Modal confirm dialog for Profile → Delete Account.
 * Pops over the screen; Sign Out stays separate and does not use this dialog.
 */
import Feather from '@expo/vector-icons/Feather';
import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  Easing,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';

import { colors } from '@/ui/tokens/colors';
import { fontFamily } from '@/ui/tokens/typography';

type DeleteAccountConfirmCardProps = {
  visible: boolean;
  deleting?: boolean;
  onCancel: () => void;
  onConfirm: () => void;
};

export function DeleteAccountConfirmCard({
  visible,
  deleting = false,
  onCancel,
  onConfirm,
}: DeleteAccountConfirmCardProps) {
  const { width, height } = useWindowDimensions();
  const compact = width < 360;
  const [progress] = useState(() => new Animated.Value(0));

  useEffect(() => {
    Animated.timing(progress, {
      toValue: visible ? 1 : 0,
      duration: visible ? 220 : 150,
      easing: visible ? Easing.out(Easing.cubic) : Easing.in(Easing.quad),
      useNativeDriver: true,
    }).start();
  }, [progress, visible]);

  const dismiss = () => {
    if (deleting) return;
    onCancel();
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="none"
      statusBarTranslucent
      presentationStyle="overFullScreen"
      onRequestClose={dismiss}
    >
      <View style={styles.root} accessibilityViewIsModal>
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
              maxWidth: Math.min(width - 44, 420),
              maxHeight: height - 48,
              paddingHorizontal: compact ? 18 : 24,
              opacity: progress,
              transform: [
                {
                  scale: progress.interpolate({ inputRange: [0, 1], outputRange: [0.95, 1] }),
                },
                {
                  translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [12, 0] }),
                },
              ],
            },
          ]}
        >
          <View style={styles.iconOrb}>
            <Feather name="slash" size={18} color={colors.sand} />
          </View>
          <Text style={styles.eyebrow}>GODWIT</Text>
          <Text style={[styles.title, compact && styles.titleCompact]} accessibilityRole="header">
            Delete Account?
          </Text>
          <Text style={styles.body}>
            Do you want to delete permanently? App access will close and this email cannot sign in
            or sign up again. Godwit keeps your travel records.
          </Text>

          <View style={styles.actions}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Keep account"
              disabled={deleting}
              onPress={dismiss}
              style={styles.actionPressable}
            >
              <View style={[styles.keepButton, deleting && styles.disabled]}>
                <Text style={styles.keepLabel}>Keep Account</Text>
              </View>
            </Pressable>

            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Delete account permanently"
              accessibilityState={{ disabled: deleting, busy: deleting }}
              disabled={deleting}
              onPress={onConfirm}
              style={styles.actionPressable}
            >
              <View style={[styles.deleteButton, deleting && styles.disabled]}>
                {deleting ? (
                  <ActivityIndicator color={colors.sand} />
                ) : (
                  <Text style={styles.deleteLabel}>Delete Permanently</Text>
                )}
              </View>
            </Pressable>
          </View>
        </Animated.View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 22,
  },
  fill: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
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
    borderRadius: 24,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    backgroundColor: colors.card,
    paddingTop: 22,
    paddingBottom: 18,
    alignItems: 'center',
    shadowColor: '#10180C',
    shadowOffset: { width: 0, height: 12 },
    shadowOpacity: 0.18,
    shadowRadius: 24,
    elevation: 16,
  },
  iconOrb: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.forest,
    marginBottom: 10,
  },
  eyebrow: {
    fontFamily: fontFamily.manrope.semibold,
    fontSize: 10,
    lineHeight: 13,
    letterSpacing: 1.2,
    color: colors.muted,
    marginBottom: 6,
  },
  title: {
    fontFamily: fontFamily.cormorant.medium,
    fontSize: 28,
    lineHeight: 32,
    color: colors.forest,
    textAlign: 'center',
  },
  titleCompact: {
    fontSize: 24,
    lineHeight: 28,
  },
  body: {
    marginTop: 8,
    fontFamily: fontFamily.manrope.regular,
    fontSize: 13,
    lineHeight: 19,
    color: colors.muted,
    textAlign: 'center',
  },
  actions: {
    width: '100%',
    marginTop: 18,
    gap: 10,
  },
  actionPressable: {
    width: '100%',
  },
  keepButton: {
    minHeight: 48,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.forest,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
  },
  keepLabel: {
    fontFamily: fontFamily.manrope.medium,
    fontSize: 14,
    lineHeight: 18,
    color: colors.forest,
  },
  deleteButton: {
    minHeight: 48,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: '#8B3A3A',
    backgroundColor: colors.forest,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
  },
  deleteLabel: {
    fontFamily: fontFamily.manrope.medium,
    fontSize: 14,
    lineHeight: 18,
    color: colors.sand,
  },
  disabled: {
    opacity: 0.55,
  },
});
