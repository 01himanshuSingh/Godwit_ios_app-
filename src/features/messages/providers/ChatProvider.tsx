import NetInfo from '@react-native-community/netinfo';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { AppState } from 'react-native';

import { useAuth } from '@/auth/providers/AuthProvider';
import { registerChatLifecycleHandler } from '@/features/messages/chatLifecycle';
import {
  activateChatOutbox,
  enqueueChatText,
  flushChatOutbox,
  purgeOtherChatOutboxes,
  readChatOutbox,
  removeFailedChatMessage,
  retryChatMessage,
  subscribeChatOutbox,
  type QueuedChatMessage,
} from '@/features/messages/outbox';
import { isChatSessionActive, revokeChatSession } from '@/lib/firebase/chat/chatPaths';
import {
  getChatErrorKind,
  getChatErrorMessage,
  listenConversation,
  logChatError,
  markChatConversationRead,
} from '@/lib/firebase/chat/chatRepository';
import { listenChatSession, resolveChatSession } from '@/lib/firebase/chat/chatSession';
import {
  ChatError,
  type ChatConversation,
  type ChatErrorKind,
  type ChatSession,
} from '@/lib/firebase/chat/chatTypes';
import { subscribeFirebaseAuthState } from '@/lib/firebase/firebaseAuth';
import { useActiveClientProfile } from '@/lib/session/useActiveClientProfile';
import { GodwitAlert, showToast } from '@/ui/feedback/feedbackStore';

type ChatData = {
  identity: string | null;
  session: ChatSession | null;
  loading: boolean;
  conversation: ChatConversation | null;
  conversationLoaded: boolean;
  outbox: readonly QueuedChatMessage[];
  recent: readonly QueuedChatMessage[];
  error: string | null;
  errorKind: ChatErrorKind | null;
};

type ChatContextValue = ChatData & {
  unread: number;
  offline: boolean;
  draft: string;
  setDraft: (text: string) => void;
  sendText: (text: string) => Promise<void>;
  retryMessage: (messageId: string) => Promise<void>;
  removeMessage: (messageId: string) => Promise<void>;
  markRead: () => Promise<void>;
  reconnect: () => void;
};

const EMPTY: ChatData = {
  identity: null,
  session: null,
  loading: false,
  conversation: null,
  conversationLoaded: false,
  outbox: [],
  recent: [],
  error: null,
  errorKind: null,
};

const noop = () => undefined;
const noopAsync = async () => undefined;

const ChatContext = createContext<ChatContextValue>({
  ...EMPTY,
  unread: 0,
  offline: false,
  draft: '',
  setDraft: noop,
  sendText: noopAsync,
  retryMessage: noopAsync,
  removeMessage: noopAsync,
  markRead: noopAsync,
  reconnect: noop,
});

function confirmDiscardUnsent(count: number): Promise<boolean> {
  return new Promise((resolve) => {
    GodwitAlert.alert(
      'Unsent Messages',
      `You have ${count} unsent ${count === 1 ? 'message' : 'messages'}. Signing out will remove ${
        count === 1 ? 'it' : 'them'
      } from this device.`,
      [
        { text: 'Cancel', style: 'cancel', onPress: () => resolve(false) },
        { text: 'Sign Out', style: 'destructive', onPress: () => resolve(true) },
      ],
      { cancelable: true, onDismiss: () => resolve(false) },
    );
  });
}

type Runtime = {
  identity: string;
  session: ChatSession | null;
  flush: () => void;
  stop: () => void;
};

