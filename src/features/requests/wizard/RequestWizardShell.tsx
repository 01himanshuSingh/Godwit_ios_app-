/**
 * Focused New-request wizard chrome:
 * - Suppresses root AppChromeHeader and HomeTabBar for the entire wizard.
 * - Single compact safe-area header: ✕ close, title, optional Back on steps 2+, step progress bar.
 * - Scrollable form body with keyboard-aware focus scrolling and validation error scrolling.
 * - Fixed bottom footer (1-line summary + Continue) docked cleanly above the keyboard on iOS & Android
 *   without double-offset under Android softwareKeyboardLayoutMode: "resize".
 * - Android hardware back steps backward first; closing with unsaved input prompts "Discard request?".
 */
import Feather from '@expo/vector-icons/Feather';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ComponentRef,
  type ReactNode,
} from 'react';
import {
  BackHandler,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  useSuppressAppHeader,
  useSuppressHomeTabBar,
} from '@/features/home/tabBar/HomeTabBarVisibility';
import { requestFormLayoutForWidth } from '@/features/requests/shared/requestFormLayout';
import { DiscardRequestModal } from '@/features/requests/wizard/sheets/DiscardRequestModal';
import type { WizardTabConfig, WizardTabId } from '@/features/requests/wizard/types';
import { WizardBottomBar } from '@/features/requests/wizard/WizardBottomBar';
import {
  WizardScrollContext,
  type WizardScrollContextValue,
} from '@/features/requests/wizard/WizardScrollContext';
import { colors } from '@/ui/tokens/colors';
import { fontFamily } from '@/ui/tokens/typography';

type RequestWizardShellProps = {
  title: string;
  /** @deprecated Unused — kept optional so existing callers compile. */
  subtitle?: string;
  onBack: () => void;
  /** @deprecated Unused — draft pill removed from UI. */
  draftSaved?: boolean;
  tabs: WizardTabConfig[];
  activeTab: WizardTabId;
  completed: Partial<Record<WizardTabId, boolean>>;
  disabledTabs?: Partial<Record<WizardTabId, boolean>>;
  onChangeTab: (id: WizardTabId) => void;
  summaryPrimary: string;
  summarySecondary?: string;
  ctaLabel: string;
  ctaDisabled?: boolean;
  ctaLoading?: boolean;
  onPressSummary: () => void;
  onPressCta: () => void;
  /** When true, closing the wizard via ✕ or Step-1 back prompts "Discard request?". */
  hasUnsavedChanges?: boolean;
  /** Increment to scroll the form back to the top / first validation error. */
  validationErrorTrigger?: number;
  /** True when a typing modal/sheet (e.g. City or Hotel search) is open — hides summary immediately. */
  inputActive?: boolean;
  /** @deprecated HomeTabBar is suppressed inside the wizard. */
  clearTabBar?: boolean;
  children: ReactNode;
};

