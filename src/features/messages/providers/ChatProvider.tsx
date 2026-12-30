import NetInfo, { type NetInfoState } from '@react-native-community/netinfo';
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
import { isChatEnabled } from '@/features/messages/chatFlags';
import { registerChatLifecycleHandler } from '@/features/messages/chatLifecycle';
import {
  createChatMemory,
  createChatMemoryScope,
  type ChatMemory,
} from '@/features/messages/chatMemory';
import { isChatVisible, openChat, openChatFromPush } from '@/features/messages/chatNavigation';
import {
  activateChatOutbox,
  chatRetryDelay,
  enqueueChatText,
  flushChatOutbox,
  purgeOtherChatOutboxes,
  readChatOutbox,
  removeFailedChatMessage,
  retryChatMessage,
  subscribeChatOutbox,
  type QueuedChatMessage,
} from '@/features/messages/outbox';
import {
  isChatSessionActive,
  isLocalChatSessionActive,
  isOfflineChatSession,
  revokeChatSession,
} from '@/lib/firebase/chat/chatPaths';
import {
  clearChatPush,
  isChatPushFor,
  listenChatPushTaps,
  startChatPush,
  type ChatPushEvent,
} from '@/lib/firebase/chat/chatPush';
import {
  getChatErrorKind,
  getChatErrorMessage,
  listenConversation,
  logChatError,
  markChatConversationRead,
  validateChatContext,
} from '@/lib/firebase/chat/chatRepository';
import {
  clearCachedChatSessions,
  listenChatSession,
  resolveChatSession,
  restoreCachedChatSession,
} from '@/lib/firebase/chat/chatSession';
import {
  ChatError,
  type ChatConversation,
  type ChatErrorKind,
  type ChatLinkedContext,
  type ChatPickedFile,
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
  enabled: boolean;
  /** True while using a cached session that can only queue messages. */
  offlineSession: boolean;
  unread: number;
  offline: boolean;
  memory: ChatMemory;
  /** Queue a message. The pending linked record is attached and then cleared. */
  sendText: (text: string, files?: readonly ChatPickedFile[]) => Promise<void>;
  linkedContext: ChatLinkedContext | null;
  /** Attach a record to the next message without leaving Messages. */
  attachLinkedContext: (context: ChatLinkedContext) => void;
  clearLinkedContext: () => void;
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
  enabled: isChatEnabled,
  offlineSession: false,
  unread: 0,
  offline: false,
  memory: createChatMemory(),
  sendText: noopAsync,
  linkedContext: null,
  attachLinkedContext: noop,
  clearLinkedContext: noop,
  retryMessage: noopAsync,
  removeMessage: noopAsync,
  markRead: noopAsync,
  reconnect: noop,
});

const ChatUnreadContext = createContext(0);

export type AskGodwit = {
  adminId: string;
  clientId: string;
  ask: (context: ChatLinkedContext) => void;
};

const AskGodwitContext = createContext<AskGodwit | null>(null);

function isOfflineState(state: NetInfoState): boolean {
  return state.isConnected === false || state.isInternetReachable === false;
}

async function deviceIsOffline(): Promise<boolean> {
  try {
    return isOfflineState(await NetInfo.fetch());
  } catch {
    return false;
  }
}

function clearLocalChatData(): Promise<void> {
  return Promise.all([
    purgeOtherChatOutboxes(null).catch(() => undefined),
    clearCachedChatSessions(),
    clearChatPush().catch(noop),
  ]).then(noop);
}

function deliverPushTap(state: { pending: ChatPushEvent | null; session: ChatSession | null }) {
  if (!state.pending || !state.session) return;
  const event = state.pending;
  state.pending = null;
  if (isChatPushFor(event, state.session)) openChatFromPush();
}

