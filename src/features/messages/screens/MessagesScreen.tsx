/**
 * Messages tab — static concierge thread UI built from modular message components.
 * Ready to connect to live Firestore messaging later without changing the layout.
 */
import { useEffect, useRef, useState, type ComponentRef } from 'react';
import {
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { APP_HEADER_HEIGHT } from '@/features/home/components/HomeHeader';
import { useHomeTabBarScrollProps } from '@/features/home/tabBar/HomeTabBarVisibility';
import { MessageComposerBar } from '@/features/messages/components/MessageComposerBar';
import { MessageThreadCard } from '@/features/messages/components/MessageThreadCard';
import { STATIC_CONCIERGE_MESSAGES } from '@/features/messages/data/staticMessages';
import { colors } from '@/ui/tokens/colors';
import { fontFamily } from '@/ui/tokens/typography';

export function MessagesScreen() {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const tabBarScroll = useHomeTabBarScrollProps();
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);

  const [draft, setDraft] = useState('');
  const [keyboardOpen, setKeyboardOpen] = useState(false);

  const compact = width < 360;
  const pagePad = compact ? 12 : width >= 768 ? 32 : 16;
  const headerTop = compact ? 10 : width >= 768 ? 20 : 14;

  useEffect(() => {
    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const showSub = Keyboard.addListener(showEvent, () => {
      setKeyboardOpen(true);
      setTimeout(() => {
        scrollRef.current?.scrollToEnd({ animated: true });
      }, 90);
    });
    const hideSub = Keyboard.addListener(hideEvent, () => {
      setKeyboardOpen(false);
    });
    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, []);

  const handleStaticSend = () => {
    if (!draft.trim()) {
      Keyboard.dismiss();
      return;
    }
    setDraft('');
    Keyboard.dismiss();
  };

  const content = (
    <>
      <ScrollView
        ref={scrollRef}
        style={styles.scroll}
        contentContainerStyle={[
          styles.scrollContent,
          {
            paddingHorizontal: pagePad,
            paddingTop: headerTop,
          },
        ]}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'}
        showsVerticalScrollIndicator={false}
        onScroll={tabBarScroll.onScroll}
        scrollEventThrottle={tabBarScroll.scrollEventThrottle}
      >
        <View style={styles.innerColumn}>
          <View style={styles.header}>
            <Text style={styles.title} accessibilityRole="header">
              Messages
            </Text>
            <Text style={styles.subtitle}>Your Godwit travel team, one conversation away.</Text>
          </View>

          <MessageThreadCard messages={STATIC_CONCIERGE_MESSAGES} />
        </View>
      </ScrollView>

      <MessageComposerBar
        value={draft}
        onChangeText={setDraft}
        onPressSend={handleStaticSend}
        keyboardOpen={keyboardOpen}
      />
    </>
  );

  if (Platform.OS === 'ios') {
    return (
      <KeyboardAvoidingView
        style={styles.root}
        behavior="padding"
        keyboardVerticalOffset={insets.top + APP_HEADER_HEIGHT}
      >
        {content}
      </KeyboardAvoidingView>
    );
  }

  return <View style={styles.root}>{content}</View>;
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.background,
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    flexGrow: 1,
    paddingBottom: 12,
  },
  innerColumn: {
    width: '100%',
    maxWidth: 600,
    alignSelf: 'center',
    gap: 14,
  },
  header: {
    paddingHorizontal: 4,
    gap: 4,
  },
  title: {
    fontFamily: fontFamily.cormorant.regular,
    fontSize: 28,
    lineHeight: 34,
    color: colors.forest,
  },
  subtitle: {
    fontFamily: fontFamily.manrope.regular,
    fontSize: 13,
    lineHeight: 18,
    color: colors.muted,
  },
});