export function ChatProvider({ children }: { children: ReactNode }) {
  const { session: authSession, isLoading: authLoading } = useAuth();
  const { profile, isHydrating } = useActiveClientProfile();
  const [firebase, setFirebase] = useState<{ ready: boolean; uid: string | null }>({
    ready: false,
    uid: null,
  });
  const [data, setData] = useState<ChatData>(EMPTY);
  const [offline, setOffline] = useState(false);
  const [revision, setRevision] = useState(0);
  const [draftState, setDraftState] = useState<{ identity: string | null; text: string }>({
    identity: null,
    text: '',
  });

  const runtimeRef = useRef<Runtime | null>(null);
  const cleanupRef = useRef<Promise<void>>(Promise.resolve());
  const readRef = useRef<Promise<void> | null>(null);
  /** True when chat could not start because of the network, so it can restart by itself. */
  const restartRef = useRef(false);

  useEffect(() => {
    return subscribeFirebaseAuthState((user) => {
      const uid = user?.uid ?? null;
      setFirebase((prev) => (prev.ready && prev.uid === uid ? prev : { ready: true, uid }));
    });
  }, []);

  const initialized = !authLoading && !isHydrating && firebase.ready;
  const uid = firebase.uid;
  const adminId = profile?.adminId ?? '';
  const clientId = profile?.clientId ?? '';
  const identity =
    initialized && authSession && uid && adminId && clientId
      ? JSON.stringify([uid, adminId, clientId])
      : null;

  useEffect(() => {
    if (!initialized) return;

    restartRef.current = false;
    let active = true;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;
    const unsubscribers: (() => void)[] = [];
    const known = new Map<string, QueuedChatMessage>();

    const runtime: Runtime = {
      identity: identity ?? '',
      session: null,
      flush: noop,
      stop: () => {
        active = false;
        if (retryTimer) clearTimeout(retryTimer);
        retryTimer = null;
        unsubscribers.splice(0).forEach((unsubscribe) => unsubscribe());
        if (runtime.session) revokeChatSession(runtime.session);
        runtime.session = null;
        known.clear();
      },
    };
    runtimeRef.current = runtime;

    const update = (patch: Partial<ChatData>) => {
      if (!active) return;
      setData((prev) => (prev.identity === identity ? { ...prev, ...patch } : prev));
    };

    const fail = (error: unknown) => {
      if (!active) return;
      logChatError('conversation', error);
      const errorKind = getChatErrorKind(error);
      if (!runtime.session && errorKind === 'offline') restartRef.current = true;
      update({ loading: false, error: getChatErrorMessage(error), errorKind });
    };

    const start = async () => {
      await cleanupRef.current;
      if (!active) return;

      if (!identity) {
        setData(EMPTY);
        setDraftState({ identity: null, text: '' });
        try {
          await purgeOtherChatOutboxes(null);
        } catch {
          // Local cleanup will be attempted again on the next session change.
        }
        return;
      }

      setData({ ...EMPTY, identity, loading: true });
      setDraftState((prev) => (prev.identity === identity ? prev : { identity, text: '' }));

      try {
        const session = await resolveChatSession();
        if (!active) {
          revokeChatSession(session);
          return;
        }
        runtime.session = session;

        await purgeOtherChatOutboxes(session);
        if (!active) return;

        activateChatOutbox(session);
        update({ session, loading: false });

        const flush = () => {
          if (!active || !isChatSessionActive(session)) return;
          if (retryTimer) {
            clearTimeout(retryTimer);
            retryTimer = null;
          }
          void flushChatOutbox(session)
            .then((result) => {
              if (!active) return;
              if (result.sentIds.length) {
                const sent = result.sentIds.flatMap((id) => {
                  const item = known.get(id);
                  return item ? [item] : [];
                });
                setData((prev) => {
                  if (prev.identity !== identity) return prev;
                  const ids = new Set(sent.map((item) => item.messageId));
                  return {
                    ...prev,
                    recent: [
                      ...prev.recent.filter((item) => !ids.has(item.messageId)),
                      ...sent,
                    ].slice(-50),
                  };
                });
              }
              if (result.status === 'retry') {
                retryTimer = setTimeout(flush, result.retryAfterMs ?? 2000);
              }
            })
            .catch((error: unknown) => {
              if (active) {
                showToast({
                  title: 'Couldn’t send messages',
                  message: getChatErrorMessage(error),
                  tone: 'error',
                });
              }
            });
        };
        runtime.flush = flush;

        unsubscribers.push(
          listenChatSession(session, (error) => {
            if (!active) return;
            logChatError('session', error);
            runtime.stop();
            setData({
              ...EMPTY,
              identity,
              error: getChatErrorMessage(error),
              errorKind: getChatErrorKind(error),
            });
          }),
          listenConversation(
            session,
            (conversation) =>
              update({ conversation, conversationLoaded: true, error: null, errorKind: null }),
            fail,
          ),
          subscribeChatOutbox(
            session,
            (outbox) => {
              outbox.forEach((item) => known.set(item.messageId, item));
              update({ outbox });
            },
            (error) => {
              showToast({ title: 'Couldn’t load unsent messages', message: error.message });
            },
          ),
        );

        let wasOffline = false;
        unsubscribers.push(
          NetInfo.addEventListener((state) => {
            const isOffline = state.isConnected === false || state.isInternetReachable === false;
            if (wasOffline && !isOffline) flush();
            wasOffline = isOffline;
          }),
        );

        const appState = AppState.addEventListener('change', (state) => {
          if (state === 'active') flush();
        });
        unsubscribers.push(() => appState.remove());

        flush();
      } catch (error) {
        fail(error);
      }
    };

    void start();

    return () => {
      runtime.stop();
      if (runtimeRef.current === runtime) runtimeRef.current = null;
    };
  }, [identity, initialized, revision]);

  useEffect(() => {
    const restart = () => {
      if (!restartRef.current) return;
      restartRef.current = false;
      setRevision((value) => value + 1);
    };

    let wasOffline = false;
    const unsubscribe = NetInfo.addEventListener((state) => {
      const isOffline = state.isConnected === false || state.isInternetReachable === false;
      setOffline(isOffline);
      if (wasOffline && !isOffline) restart();
      wasOffline = isOffline;
    });
    const appState = AppState.addEventListener('change', (state) => {
      if (state === 'active' && !wasOffline) restart();
    });
    return () => {
      unsubscribe();
      appState.remove();
    };
  }, []);

  useEffect(() => {
    let prompting = false;
    const unregister = registerChatLifecycleHandler({
      prepareSignOut: async () => {
        if (prompting) return false;
        prompting = true;
        try {
          const runtime = runtimeRef.current;
          const session = runtime?.session;
          if (session && isChatSessionActive(session)) {
            let count = 0;
            try {
              count = (await readChatOutbox(session)).length;
            } catch {
              count = 0;
            }
            if (count > 0 && !(await confirmDiscardUnsent(count))) return false;
          }

          runtime?.stop();
          setData(EMPTY);
          setDraftState({ identity: null, text: '' });

          const cleanup = purgeOtherChatOutboxes(null).catch(() => undefined);
          cleanupRef.current = cleanup;
          await cleanup;
          return true;
        } finally {
          prompting = false;
        }
      },
    });
    return unregister;
  }, []);

  const signedIn = Boolean(authSession);
  const visible = useMemo<ChatData>(() => {
    if (!identity) {
      if (!initialized) return { ...EMPTY, loading: true };
      if (!signedIn) return EMPTY;
      // Signed in to the app, but chat has no verified Firebase user or client account.
      return uid
        ? {
            ...EMPTY,
            error: 'No Godwit client account was found for Messages. Please contact Godwit.',
            errorKind: 'permission',
          }
        : {
            ...EMPTY,
            error: 'To use Messages, please sign out and sign in again with your email link.',
            errorKind: 'auth',
          };
    }
    if (data.identity !== identity) return { ...EMPTY, identity, loading: true };
    return data;
  }, [data, identity, initialized, signedIn, uid]);

  const session = visible.session;
  const archived = visible.conversation?.status === 'archived';

  const requireSession = useCallback(() => {
    const runtime = runtimeRef.current;
    if (!session || !runtime || runtime.session !== session || !isChatSessionActive(session)) {
      throw new ChatError('session-changed', 'Your session has changed. Please sign in again.');
    }
    return { session, runtime };
  }, [session]);

  const sendText = useCallback(
    async (text: string) => {
      const current = requireSession();
      if (archived) throw new ChatError('archived', 'This conversation is closed.');
      await enqueueChatText(current.session, text);
      current.runtime.flush();
    },
    [archived, requireSession],
  );

  const retryMessage = useCallback(
    async (messageId: string) => {
      const current = requireSession();
      await retryChatMessage(current.session, messageId);
      current.runtime.flush();
    },
    [requireSession],
  );

  const removeMessage = useCallback(
    async (messageId: string) => {
      const current = requireSession();
      await removeFailedChatMessage(current.session, messageId);
      current.runtime.flush();
    },
    [requireSession],
  );

  const markRead = useCallback(async () => {
    if (!session || !isChatSessionActive(session) || readRef.current) return;
    const task = markChatConversationRead(session).finally(() => {
      if (readRef.current === task) readRef.current = null;
    });
    readRef.current = task;
    await task;
  }, [session]);

  const reconnect = useCallback(() => setRevision((value) => value + 1), []);

  const setDraft = useCallback(
    (text: string) => {
      setDraftState({ identity, text });
    },
    [identity],
  );

  const value = useMemo<ChatContextValue>(
    () => ({
      ...visible,
      unread: visible.conversation?.unreadByClientCount ?? 0,
      offline,
      draft: identity && draftState.identity === identity ? draftState.text : '',
      setDraft,
      sendText,
      retryMessage,
      removeMessage,
      markRead,
      reconnect,
    }),
    [
      visible,
      offline,
      identity,
      draftState,
      setDraft,
      sendText,
      retryMessage,
      removeMessage,
      markRead,
      reconnect,
    ],
  );

  return <ChatContext.Provider value={value}>{children}</ChatContext.Provider>;
}

export function useChat(): ChatContextValue {
  return useContext(ChatContext);
}
