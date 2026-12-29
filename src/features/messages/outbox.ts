import AsyncStorage from '@react-native-async-storage/async-storage';
import NetInfo from '@react-native-community/netinfo';

import {
  assertLocalChatSession,
  chatSessionKey,
  isChatSessionActive,
  isOfflineChatSession,
} from '@/lib/firebase/chat/chatPaths';
import {
  createOutgoingChatText,
  getChatErrorMessage,
  isRetryableChatError,
  logChatError,
  sendChatMessage,
} from '@/lib/firebase/chat/chatRepository';
import {
  ChatError,
  isAskableChatDomain,
  type ChatLinkedContext,
  type ChatPickedFile,
  type ChatSession,
  type ChatUploadFile,
} from '@/lib/firebase/chat/chatTypes';
import {
  cancelChatUploads,
  deleteStagedChatFiles,
  isChatUploadFile,
  pruneStagedChatFiles,
  stageChatFiles,
  uploadChatFiles,
} from '@/lib/firebase/chat/chatUpload';

export type QueuedChatMessage = {
  messageId: string;
  text: string;
  /** Missing on queues saved by older builds, which only sent text. */
  kind?: 'text' | 'media';
  files?: ChatUploadFile[];
  linkedContext?: ChatLinkedContext;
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
  /** Sent media messages with their uploaded URLs, because local copies are already gone. */
  sentMedia?: QueuedChatMessage[];
  retryAfterMs?: number;
};

export type ChatSendExtras = {
  files?: readonly ChatPickedFile[];
  linkedContext?: ChatLinkedContext | null;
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
    typeof item.attempts === 'number' &&
    (item.linkedContext === undefined ||
      (isAskableChatDomain(item.linkedContext?.domain) &&
        typeof item.linkedContext.entityId === 'string')) &&
    (item.kind === 'media'
      ? Array.isArray(item.files) && item.files.length > 0 && item.files.every(isChatUploadFile)
      : (item.kind === undefined || item.kind === 'text') && item.files === undefined)
  );
}

type ProgressListener = () => void;
const progress = new Map<string, number>();
const progressListeners = new Set<ProgressListener>();

function setProgress(messageId: string, fraction: number | null): void {
  // Whole steps of 5% keep re-renders down.
  const next = fraction === null ? undefined : Math.floor(fraction * 20) * 5;
  if (progress.get(messageId) === next) return;
  if (next === undefined) progress.delete(messageId);
  else progress.set(messageId, next);
  progressListeners.forEach((listener) => listener());
}

/** Upload progress in percent, or null when this message is not uploading. */
export function getChatUploadProgress(messageId: string): number | null {
  return progress.get(messageId) ?? null;
}

export function subscribeChatUploadProgress(listener: ProgressListener): () => void {
  progressListeners.add(listener);
  return () => {
    progressListeners.delete(listener);
  };
}

