import Feather from '@expo/vector-icons/Feather';
import { useIsFocused } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  Keyboard,
  KeyboardAvoidingView,
  Linking,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { APP_HEADER_HEIGHT } from '@/features/home/components/HomeHeader';
import { useHomeTabBarScrollProps } from '@/features/home/tabBar/HomeTabBarVisibility';
import { setChatVisible } from '@/features/messages/chatNavigation';
import { MessageAvatar } from '@/features/messages/components/MessageAvatar';
import {
  MessageComposerBar,
  type MessageComposerHandle,
} from '@/features/messages/components/MessageComposerBar';
import {
  MessageThreadCard,
  type MessageThreadListRef,
} from '@/features/messages/components/MessageThreadCard';
import { MessagesEmptyCard } from '@/features/messages/components/MessagesEmptyCard';
import { pickChatFiles } from '@/features/messages/data/pickChatFiles';
import { useChatMessages } from '@/features/messages/hooks/useChatMessages';
import { useChat } from '@/features/messages/providers/ChatProvider';
import type { MessageStructuredCardData } from '@/features/messages/schemas/messageTypes';
import { openDocumentInApp } from '@/lib/documents/documentFileActions';
import { documentFileKindFromUrl } from '@/lib/documents/documentFileKinds';
import { chatSessionKey } from '@/lib/firebase/chat/chatPaths';
import { dismissChatNotifications } from '@/lib/firebase/chat/chatPush';
import { getChatErrorMessage } from '@/lib/firebase/chat/chatRepository';
import {
  CHAT_MAX_ATTACHMENTS,
  CHAT_MAX_TEXT_LENGTH,
  type ChatPickedFile,
} from '@/lib/firebase/chat/chatTypes';
import { GodwitAlert, showToast } from '@/ui/feedback/feedbackStore';
import { GodwitExceptionCard } from '@/ui/feedback/GodwitExceptionCard';
import { colors } from '@/ui/tokens/colors';
import { fontFamily } from '@/ui/tokens/typography';

export function MessagesScreen() {
  const { session } = useChat();
  return <MessagesContent key={session ? chatSessionKey(session) : 'unavailable'} />;
}