function explainNotifications(): Promise<boolean> {
  return new Promise((resolve) => {
    GodwitAlert.alert(
      'Stay Updated',
      'Turn on notifications so you know when your Godwit team replies to you.',
      [
        { text: 'Turn On', onPress: () => resolve(true) },
        { text: 'Not Now', style: 'cancel', onPress: () => resolve(false) },
      ],
      { cancelable: true, onDismiss: () => resolve(false) },
    );
  });
}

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
  /** Retry verification of a cached session. Returns false when there is nothing to verify. */
  verify: () => boolean;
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
  const [memoryScope] = useState(createChatMemoryScope);
  const [linked, setLinked] = useState<{ owner: string; context: ChatLinkedContext } | null>(null);
  const pushTapRef = useRef<{ pending: ChatPushEvent | null; session: ChatSession | null }>({
    pending: null,
    session: null,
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
  const memory = useMemo(() => memoryScope.forOwner(identity), [memoryScope, identity]);

  useEffect(() => {
    if (!initialized) return;

    restartRef.current = false;
    let active = true;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;
    const unsubscribers: (() => void)[] = [];
    const known = new Map<string, QueuedChatMessage>();

    const clearTimer = () => {
      if (retryTimer) clearTimeout(retryTimer);
      retryTimer = null;
    };

    const release = () => {
      clearTimer();
      unsubscribers.splice(0).forEach((unsubscribe) => unsubscribe());
      if (runtime.session) revokeChatSession(runtime.session);
      runtime.session = null;
      runtime.flush = noop;
      runtime.verify = () => false;
    };

    const runtime: Runtime = {
      identity: identity ?? '',
      session: null,
      flush: noop,
      verify: () => false,
      stop: () => {
        active = false;
        release();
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

    const block = (error: unknown) => {
      if (!active) return;
      logChatError('session', error);
      const errorKind = getChatErrorKind(error);
      runtime.stop();
      memory.clearHistory();
      if (errorKind === 'permission') {
        cleanupRef.current = clearLocalChatData();
      }
      setData({
        ...EMPTY,
        identity,
        error: getChatErrorMessage(error),
        errorKind,
      });
    };

    const watchOutbox = (session: ChatSession) => {
      unsubscribers.push(
        subscribeChatOutbox(
          session,
          (outbox) => {
            outbox.forEach((item) => known.set(item.messageId, item));
            update({ outbox });
          },
          (error) => {
            logChatError('outbox', error);
            showToast({ title: 'Couldn’t load unsent messages', message: error.message });
          },
        ),
      );
    };

    const watchConnectivity = (onReconnect: () => void, onForeground: () => void) => {
      let wasOffline = false;
      unsubscribers.push(
        NetInfo.addEventListener((state) => {
          const isOffline = isOfflineState(state);
          if (wasOffline && !isOffline) onReconnect();
          wasOffline = isOffline;
        }),
      );
      const appState = AppState.addEventListener('change', (state) => {
        if (state === 'active') onForeground();
      });
      unsubscribers.push(() => appState.remove());
    };

    const startLive = async (session: ChatSession) => {
      if (!active) {
        revokeChatSession(session);
        return;
      }
      release();
      runtime.session = session;

      await purgeOtherChatOutboxes(session);
      await clearChatPush(session).catch(noop);
      if (!active) return;

      activateChatOutbox(session);
      update({ session, loading: false, error: null, errorKind: null });

      const flush = () => {
        if (!active || !isChatSessionActive(session)) return;
        clearTimer();
        void flushChatOutbox(session)
          .then((result) => {
            if (!active) return;
            if (result.sentIds.length) {
              result.sentMedia?.forEach((item) => known.set(item.messageId, item));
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
              clearTimer();
              retryTimer = setTimeout(flush, result.retryAfterMs ?? 2000);
            }
          })
          .catch((error: unknown) => {
            if (active) {
              logChatError('outbox', error);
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
        listenChatSession(session, block),
        listenConversation(
          session,
          (conversation) =>
            update({ conversation, conversationLoaded: true, error: null, errorKind: null }),
          fail,
        ),
      );
      watchOutbox(session);

      let retryPush: () => void = noop;
      // Let the first screen settle before asking about notifications.
      const pushTimer = setTimeout(() => {
        if (!active || runtime.session !== session) return;
        try {
          const push = startChatPush(session, {
            explain: explainNotifications,
            onForeground: () => {
              if (isChatVisible()) return;
              showToast({
                title: 'New message from Godwit',
                message: 'Open Messages to read it.',
                tone: 'info',
              });
            },
          });
          retryPush = push.retry;
          unsubscribers.push(push.stop);
        } catch (error) {
          logChatError('push-start', error);
        }
      }, 2000);
      unsubscribers.push(() => clearTimeout(pushTimer));

      const resume = () => {
        flush();
        retryPush();
      };
      watchConnectivity(resume, resume);
      flush();
    };

    const startOffline = (session: ChatSession) => {
      if (!active) {
        revokeChatSession(session);
        return;
      }
      runtime.session = session;
      activateChatOutbox(session);
      update({ session, loading: false });

      let verifying = false;
      let attempts = 0;

      const verify = async (force = false) => {
        if (!active || verifying || runtime.session !== session) return;
        verifying = true;
        clearTimer();
        try {
          if (!force && (await deviceIsOffline())) {
            // NetInfo can be wrong, so still probe occasionally.
            if (active) retryTimer = setTimeout(() => void verify(true), 30_000);
            return;
          }
          const verified = await resolveChatSession();
          await startLive(verified);
        } catch (error) {
          if (!active) return;
          if (getChatErrorKind(error) === 'offline') {
            attempts += 1;
            retryTimer = setTimeout(() => void verify(), chatRetryDelay(attempts + 2));
          } else {
            block(error);
          }
        } finally {
          verifying = false;
        }
      };

      runtime.verify = () => {
        void verify(true);
        return true;
      };
      runtime.flush = () => void verify();
      watchOutbox(session);
      watchConnectivity(runtime.flush, runtime.flush);
      // The connection may have returned while the cached session was loading.
      retryTimer = setTimeout(runtime.flush, chatRetryDelay(3));
    };

    const start = async () => {
      await cleanupRef.current;
      if (!active) return;

      if (!identity) {
        setData(EMPTY);
        memoryScope.clear();
        // Keep queued messages while the Firebase user is still signed in.
        if (!uid) await clearLocalChatData();
        return;
      }

      // Disabled chat starts nothing and leaves queued messages in place.
      if (!isChatEnabled) return;

      setData({ ...EMPTY, identity, loading: true });

      try {
        if (await deviceIsOffline()) {
          const cached = await restoreCachedChatSession();
          if (cached) {
            startOffline(cached);
            return;
          }
        }
        await startLive(await resolveChatSession());
      } catch (error) {
        if (!active) return;
        const kind = getChatErrorKind(error);
        if (!runtime.session && kind === 'offline') {
          const cached = await restoreCachedChatSession();
          if (cached) {
            startOffline(cached);
            return;
          }
        }
        if (!runtime.session && kind === 'permission') {
          await clearLocalChatData();
        }
        fail(error);
      }
    };

    void start();

    return () => {
      runtime.stop();
      if (runtimeRef.current === runtime) runtimeRef.current = null;
    };
  }, [identity, uid, initialized, revision, memory, memoryScope]);

  useEffect(() => {
    const restart = () => {
      if (!restartRef.current) return;
      restartRef.current = false;
      setRevision((value) => value + 1);
    };

    let wasOffline = false;
    const unsubscribe = NetInfo.addEventListener((state) => {
      const isOffline = isOfflineState(state);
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
          if (session && isLocalChatSessionActive(session)) {
            let count = 0;
            try {
              count = (await readChatOutbox(session)).length;
            } catch {
              count = 0;
            }
            if (count > 0 && !(await confirmDiscardUnsent(count))) return false;
          }

          runtime?.stop();
          memoryScope.clear();
          setData(EMPTY);
          setLinked(null);
          pushTapRef.current = { pending: null, session: null };

          const cleanup = clearLocalChatData();
          cleanupRef.current = cleanup;
          await cleanup;
          return true;
        } finally {
          prompting = false;
        }
      },
    });
    return unregister;
  }, [memoryScope]);

  const signedIn = Boolean(authSession);
  const visible = useMemo<ChatData>(() => {
    if (!isChatEnabled) return EMPTY;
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
  const offlineSession = isOfflineChatSession(session);
  const linkedContext = linked && linked.owner === identity ? linked.context : null;

  // A tap is held until the session is known, and opens Messages only for this account.
  const signedOut = initialized && !uid;
  useEffect(() => {
    pushTapRef.current.session = session;
    if (signedOut) pushTapRef.current.pending = null;
    deliverPushTap(pushTapRef.current);
  }, [session, signedOut]);

  useEffect(() => {
    if (!isChatEnabled) return;
    try {
      return listenChatPushTaps((event) => {
        pushTapRef.current.pending = event;
        deliverPushTap(pushTapRef.current);
      });
    } catch (error) {
      logChatError('push-taps', error);
    }
  }, []);

  const requireSession = useCallback(() => {
    const runtime = runtimeRef.current;
    if (!session || !runtime || runtime.session !== session || !isLocalChatSessionActive(session)) {
      throw new ChatError('session-changed', 'Your session has changed. Please sign in again.');
    }
    return { session, runtime };
  }, [session]);

  const sendText = useCallback(
    async (text: string, files?: readonly ChatPickedFile[]) => {
      const current = requireSession();
      if (archived) throw new ChatError('archived', 'This conversation is closed.');
      await enqueueChatText(current.session, text, { files, linkedContext });
      if (linkedContext) {
        setLinked((prev) => (prev?.context === linkedContext ? null : prev));
      }
      current.runtime.flush();
    },
    [archived, linkedContext, requireSession],
  );

  const clearLinkedContext = useCallback(() => setLinked(null), []);

  // Drop the chip when the signed-in client changes, including a later return to the old account.
  const [linkedOwner, setLinkedOwner] = useState(identity);
  if (linkedOwner !== identity) {
    setLinkedOwner(identity);
    setLinked(null);
  }

  const blocked = visible.errorKind === 'permission' || visible.errorKind === 'auth';
  const canAsk = isChatEnabled && Boolean(identity) && !archived && !blocked;

  const attachLinkedContext = useCallback(
    (context: ChatLinkedContext) => {
      if (!canAsk || !identity) return;
      try {
        setLinked({ owner: identity, context: validateChatContext(context) });
      } catch (error) {
        logChatError('ask', error);
        setLinked(null);
      }
    },
    [canAsk, identity],
  );
  const askGodwit = useMemo<AskGodwit | null>(() => {
    if (!canAsk || !identity) return null;
    return {
      adminId,
      clientId,
      ask: (context) => {
        try {
          setLinked({ owner: identity, context: validateChatContext(context) });
        } catch (error) {
          // Still open the conversation if this record cannot be linked.
          logChatError('ask', error);
          setLinked(null);
        }
        openChat();
      },
    };
  }, [canAsk, identity, adminId, clientId]);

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

  const reconnect = useCallback(() => {
    if (runtimeRef.current?.verify()) return;
    setRevision((value) => value + 1);
  }, []);

  const unread = visible.conversation?.unreadByClientCount ?? 0;

  const value = useMemo<ChatContextValue>(
    () => ({
      ...visible,
      enabled: isChatEnabled,
      offlineSession,
      unread,
      offline,
      memory,
      sendText,
      linkedContext,
      attachLinkedContext,
      clearLinkedContext,
      retryMessage,
      removeMessage,
      markRead,
      reconnect,
    }),
    [
      visible,
      offlineSession,
      unread,
      offline,
      memory,
      sendText,
      linkedContext,
      attachLinkedContext,
      clearLinkedContext,
      retryMessage,
      removeMessage,
      markRead,
      reconnect,
    ],
  );

  return (
    <ChatContext.Provider value={value}>
      <ChatUnreadContext.Provider value={unread}>
        <AskGodwitContext.Provider value={askGodwit}>{children}</AskGodwitContext.Provider>
      </ChatUnreadContext.Provider>
    </ChatContext.Provider>
  );
}

/** Null when chat is unavailable. */
export function useAskGodwit(): AskGodwit | null {
  return useContext(AskGodwitContext);
}

export function useChat(): ChatContextValue {
  return useContext(ChatContext);
}

/** Unread count only, so the tab bar ignores other chat updates. */
export function useChatUnread(): number {
  return useContext(ChatUnreadContext);
}
