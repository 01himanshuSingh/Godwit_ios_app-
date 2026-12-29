import AsyncStorage from '@react-native-async-storage/async-storage';
import NetInfo from '@react-native-community/netinfo';

import {
  assertChatSession,
  chatSessionKey,
  isChatSessionActive,
} from '@/lib/firebase/chat/chatPaths';
import {
  createOutgoingChatText,
  getChatErrorMessage,
  isRetryableChatError,
  sendChatText,
} from '@/lib/firebase/chat/chatRepository';
import { ChatError, type ChatSession } from '@/lib/firebase/chat/chatTypes';

export type QueuedChatMessage = {
  messageId: string;
  text: string;
  /** Local time used only to display an unsent message. */
  localCreatedAtMs: number;
  state: 'sending' | 'failed';
  attempts: number;
  errorCode?: string;
  errorMessage?: string;
};

export type ChatFlushResult = {
  status: 'idle' | 'offline' | 'retry' | 'blocked' | 'stopped';
  sentIds: string[];
  retryAfterMs?: number;
};

const PREFIX = 'chat-outbox:';
const MAX_BACKOFF_MS = 60_000;

type Listener = (messages: readonly QueuedChatMessage[]) => void;

const listeners = new Map<string, Set<Listener>>();
const generations = new Map<string, number>();
const suspended = new Set<string>();
const flushes = new Map<string, Promise<ChatFlushResult>>();
const reruns = new Map<string, ChatSession>();

let storageLock: Promise<unknown> = Promise.resolve();

function storageKey(s: ChatSession): string {
  return `${PREFIX}${chatSessionKey(s)}`;
}

function generation(key: string): number {
  return generations.get(key) ?? 0;
}

function withStorageLock<T>(task: () => Promise<T>): Promise<T> {
  const next = storageLock.then(task, task);
  storageLock = next.catch(() => undefined);
  return next;
}

function isQueuedMessage(value: unknown): value is QueuedChatMessage {
  if (!value || typeof value !== 'object') return false;
  const item = value as Partial<QueuedChatMessage>;
  return (
    typeof item.messageId === 'string' &&
    item.messageId.length > 0 &&
    typeof item.text === 'string' &&
    typeof item.localCreatedAtMs === 'number' &&
    (item.state === 'sending' || item.state === 'failed') &&
    typeof item.attempts === 'number'
  );
}

async function readKey(key: string): Promise<QueuedChatMessage[]> {
  let raw: string | null;
  try {
    raw = await AsyncStorage.getItem(key);
  } catch {
    // A failed read must not overwrite messages that are still stored.
    throw new ChatError('outbox-storage', 'Couldn’t read your unsent messages on this device.');
  }
  if (raw === null) return [];

  // Keep every valid entry. Damaged data must not block sending permanently.
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter(isQueuedMessage) : [];
  } catch {
    return [];
  }
}

function notify(key: string, messages: readonly QueuedChatMessage[]): void {
  for (const listener of listeners.get(key) ?? []) {
    try {
      listener(messages);
    } catch {
      // A subscriber must not interrupt queue persistence or delivery.
    }
  }
}

async function writeKey(key: string, messages: QueuedChatMessage[]): Promise<void> {
  try {
    if (messages.length === 0) {
      await AsyncStorage.removeItem(key);
    } else {
      await AsyncStorage.setItem(key, JSON.stringify(messages));
    }
  } catch {
    throw new ChatError('outbox-storage', 'Couldn’t save your unsent messages on this device.');
  }
  notify(key, messages);
}

function assertWritable(s: ChatSession): void {
  assertChatSession(s);
  if (suspended.has(storageKey(s))) {
    throw new ChatError('session-changed', 'Your session has changed. Please sign in again.');
  }
}

function mutate(
  s: ChatSession,
  change: (messages: QueuedChatMessage[]) => QueuedChatMessage[],
  expectedGeneration = generation(storageKey(s)),
): Promise<QueuedChatMessage[]> {
  const key = storageKey(s);
  return withStorageLock(async () => {
    assertWritable(s);
    if (generation(key) !== expectedGeneration) {
      throw new ChatError('session-changed', 'Your session has changed. Please sign in again.');
    }
    const current = await readKey(key);
    assertWritable(s);
    if (generation(key) !== expectedGeneration) {
      throw new ChatError('session-changed', 'Your session has changed. Please sign in again.');
    }
    const next = change(current);
    await writeKey(key, next);
    return next;
  });
}