function MessagesContent() {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const focused = useIsFocused();
  const tabBarScroll = useHomeTabBarScrollProps();
  const chat = useChat();
  const {
    session,
    conversation,
    conversationLoaded,
    offline,
    offlineSession,
    memory,
    sendText,
    linkedContext,
    clearLinkedContext,
    retryMessage,
    removeMessage,
    markRead,
    reconnect,
    unread,
  } = chat;

  const listRef = useRef<MessageThreadListRef>(null);
  const composerRef = useRef<MessageComposerHandle>(null);
  const atBottomRef = useRef(true);

  const [appActive, setAppActive] = useState(AppState.currentState === 'active');
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  const [atBottom, setAtBottom] = useState(true);
  const [unseenCount, setUnseenCount] = useState(0);
  const [files, setFiles] = useState(() => memory.getDraftFiles());
  const [attaching, setAttaching] = useState(false);
  const pickingRef = useRef(false);

  const active = focused && appActive;
  const thread = useChatMessages(session, active);
  const { timeline, loading, loadMore } = thread;
  const archived = conversation?.status === 'archived';

  const compact = width < 360;
  const pagePad = compact ? 12 : width >= 768 ? 32 : 16;
  const headerTop = compact ? 10 : width >= 768 ? 20 : 14;

  const scrollToLatest = useCallback((animated = true) => {
    listRef.current?.scrollToEnd({ animated });
    atBottomRef.current = true;
    setAtBottom(true);
    setUnseenCount(0);
  }, []);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      setAppActive(state === 'active');
    });
    return () => subscription.remove();
  }, []);

  useEffect(() => {
    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    let timer: ReturnType<typeof setTimeout> | null = null;
    const showSub = Keyboard.addListener(showEvent, () => {
      setKeyboardOpen(true);
      if (atBottomRef.current) {
        timer = setTimeout(() => listRef.current?.scrollToEnd({ animated: true }), 90);
      }
    });
    const hideSub = Keyboard.addListener(hideEvent, () => setKeyboardOpen(false));
    return () => {
      showSub.remove();
      hideSub.remove();
      if (timer) clearTimeout(timer);
    };
  }, []);

  const latest = timeline[timeline.length - 1];
  const latestId = latest?.id;
  const latestSender = latest?.sender;
  const previousLatestRef = useRef<string | undefined>(undefined);

  useEffect(() => {
    const previous = previousLatestRef.current;
    previousLatestRef.current = latestId;
    if (!previous || !latestId || previous === latestId) return;

    if (atBottomRef.current || latestSender === 'client') {
      const frame = requestAnimationFrame(() => {
        listRef.current?.scrollToEnd({ animated: true });
      });
      return () => cancelAnimationFrame(frame);
    }

    const timer = setTimeout(() => setUnseenCount((count) => count + 1), 0);
    return () => clearTimeout(timer);
  }, [latestId, latestSender]);

  useEffect(() => {
    if (
      !active ||
      !atBottom ||
      !session ||
      !conversation ||
      offline ||
      loading ||
      thread.error ||
      unread <= 0
    ) {
      return;
    }

    const timer = setTimeout(() => {
      if (!atBottomRef.current || AppState.currentState !== 'active') return;
      void markRead().catch(() => {
        // The unread badge remains, and the next relevant change retries.
      });
    }, 600);
    return () => clearTimeout(timer);
  }, [active, atBottom, session, conversation, offline, loading, thread.error, unread, markRead]);

  const tabScroll = tabBarScroll.onScroll;
  const handleScroll = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      tabScroll(event);
      const { contentOffset, contentSize, layoutMeasurement } = event.nativeEvent;
      const distance = contentSize.height - layoutMeasurement.height - contentOffset.y;
      const bottom = distance <= 80;
      if (bottom !== atBottomRef.current) {
        atBottomRef.current = bottom;
        setAtBottom(bottom);
      }
      if (bottom) setUnseenCount(0);
    },
    [tabScroll],
  );

  const hasSession = Boolean(session);
  useEffect(() => {
    if (!active || !hasSession) return;
    setChatVisible(true);
    dismissChatNotifications();
    return () => setChatVisible(false);
  }, [active, hasSession]);

  const updateFiles = useCallback(
    (next: readonly ChatPickedFile[]) => {
      memory.setDraftFiles(next);
      setFiles(next);
    },
    [memory],
  );

  const handleAttach = useCallback(async () => {
    if (pickingRef.current) return;
    pickingRef.current = true;
    try {
      const picked = await pickChatFiles(memory.getDraftFiles().length, () => setAttaching(true));
      if (picked.length) {
        updateFiles([...memory.getDraftFiles(), ...picked].slice(0, CHAT_MAX_ATTACHMENTS));
      }
    } finally {
      pickingRef.current = false;
      setAttaching(false);
    }
  }, [memory, updateFiles]);

  const handleRemoveFile = useCallback(
    (index: number) => updateFiles(memory.getDraftFiles().filter((_, i) => i !== index)),
    [memory, updateFiles],
  );

  const handleSend = useCallback(
    async (text: string) => {
      if (archived) return false;
      try {
        await sendText(text, files);
        if (files.length) updateFiles([]);
        atBottomRef.current = true;
        setAtBottom(true);
        setUnseenCount(0);
        return true;
      } catch (error) {
        showToast({
          title: 'Couldn’t send message',
          message: getChatErrorMessage(error),
          tone: 'error',
        });
        return false;
      }
    },
    [archived, files, sendText, updateFiles],
  );

  const handleSuggestion = useCallback((text: string) => {
    composerRef.current?.fill(text);
  }, []);

  const handleRetry = useCallback(
    (messageId: string) => {
      void retryMessage(messageId).catch((error: unknown) => {
        showToast({
          title: 'Couldn’t retry message',
          message: getChatErrorMessage(error),
          tone: 'error',
        });
      });
    },
    [retryMessage],
  );

  const handleRemove = useCallback(
    (messageId: string) => {
      GodwitAlert.alert(
        'Remove Unsent Message',
        'This removes the message from this device. If it was already received by Godwit, it will remain in the conversation.',
        [
          { text: 'Cancel', style: 'cancel' },
          {
            text: 'Remove',
            style: 'destructive',
            onPress: () => {
              void removeMessage(messageId).catch((error: unknown) => {
                showToast({
                  title: 'Couldn’t remove message',
                  message: getChatErrorMessage(error),
                  tone: 'error',
                });
              });
            },
          },
        ],
      );
    },
    [removeMessage],
  );

  const handleOpenUrl = useCallback((url: string, title?: string) => {
    if (!/^https:\/\//i.test(url)) return;
    if (documentFileKindFromUrl(url) === 'image') {
      void openDocumentInApp(url, title || 'Image');
      return;
    }
    void Linking.openURL(url).catch(() => {
      showToast({ title: 'Couldn’t open document', message: 'Please try again.', tone: 'error' });
    });
  }, []);

  const handleCardAction = useCallback(
    (card: MessageStructuredCardData) => {
      if (card.actionUrl) handleOpenUrl(card.actionUrl, card.title);
    },
    [handleOpenUrl],
  );

  const handleLoadOlder = useCallback(() => {
    void loadMore();
  }, [loadMore]);

  const team = conversation?.team ?? [];
  const primary =
    team.find((member) => member.staffId === conversation?.primaryRmStaffId) ??
    team.find((member) => member.role === 'rm') ??
    team[0];
  const otherMembers = team.filter((member) => member !== primary);
  const teamDescription = primary
    ? `${primary.name || 'Your Relationship Manager'}${
        otherMembers.length ? ` and ${otherMembers.length} more` : ''
      }`
    : 'Your Godwit travel team, one conversation away.';

  const initialLoading =
    chat.loading ||
    (Boolean(session) && !offlineSession && !chat.error && (!conversationLoaded || loading));

  let body;
  if (!chat.enabled) {
    body = (
      <ScrollView contentContainerStyle={styles.centerScroll}>
        <GodwitExceptionCard
          title="Messages Unavailable"
          message="Chat is turned off right now. Please contact your Godwit travel team directly."
          kind="unavailable"
          icon="message-circle"
        />
      </ScrollView>
    );
  } else if (initialLoading) {
    body = (
      <View style={styles.center} accessibilityLabel="Loading messages">
        <ActivityIndicator color={colors.forest} />
        <Text style={styles.loadingText}>Loading your conversation…</Text>
      </View>
    );
  } else if (!session) {
    body = (
      <ScrollView contentContainerStyle={styles.centerScroll}>
        <GodwitExceptionCard
          title="Messages Unavailable"
          message={chat.error || 'Please sign in to message your Godwit travel team.'}
          kind={chat.errorKind ?? 'auth'}
          // Retrying cannot help when there is no verified chat account to connect.
          onRetry={chat.identity ? reconnect : undefined}
        />
      </ScrollView>
    );
  } else if ((chat.error || thread.error) && timeline.length === 0) {
    body = (
      <ScrollView contentContainerStyle={styles.centerScroll}>
        <GodwitExceptionCard
          title="Couldn’t Load Messages"
          message={chat.error || thread.error || 'Please try again.'}
          kind={(chat.error ? chat.errorKind : thread.errorKind) ?? undefined}
          onRetry={chat.error ? reconnect : thread.retry}
        />
      </ScrollView>
    );
  } else if (timeline.length === 0 && !thread.confirmed) {
    // The server has not confirmed an empty conversation, so do not show the welcome state.
    body = (
      <ScrollView contentContainerStyle={styles.centerScroll}>
        <GodwitExceptionCard
          title="Waiting for Connection"
          message="Your conversation will appear here as soon as you’re back online."
          kind="offline"
          onRetry={offlineSession ? reconnect : thread.retry}
        />
      </ScrollView>
    );
  } else if (timeline.length === 0) {
    body = (
      <ScrollView
        contentContainerStyle={styles.emptyScroll}
        keyboardShouldPersistTaps="handled"
        onScroll={tabScroll}
        scrollEventThrottle={tabBarScroll.scrollEventThrottle}
      >
        <MessagesEmptyCard onSelectSuggestion={archived ? undefined : handleSuggestion} />
      </ScrollView>
    );
  } else {
    body = (
      <View style={styles.thread}>
        {chat.error || thread.error ? (
          <GodwitExceptionCard
            compact
            title="Couldn’t Refresh Messages"
            message={chat.error || thread.error || 'Please try again.'}
            kind={(chat.error ? chat.errorKind : thread.errorKind) ?? undefined}
            onRetry={chat.error ? reconnect : thread.retry}
          />
        ) : null}
        <MessageThreadCard
          listRef={listRef}
          messages={timeline}
          onPressCardAction={handleCardAction}
          onOpenUrl={handleOpenUrl}
          onRetryMessage={handleRetry}
          onRemoveMessage={handleRemove}
          onLoadOlder={handleLoadOlder}
          hasMore={thread.hasMore}
          loadingOlder={thread.loadingOlder}
          olderError={thread.olderError}
          onScroll={handleScroll}
          scrollEventThrottle={tabBarScroll.scrollEventThrottle}
        />
        {!atBottom ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Scroll to latest messages"
            onPress={() => scrollToLatest(true)}
            style={styles.jumpButton}
          >
            <Feather name="arrow-down" size={14} color={colors.primaryForeground} />
            <Text style={styles.jumpText}>
              {unseenCount > 0 ? 'New Messages' : 'Latest Messages'}
            </Text>
          </Pressable>
        ) : null}
      </View>
    );
  }

  const composerDisabled = !session || archived || initialLoading;
  const disabledMessage = archived
    ? 'This conversation is closed. You can still view your previous messages.'
    : !session && !initialLoading
      ? 'Messages are currently unavailable.'
      : undefined;

  const content = (
    <>
      <View style={[styles.inner, { paddingHorizontal: pagePad, paddingTop: headerTop }]}>
        <View style={styles.header}>
          <Text style={styles.title} accessibilityRole="header">
            Messages
          </Text>
          <View style={styles.teamRow}>
            {primary ? <MessageAvatar initials={primary.initials} compact /> : null}
            <View style={styles.teamCopy}>
              <Text style={styles.subtitle} numberOfLines={2}>
                {teamDescription}
              </Text>
              {conversation?.status === 'pending' && !primary ? (
                <Text style={styles.pending}>Godwit will assign a team member to assist you.</Text>
              ) : null}
            </View>
          </View>
        </View>

        {chat.enabled && (offline || offlineSession) ? (
          <View style={styles.offline} accessibilityLiveRegion="polite">
            <Feather name="wifi-off" size={14} color={colors.fieldLabel} />
            <Text style={styles.offlineText}>
              {offline
                ? 'You’re offline. Messages will send when you reconnect.'
                : 'Reconnecting. Your messages will send shortly.'}
            </Text>
          </View>
        ) : null}

        {body}
      </View>

      {chat.enabled ? (
        <MessageComposerBar
          ref={composerRef}
          getInitialDraft={memory.getDraft}
          onDraftChange={memory.setDraft}
          onSend={handleSend}
          onPressAttach={() => void handleAttach()}
          attaching={attaching}
          files={files}
          onRemoveFile={handleRemoveFile}
          linkedContext={linkedContext}
          onRemoveContext={clearLinkedContext}
          keyboardOpen={keyboardOpen}
          disabled={composerDisabled}
          disabledMessage={disabledMessage}
          maxLength={CHAT_MAX_TEXT_LENGTH}
        />
      ) : null}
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
  inner: {
    flex: 1,
    width: '100%',
    maxWidth: 664,
    alignSelf: 'center',
    paddingBottom: 4,
    gap: 12,
  },
  header: {
    paddingHorizontal: 4,
    gap: 6,
  },
  title: {
    fontFamily: fontFamily.cormorant.regular,
    fontSize: 28,
    lineHeight: 34,
    color: colors.forest,
  },
  teamRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  teamCopy: {
    flex: 1,
    minWidth: 0,
  },
  subtitle: {
    fontFamily: fontFamily.manrope.regular,
    fontSize: 13,
    lineHeight: 18,
    color: colors.muted,
  },
  pending: {
    fontFamily: fontFamily.manrope.regular,
    fontSize: 12,
    lineHeight: 17,
    color: colors.muted,
  },
  offline: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderRadius: 12,
    backgroundColor: '#F3EBDD',
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  offlineText: {
    flex: 1,
    fontFamily: fontFamily.manrope.regular,
    fontSize: 12,
    lineHeight: 17,
    color: colors.fieldLabel,
  },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  centerScroll: {
    flexGrow: 1,
    justifyContent: 'center',
  },
  emptyScroll: {
    flexGrow: 1,
    justifyContent: 'center',
    paddingBottom: 12,
  },
  loadingText: {
    fontFamily: fontFamily.manrope.regular,
    fontSize: 13,
    color: colors.muted,
  },
  thread: {
    flex: 1,
    gap: 8,
  },
  jumpButton: {
    position: 'absolute',
    bottom: 12,
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderRadius: 999,
    backgroundColor: colors.forest,
    paddingHorizontal: 14,
    paddingVertical: 9,
    elevation: 3,
    shadowColor: '#000000',
    shadowOpacity: 0.15,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
  },
  jumpText: {
    fontFamily: fontFamily.manrope.medium,
    fontSize: 12,
    color: colors.primaryForeground,
  },
});