export function RequestWizardShell({
  title,
  onBack,
  tabs,
  activeTab,
  completed,
  disabledTabs,
  onChangeTab,
  summaryPrimary,
  summarySecondary,
  ctaLabel,
  ctaDisabled,
  ctaLoading,
  onPressSummary,
  onPressCta,
  hasUnsavedChanges = false,
  validationErrorTrigger = 0,
  inputActive = false,
  children,
}: RequestWizardShellProps) {
  // Focused task mode: hide persistent root header & bottom HomeTabBar on every step.
  useSuppressHomeTabBar(true);
  useSuppressAppHeader(true);

  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const layout = useMemo(() => requestFormLayoutForWidth(width), [width]);
  const isCompact = width < 360;

  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const [keyboardVisible, setKeyboardVisible] = useState(false);
  const [inputFocused, setInputFocused] = useState(false);
  const [discardOpen, setDiscardOpen] = useState(false);

  const activeIndex = Math.max(
    0,
    tabs.findIndex((t) => t.id === activeTab),
  );
  const activeStepLabel = tabs[activeIndex]?.label ?? '';

  useEffect(() => {
    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const showSub = Keyboard.addListener(showEvent, () => {
      setKeyboardVisible(true);
    });
    const hideSub = Keyboard.addListener(hideEvent, () => {
      setKeyboardVisible(false);
      setInputFocused(false);
    });
    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, []);

  const isTyping = keyboardVisible || inputFocused || inputActive;

  // Reset scroll to top cleanly when switching between wizard steps.
  useEffect(() => {
    scrollRef.current?.scrollTo({ y: 0, animated: false });
  }, [activeTab]);

  // When Continue fails validation, bring the user to the top errors cleanly.
  useEffect(() => {
    if (validationErrorTrigger > 0) {
      scrollRef.current?.scrollTo({ y: 0, animated: true });
    }
  }, [validationErrorTrigger]);

  const handleRequestClose = useCallback(() => {
    Keyboard.dismiss();
    if (!hasUnsavedChanges) {
      onBack();
      return;
    }
    setDiscardOpen(true);
  }, [hasUnsavedChanges, onBack]);

  const handleStepBack = useCallback(() => {
    Keyboard.dismiss();
    if (activeIndex > 0) {
      const prevTab = tabs[activeIndex - 1];
      if (prevTab) {
        onChangeTab(prevTab.id);
        return;
      }
    }
    handleRequestClose();
  }, [activeIndex, handleRequestClose, onChangeTab, tabs]);

  // Android hardware back: step backward first, then prompt "Discard request?" on Step 1.
  useEffect(() => {
    if (Platform.OS !== 'android') return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      handleStepBack();
      return true;
    });
    return () => sub.remove();
  }, [handleStepBack]);

  const scrollToY = useCallback((y: number, animated = true) => {
    scrollRef.current?.scrollTo({ y: Math.max(0, y), animated });
  }, []);

  const scrollFocusedInputIntoView = useCallback((targetY?: number) => {
    // Allow keyboard animation / Android window resize to settle before scrolling.
    const delay = Platform.OS === 'ios' ? 90 : 140;
    setTimeout(() => {
      if (typeof targetY === 'number') {
        scrollRef.current?.scrollTo({ y: Math.max(0, targetY - 24), animated: true });
      } else {
        scrollRef.current?.scrollToEnd({ animated: true });
      }
    }, delay);
  }, []);

  const scrollContextValue = useMemo<WizardScrollContextValue>(
    () => ({
      scrollToY,
      scrollFocusedInputIntoView,
      setInputFocused,
    }),
    [scrollFocusedInputIntoView, scrollToY],
  );

  const shellContent = (
    <WizardScrollContext.Provider value={scrollContextValue}>
      {/* Single compact safe-area header: ✕ close, title, Back on steps 2+, step progress */}
      <View
        style={[
          styles.header,
          {
            paddingTop: Math.max(insets.top, 8),
            paddingHorizontal: isCompact ? 12 : 16,
          },
        ]}
      >
        <View style={styles.headerInner}>
          <View style={styles.headerTopRow}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close request"
              onPress={handleRequestClose}
              hitSlop={8}
              style={({ pressed }) => [styles.closeBtn, pressed && styles.pressed]}
            >
              <Feather name="x" size={20} color={colors.forest} />
            </Pressable>

            <Text
              style={[styles.title, isCompact && styles.titleCompact]}
              accessibilityRole="header"
              numberOfLines={1}
            >
              {title}
            </Text>

            {activeIndex > 0 ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Previous step"
                onPress={handleStepBack}
                hitSlop={8}
                style={({ pressed }) => [styles.prevStepBtn, pressed && styles.pressed]}
              >
                <Feather name="chevron-left" size={16} color={colors.muted} />
                <Text style={styles.prevStepLabel}>Back</Text>
              </Pressable>
            ) : (
              <View style={styles.headerRightSpacer} />
            )}
          </View>

          <View style={styles.progressRow}>
            <Text style={styles.stepText} numberOfLines={1}>
              Step {activeIndex + 1} of {tabs.length}
              {activeStepLabel ? ` · ${activeStepLabel}` : ''}
            </Text>

            <View
              style={styles.progressTrack}
              accessibilityRole="progressbar"
              accessibilityValue={{
                min: 1,
                max: tabs.length,
                now: activeIndex + 1,
              }}
            >
              {tabs.map((tab, idx) => {
                const isActive = idx === activeIndex;
                const isReached = idx <= activeIndex || Boolean(completed[tab.id]);
                const isDisabled = Boolean(disabledTabs?.[tab.id]);
                return (
                  <Pressable
                    key={tab.id}
                    accessibilityRole="tab"
                    accessibilityLabel={`Step ${idx + 1}: ${tab.label}`}
                    accessibilityState={{ selected: isActive, disabled: isDisabled }}
                    disabled={isDisabled}
                    hitSlop={{ top: 10, bottom: 10, left: 2, right: 2 }}
                    onPress={() => {
                      Keyboard.dismiss();
                      onChangeTab(tab.id);
                    }}
                    style={styles.segmentTouch}
                  >
                    <View
                      style={[
                        styles.segmentBar,
                        isReached && styles.segmentBarFilled,
                        isActive && styles.segmentBarActive,
                      ]}
                    />
                  </Pressable>
                );
              })}
            </View>
          </View>
        </View>
      </View>

      {/* Scrollable form body */}
      <ScrollView
        ref={scrollRef}
        style={styles.scroll}
        contentContainerStyle={[
          styles.scrollContent,
          {
            paddingHorizontal: isCompact ? 12 : 16,
            paddingBottom: keyboardVisible ? 20 : 28,
          },
        ]}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.innerColumn}>
          <View
            style={[
              styles.card,
              {
                borderRadius: layout.cardRadius,
                paddingHorizontal: layout.cardPadH,
                paddingVertical: layout.cardPadV,
                shadowOpacity: layout.shadowOpacity,
                shadowRadius: layout.shadowRadius,
              },
            ]}
          >
            {children}
          </View>
        </View>
      </ScrollView>

      {/* Fixed footer docked above keyboard & safe area */}
      <WizardBottomBar
        summaryPrimary={summaryPrimary}
        summarySecondary={summarySecondary}
        ctaLabel={ctaLabel}
        ctaDisabled={ctaDisabled}
        loading={ctaLoading}
        keyboardVisible={isTyping}
        onPressSummary={onPressSummary}
        onPressCta={onPressCta}
      />

      <DiscardRequestModal
        visible={discardOpen}
        requestTitle={title}
        summaryHint={summaryPrimary}
        onKeepEditing={() => setDiscardOpen(false)}
        onDiscard={() => {
          setDiscardOpen(false);
          onBack();
        }}
      />
    </WizardScrollContext.Provider>
  );

  // iOS overlays the keyboard over the window, so KeyboardAvoidingView lifts the fixed footer.
  // Android uses softwareKeyboardLayoutMode: "resize" in app.config.js, so the OS already
  // shrinks the root window above the keyboard — using a plain View avoids double-offset.
  if (Platform.OS === 'ios') {
    return (
      <KeyboardAvoidingView style={styles.root} behavior="padding" keyboardVerticalOffset={0}>
        {shellContent}
      </KeyboardAvoidingView>
    );
  }

  return <View style={styles.root}>{shellContent}</View>;
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.background,
  },
  header: {
    backgroundColor: colors.background,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
    paddingBottom: 10,
  },
  headerInner: {
    width: '100%',
    maxWidth: 560,
    alignSelf: 'center',
    gap: 6,
  },
  headerTopRow: {
    minHeight: 42,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  closeBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: colors.card,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    flex: 1,
    minWidth: 0,
    fontFamily: fontFamily.cormorant.medium,
    fontSize: 24,
    lineHeight: 28,
    color: colors.forest,
  },
  titleCompact: {
    fontSize: 21,
    lineHeight: 25,
  },
  prevStepBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    paddingHorizontal: 8,
    paddingVertical: 6,
    borderRadius: 999,
  },
  prevStepLabel: {
    fontFamily: fontFamily.manrope.medium,
    fontSize: 13,
    color: colors.muted,
  },
  headerRightSpacer: {
    width: 36,
  },
  progressRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  stepText: {
    fontFamily: fontFamily.manrope.semibold,
    fontSize: 12,
    lineHeight: 16,
    color: colors.muted,
    flexShrink: 1,
  },
  progressTrack: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    width: 112,
  },
  segmentTouch: {
    flex: 1,
    paddingVertical: 4,
  },
  segmentBar: {
    height: 4,
    borderRadius: 999,
    backgroundColor: colors.border,
  },
  segmentBarFilled: {
    backgroundColor: '#7D8B74',
  },
  segmentBarActive: {
    backgroundColor: colors.forest,
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    paddingTop: 14,
    flexGrow: 1,
  },
  innerColumn: {
    width: '100%',
    maxWidth: 560,
    alignSelf: 'center',
  },
  card: {
    backgroundColor: '#FFFFFF',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    shadowColor: '#1B2915',
    shadowOffset: { width: 0, height: 4 },
    elevation: 2,
  },
  pressed: {
    opacity: 0.75,
  },
});