/** Re-enable the queue when a verified session starts after logout or cancellation. */
export function activateChatOutbox(s: ChatSession): void {
  assertChatSession(s);
  suspended.delete(storageKey(s));
}

export async function readChatOutbox(s: ChatSession): Promise<QueuedChatMessage[]> {
  assertWritable(s);
  const key = storageKey(s);
  return withStorageLock(async () => {
    assertWritable(s);
    const messages = await readKey(key);
    assertWritable(s);
    return messages;
  });
}

export function subscribeChatOutbox(
  s: ChatSession,
  listener: Listener,
  onError?: (error: Error) => void,
): () => void {
  assertWritable(s);
  const key = storageKey(s);
  let active = true;
  let receivedUpdate = false;

  const wrapped: Listener = (messages) => {
    if (!active) return;
    receivedUpdate = true;
    listener(messages);
  };

  const set = listeners.get(key) ?? new Set<Listener>();
  set.add(wrapped);
  listeners.set(key, set);

  void readChatOutbox(s)
    .then((messages) => {
      if (active && !receivedUpdate) listener(messages);
    })
    .catch((error: unknown) => {
      if (active) {
        onError?.(error instanceof Error ? error : new Error('Couldn’t load unsent messages.'));
      }
    });

  return () => {
    active = false;
    const current = listeners.get(key);
    current?.delete(wrapped);
    if (current?.size === 0) listeners.delete(key);
  };
}

/** Persist before clearing the composer. The caller then invokes flushChatOutbox. */
export async function enqueueChatText(s: ChatSession, text: string): Promise<QueuedChatMessage> {
  assertWritable(s);
  const outgoing = createOutgoingChatText(s, text);
  const item: QueuedChatMessage = {
    ...outgoing,
    localCreatedAtMs: Date.now(),
    state: 'sending',
    attempts: 0,
  };
  await mutate(s, (messages) => [...messages, item]);
  return item;
}

/** Retry with the original ID and preserve the message's position in the queue. */
export async function retryChatMessage(s: ChatSession, messageId: string): Promise<void> {
  await mutate(s, (messages) =>
    messages.map((item) => {
      if (item.messageId !== messageId) return item;
      return {
        messageId: item.messageId,
        text: item.text,
        localCreatedAtMs: item.localCreatedAtMs,
        state: 'sending',
        attempts: 0,
      };
    }),
  );
}

/** Remove only a failed local message; an in-flight message may already be saved. */
export async function removeFailedChatMessage(s: ChatSession, messageId: string): Promise<void> {
  await mutate(s, (messages) =>
    messages.filter((item) => !(item.messageId === messageId && item.state === 'failed')),
  );
}

async function isOffline(): Promise<boolean> {
  try {
    const state = await NetInfo.fetch();
    return state.isConnected === false || state.isInternetReachable === false;
  } catch {
    // Let Firestore determine connectivity if NetInfo is unavailable.
    return false;
  }
}

function backoff(attempts: number): number {
  return Math.min(MAX_BACKOFF_MS, 1000 * 2 ** Math.max(0, Math.min(attempts - 1, 6)));
}

function errorCode(error: unknown): string {
  if (error && typeof error === 'object' && 'code' in error && typeof error.code === 'string') {
    return error.code;
  }
  return 'unknown';
}

