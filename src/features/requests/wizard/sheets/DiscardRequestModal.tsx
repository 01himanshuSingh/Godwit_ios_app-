/**
 * Godwit-branded luxury confirmation modal for discarding an unsaved request wizard.
 * Replaces generic OS Alert.alert with a calm editorial ivory/forest/sand card.
 */
import Feather from '@expo/vector-icons/Feather';
import { useEffect, useState } from 'react';
import {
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

type DiscardRequestModalProps = {
  visible: boolean;
  /** e.g. "Hotel request" */
  requestTitle?: string;
  /** Optional entered detail chip (e.g. "Miami · 2 nights") */
  summaryHint?: string;
  onKeepEditing: () => void;
  onDiscard: () => void;
};

const GENERIC_HINTS = new Set(['', 'add stay details', 'add trip details', 'add details']);

export function DiscardRequestModal({
  visible,
  requestTitle,
  summaryHint,
  onKeepEditing,
  onDiscard,
}: DiscardRequestModalProps) {
  const { width } = useWindowDimensions();
  const isCompact = width < 360;

  const [mounted, setMounted] = useState(visible);
  const [prevVisible, setPrevVisible] = useState(visible);
  const [progress] = useState(() => new Animated.Value(visible ? 1 : 0));

  if (visible !== prevVisible) {
    setPrevVisible(visible);
    if (visible) {
      setMounted(true);
    }
  }

  useEffect(() => {
    if (visible) {
      progress.setValue(0);
      Animated.timing(progress, {
        toValue: 1,
        duration: 220,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }).start();
    } else if (mounted) {
      Animated.timing(progress, {
        toValue: 0,
        duration: 160,
        easing: Easing.in(Easing.quad),
        useNativeDriver: true,
      }).start(({ finished }) => {
        if (finished) setMounted(false);
      });
    }
  }, [mounted, progress, visible]);

  if (!mounted) {
    return null;
  }

  const trimmedHint = summaryHint?.trim() ?? '';
  const showHint = trimmedHint.length > 0 && !GENERIC_HINTS.has(trimmedHint.toLowerCase());

  const cardScale = progress.interpolate({
    inputRange: [0, 1],
    outputRange: [0.94, 1],
  });
  const cardTranslateY = progress.interpolate({
    inputRange: [0, 1],
    outputRange: [14, 0],
  });

  return (
    <Modal
      visible={mounted}
      transparent
      animationType="none"
      statusBarTranslucent
      navigationBarTranslucent
      presentationStyle="overFullScreen"
      onRequestClose={onKeepEditing}
    >
      <View style={styles.root} accessibilityViewIsModal>
        <Animated.View style={[styles.backdrop, { opacity: progress }]}>
          <Pressable
            style={styles.backdropFill}
            onPress={onKeepEditing}
            accessibilityLabel="Keep editing request"
          />
        </Animated.View>

        <Animated.View
          style={[
            styles.card,
            isCompact && styles.cardCompact,
            {
              opacity: progress,
              transform: [{ scale: cardScale }, { translateY: cardTranslateY }],
            },
          ]}
        >
          <View style={styles.topAccentBar} />

          <View style={styles.medallion}>
            <Feather name="edit-3" size={20} color={colors.forest} />
          </View>

          <Text style={styles.eyebrow}>
            {requestTitle ? requestTitle.toUpperCase() : 'UNSAVED REQUEST'}
          </Text>

          <Text style={[styles.title, isCompact && styles.titleCompact]}>
            Discard This Request?
          </Text>

          <Text style={styles.body}>
            The details you’ve entered won’t be saved if you leave now.
          </Text>

          {showHint ? (
            <View style={styles.hintPill}>
              <Feather name="compass" size={13} color={colors.accent} />
              <Text style={styles.hintText} numberOfLines={1} ellipsizeMode="tail">
                {trimmedHint}
              </Text>
            </View>
          ) : null}

          <View style={styles.divider} />

          <View style={styles.actions}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Keep editing"
              onPress={onKeepEditing}
              style={({ pressed }) => [styles.primaryBtn, pressed && styles.primaryPressed]}
            >
              <Text style={styles.primaryLabel}>Keep editing</Text>
            </Pressable>

            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Discard request"
              onPress={onDiscard}
              style={({ pressed }) => [styles.discardBtn, pressed && styles.discardPressed]}
            >
              <Text style={styles.discardLabel}>Discard request</Text>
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
  backdrop: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: 'rgba(27, 41, 21, 0.54)',
  },
  backdropFill: {
    flex: 1,
  },
  card: {
    width: '100%',
    maxWidth: 360,
    borderRadius: 24,
    backgroundColor: '#FAF9F6',
    borderWidth: 1,
    borderColor: '#DDD6C7',
    paddingHorizontal: 24,
    paddingTop: 18,
    paddingBottom: 22,
    alignItems: 'center',
    shadowColor: '#1B2915',
    shadowOffset: { width: 0, height: 16 },
    shadowOpacity: 0.24,
    shadowRadius: 32,
    elevation: 16,
  },
  cardCompact: {
    paddingHorizontal: 18,
    paddingTop: 16,
    paddingBottom: 18,
    borderRadius: 20,
  },
  topAccentBar: {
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
    backgroundColor: '#F1EDE4',
    borderWidth: 1,
    borderColor: colors.sand,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 14,
  },
  eyebrow: {
    fontFamily: fontFamily.manrope.semibold,
    fontSize: 10,
    letterSpacing: 1.8,
    color: colors.muted,
    marginBottom: 6,
    textAlign: 'center',
  },
  title: {
    fontFamily: fontFamily.cormorant.medium,
    fontSize: 29,
    lineHeight: 33,
    color: colors.forest,
    textAlign: 'center',
    marginBottom: 8,
  },
  titleCompact: {
    fontSize: 25,
    lineHeight: 29,
  },
  body: {
    fontFamily: fontFamily.manrope.regular,
    fontSize: 14,
    lineHeight: 21,
    color: colors.muted,
    textAlign: 'center',
    paddingHorizontal: 4,
  },
  hintPill: {
    marginTop: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    maxWidth: '100%',
    backgroundColor: '#F1EDE4',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.sand,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  hintText: {
    flexShrink: 1,
    fontFamily: fontFamily.manrope.medium,
    fontSize: 12,
    lineHeight: 16,
    color: colors.forest,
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
  primaryBtn: {
    width: '100%',
    minHeight: 50,
    borderRadius: 999,
    backgroundColor: colors.forest,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 20,
  },
  primaryPressed: {
    opacity: 0.88,
    transform: [{ scale: 0.99 }],
  },
  primaryLabel: {
    fontFamily: fontFamily.manrope.semibold,
    fontSize: 15,
    color: colors.sand,
    letterSpacing: 0.2,
  },
  discardBtn: {
    width: '100%',
    minHeight: 48,
    borderRadius: 999,
    backgroundColor: '#FBF5F4',
    borderWidth: 1,
    borderColor: '#E6CECB',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 20,
  },
  discardPressed: {
    backgroundColor: '#F6E8E6',
    transform: [{ scale: 0.99 }],
  },
  discardLabel: {
    fontFamily: fontFamily.manrope.semibold,
    fontSize: 14,
    color: '#9A2E2A',
    letterSpacing: 0.15,
  },
});