/** Remove local files that no stored queue refers to. Call inside the storage lock. */
async function pruneFiles(): Promise<void> {
  try {
    const keys = (await AsyncStorage.getAllKeys()).filter((key) => key.startsWith(PREFIX));
    const keep: string[] = [];
    for (const key of keys) {
      for (const item of await readKey(key)) {
        if (item.kind === 'media') keep.push(item.messageId);
      }
    }
    await pruneStagedChatFiles(keep);
  } catch {
    // Never delete files when the queues cannot be read.
  }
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
  assertLocalChatSession(s);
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
  assertLocalChatSession(s);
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
export async function enqueueChatText(
  s: ChatSession,
  text: string,
  extras: ChatSendExtras = {},
): Promise<QueuedChatMessage> {
  assertWritable(s);
  const picked = extras.files ?? [];
  const outgoing = createOutgoingChatText(s, text, {
    linkedContext: extras.linkedContext,
    hasFiles: picked.length > 0,
  });
  const item: QueuedChatMessage = {
    ...outgoing,
    localCreatedAtMs: Date.now(),
    state: 'sending',
    attempts: 0,
  };
  if (!picked.length) {
    await mutate(s, (messages) => [...messages, item]);
    return item;
  }

  const key = storageKey(s);
  const started = generation(key);
  const assertCurrent = () => {
    assertWritable(s);
    if (generation(key) !== started) {
      throw new ChatError('session-changed', 'Your session has changed. Please sign in again.');
    }
  };
  // Copy and persist under one lock, so cleanup cannot remove files that are being queued.
  return withStorageLock(async () => {
    assertCurrent();
    const current = await readKey(key);
    assertCurrent();
    const files = await stageChatFiles(s, item.messageId, picked);
    const media: QueuedChatMessage = { ...item, kind: 'media', files };
    try {
      assertCurrent();
      await writeKey(key, [...current, media]);
    } catch (error) {
      await deleteStagedChatFiles(item.messageId);
      throw error;
    }
    return media;
  });
}

/** Retry with the original ID and preserve the message's position in the queue. */
export async function retryChatMessage(s: ChatSession, messageId: string): Promise<void> {
  await mutate(s, (messages) =>
    messages.map((item) => {
      if (item.messageId !== messageId) return item;
      const next: QueuedChatMessage = { ...item, state: 'sending', attempts: 0 };
      delete next.errorCode;
      delete next.errorMessage;
      return next;
    }),
  );
}

/** Remove only a failed local message; an in-flight message may already be saved. */
export async function removeFailedChatMessage(s: ChatSession, messageId: string): Promise<void> {
  let hadFiles = false;
  await mutate(s, (messages) =>
    messages.filter((item) => {
      const remove = item.messageId === messageId && item.state === 'failed';
      if (remove && item.kind === 'media') hadFiles = true;
      return !remove;
    }),
  );
  if (hadFiles) await deleteStagedChatFiles(messageId);
}

/** Upload any files, then write the message. Returns the message as it was sent. */
async function deliver(
  s: ChatSession,
  item: QueuedChatMessage,
  started: number,
): Promise<QueuedChatMessage> {
  const base = {
    messageId: item.messageId,
    text: item.text,
    ...(item.linkedContext ? { linkedContext: item.linkedContext } : {}),
  };
  if (item.kind !== 'media' || !item.files) {
    await sendChatMessage(s, base);
    return item;
  }

  let files = item.files;
  setProgress(item.messageId, 0);
  try {
    const attachments = await uploadChatFiles(s, item.messageId, files, {
      onProgress: (fraction) => setProgress(item.messageId, fraction),
      onUploaded: async (fileId, url) => {
        files = files.map((file) => (file.id === fileId ? { ...file, url } : file));
        await mutate(
          s,
          (current) =>
            current.map((queued) =>
              queued.messageId === item.messageId ? { ...queued, files } : queued,
            ),
          started,
        );
      },
    });
    await sendChatMessage(s, { ...base, attachments });
    return { ...item, files };
  } finally {
    setProgress(item.messageId, null);
  }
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

/** Exponential backoff with jitter, so devices do not all retry at the same moment. */
export function chatRetryDelay(attempts: number, random: number = Math.random()): number {
  const ceiling = Math.min(MAX_BACKOFF_MS, 1000 * 2 ** Math.max(0, Math.min(attempts - 1, 6)));
  return Math.round(ceiling / 2 + (ceiling / 2) * random);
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
  const sentMedia: QueuedChatMessage[] = [];
  const active = () => generation(key) === started && !suspended.has(key) && isChatSessionActive(s);
  const result = await deliverAll(s, started, active, sentIds, sentMedia);
  return sentMedia.length ? { ...result, sentMedia } : result;
}

async function deliverAll(
  s: ChatSession,
  started: number,
  active: () => boolean,
  sentIds: string[],
  sentMedia: QueuedChatMessage[],
): Promise<ChatFlushResult> {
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

      let sent: QueuedChatMessage;
      try {
        sent = await deliver(s, item, started);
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
          return { status: 'retry', sentIds, retryAfterMs: chatRetryDelay(attempts) };
        }
        logChatError('send', error);
        return { status: 'blocked', sentIds };
      }

      if (!active()) return { status: 'stopped', sentIds };

      await mutate(
        s,
        (current) => current.filter((queued) => queued.messageId !== item.messageId),
        started,
      );
      sentIds.push(item.messageId);
      if (item.kind === 'media') {
        sentMedia.push(sent);
        await deleteStagedChatFiles(item.messageId);
      }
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
  // A cached session may queue messages but must be verified before any are sent.
  if (isOfflineChatSession(s)) {
    return Promise.resolve({ status: 'offline', sentIds: [] });
  }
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
    const sentMedia: QueuedChatMessage[] = [];

    try {
      do {
        reruns.delete(key);
        result = await runFlush(session);
        sentIds.push(...result.sentIds);
        sentMedia.push(...(result.sentMedia ?? []));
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

    return { ...result, sentIds, ...(sentMedia.length ? { sentMedia } : {}) };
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
  cancelChatUploads();

  await withStorageLock(async () => {
    await writeKey(key, []);
    await pruneFiles();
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
      if (flushes.has(key)) cancelChatUploads();
      await writeKey(key, []);
    }
    await pruneFiles();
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
      if (flushes.has(key)) cancelChatUploads();
      await writeKey(key, []);
    }
    await pruneFiles();
  });
}