async function runFlush(s: ChatSession): Promise<ChatFlushResult> {
  const key = storageKey(s);
  const started = generation(key);
  const sentIds: string[] = [];
  const active = () => generation(key) === started && !suspended.has(key) && isChatSessionActive(s);

  try {
    while (active()) {
      const messages = await readChatOutbox(s);
      if (!active()) break;

      const item = messages[0];
      if (!item) return { status: 'idle', sentIds };

      // Preserve ordering: later messages wait until the failed message is retried or removed.
      if (item.state === 'failed') return { status: 'blocked', sentIds };

      if (await isOffline()) return { status: active() ? 'offline' : 'stopped', sentIds };
      if (!active()) break;

      try {
        await sendChatText(s, { messageId: item.messageId, text: item.text });
      } catch (error) {
        if (!active()) return { status: 'stopped', sentIds };

        if (
          error instanceof ChatError &&
          (error.code === 'session-changed' || error.code === 'signed-out')
        ) {
          return { status: 'stopped', sentIds };
        }

        const retryable = isRetryableChatError(error);
        const attempts = item.attempts + 1;
        await mutate(
          s,
          (current) =>
            current.map((queued) =>
              queued.messageId === item.messageId
                ? {
                    ...queued,
                    attempts,
                    state: retryable ? 'sending' : 'failed',
                    errorCode: errorCode(error),
                    errorMessage: getChatErrorMessage(error),
                  }
                : queued,
            ),
          started,
        );

        if (retryable) {
          return { status: 'retry', sentIds, retryAfterMs: backoff(attempts) };
        }
        return { status: 'blocked', sentIds };
      }

      if (!active()) return { status: 'stopped', sentIds };

      await mutate(
        s,
        (current) => current.filter((queued) => queued.messageId !== item.messageId),
        started,
      );
      sentIds.push(item.messageId);
    }
  } catch (error) {
    if (!active()) return { status: 'stopped', sentIds };
    throw error;
  }

  return { status: 'stopped', sentIds };
}

/**
 * Send queued messages in order. Concurrent calls share one process per session.
 * On 'retry', the caller should schedule another flush after retryAfterMs.
 */
export function flushChatOutbox(s: ChatSession): Promise<ChatFlushResult> {
  const key = storageKey(s);
  if (suspended.has(key) || !isChatSessionActive(s)) {
    return Promise.resolve({ status: 'stopped', sentIds: [] });
  }

  const running = flushes.get(key);
  if (running) {
    reruns.set(key, s);
    return running;
  }

  const task = (async () => {
    let session = s;
    let result: ChatFlushResult = { status: 'idle', sentIds: [] };
    const sentIds: string[] = [];

    try {
      do {
        reruns.delete(key);
        result = await runFlush(session);
        sentIds.push(...result.sentIds);
        const next = reruns.get(key);
        if (!next) break;
        // A new session may have started after the previous session was cleared.
        if (result.status === 'stopped' && isChatSessionActive(next) && !suspended.has(key)) {
          session = next;
          continue;
        }
        // Avoid an immediate retry loop after a network or permanent failure.
        if (result.status !== 'idle') break;
        session = next;
      } while (true);
    } finally {
      flushes.delete(key);
      reruns.delete(key);
    }

    return { ...result, sentIds };
  })();

  flushes.set(key, task);
  return task;
}

/**
 * Clear this account's local queue during logout or account switching.
 * Works even if Firebase has already signed out. In-flight work cannot restore the queue.
 */
export async function clearChatOutbox(s: ChatSession): Promise<void> {
  const key = storageKey(s);
  suspended.add(key);
  generations.set(key, generation(key) + 1);
  reruns.delete(key);

  await withStorageLock(async () => {
    await writeKey(key, []);
  });
}

/** Clear all chat queues belonging to a Firebase user, including switched client accounts. */
export async function clearChatOutboxesForUser(uid: string): Promise<void> {
  const prefix = `${PREFIX}${encodeURIComponent(uid)}:`;
  await withStorageLock(async () => {
    const keys = (await AsyncStorage.getAllKeys()).filter((key) => key.startsWith(prefix));
    for (const key of new Set([
      ...keys,
      ...Array.from(listeners.keys()),
      ...Array.from(flushes.keys()),
    ])) {
      if (!key.startsWith(prefix)) continue;
      suspended.add(key);
      generations.set(key, generation(key) + 1);
      reruns.delete(key);
      await writeKey(key, []);
    }
  });
}

/** Remove persisted queues that do not belong to the current authenticated account. */
export async function purgeOtherChatOutboxes(current: ChatSession | null): Promise<void> {
  const keep = current ? storageKey(current) : null;
  await withStorageLock(async () => {
    const stored = await AsyncStorage.getAllKeys();
    const keys = new Set([
      ...stored,
      ...Array.from(listeners.keys()),
      ...Array.from(flushes.keys()),
    ]);
    for (const key of keys) {
      if (!key.startsWith(PREFIX) || key === keep) continue;
      suspended.add(key);
      generations.set(key, generation(key) + 1);
      reruns.delete(key);
      await writeKey(key, []);
    }
  });
}
