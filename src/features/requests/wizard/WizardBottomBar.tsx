import Feather from '@expo/vector-icons/Feather';
import {
  ActivityIndicator,
  Keyboard,
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { colors } from '@/ui/tokens/colors';
import { fontFamily } from '@/ui/tokens/typography';

type WizardBottomBarProps = {
  summaryPrimary: string;
  summarySecondary?: string;
  ctaLabel: string;
  ctaDisabled?: boolean;
  loading?: boolean;
  /** True while the system keyboard is open — hides the 1-line summary and trims safe-area padding. */
  keyboardVisible?: boolean;
  /** @deprecated HomeTabBar is suppressed inside the wizard. */
  clearTabBar?: boolean;
  onPressSummary: () => void;
  onPressCta: () => void;
};

/**
 * Fixed wizard footer docked cleanly at the bottom of the screen (and directly above the keyboard).
 * - Keyboard closed: 1-line tappable summary (opens SummarySheet) + primary Continue / Send CTA.
 * - Keyboard open: hides the 1-line summary and safe-area gap so only the CTA sits above the keyboard.
 */
export function WizardBottomBar({
  summaryPrimary,
  summarySecondary,
  ctaLabel,
  ctaDisabled,
  loading,
  keyboardVisible = false,
  onPressSummary,
  onPressCta,
}: WizardBottomBarProps) {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const isCompact = width < 360;

  const oneLineSummary = [summaryPrimary || 'Add stay details', summarySecondary]
    .filter(Boolean)
    .join(' · ');

  // When keyboard is closed, clear iPhone home indicator / Android gesture pill & 3-button nav cleanly.
  // When keyboard is open, drop the bottom safe-area inset so there is no gap above the keyboard.
  const bottomPad = keyboardVisible ? 10 : Math.max(insets.bottom, 12);

  return (
    <View
      style={[
        styles.footer,
        {
          paddingBottom: bottomPad,
          paddingTop: keyboardVisible ? 10 : 10,
          paddingHorizontal: isCompact ? 12 : 16,
        },
      ]}
    >
      <View style={styles.inner}>
        {!keyboardVisible ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Request summary: ${oneLineSummary}. Tap to view full preview`}
            onPress={() => {
              Keyboard.dismiss();
              onPressSummary();
            }}
            style={({ pressed }) => [styles.summaryRow, pressed && styles.pressed]}
          >
            <Text style={styles.summaryLine} numberOfLines={1} ellipsizeMode="tail">
              {oneLineSummary}
            </Text>
            <View style={styles.chevronBadge}>
              <Feather name="chevron-up" size={16} color={colors.forest} />
            </View>
          </Pressable>
        ) : null}

        <Pressable
          accessibilityRole="button"
          accessibilityLabel={ctaLabel}
          disabled={ctaDisabled || loading}
          onPress={() => {
            Keyboard.dismiss();
            onPressCta();
          }}
          style={({ pressed }) => [
            styles.ctaPressable,
            pressed && !(ctaDisabled || loading) && styles.pressed,
          ]}
        >
          <View
            style={[
              styles.cta,
              isCompact && styles.ctaCompact,
              (ctaDisabled || loading) && styles.ctaDisabled,
            ]}
          >
            {loading ? (
              <ActivityIndicator size="small" color={colors.sand} />
            ) : (
              <Text style={styles.ctaLabel} numberOfLines={1}>
                {ctaLabel}
              </Text>
            )}
          </View>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  footer: {
    width: '100%',
    backgroundColor: '#FFFFFF',
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
    shadowColor: '#1B2915',
    shadowOffset: { width: 0, height: -4 },
    shadowOpacity: 0.06,
    shadowRadius: 12,
    elevation: 8,
  },
  inner: {
    width: '100%',
    maxWidth: 560,
    alignSelf: 'center',
    gap: 10,
  },
  summaryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    minHeight: 34,
    paddingHorizontal: 2,
  },
  summaryLine: {
    flex: 1,
    minWidth: 0,
    fontFamily: fontFamily.manrope.medium,
    fontSize: 13,
    lineHeight: 18,
    color: colors.forest,
  },
  chevronBadge: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: colors.card,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ctaPressable: {
    width: '100%',
  },
  cta: {
    minHeight: 50,
    paddingHorizontal: 22,
    borderRadius: 999,
    backgroundColor: colors.forest,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ctaCompact: {
    minHeight: 46,
  },
  ctaDisabled: {
    opacity: 0.42,
  },
  ctaLabel: {
    fontFamily: fontFamily.manrope.semibold,
    fontSize: 15,
    color: colors.sand,
  },
  pressed: {
    opacity: 0.86,
  },
});
