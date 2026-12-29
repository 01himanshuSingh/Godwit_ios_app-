import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import type { ChatMemory } from '@/features/messages/chatMemory';
import { buildChatTimeline, mergeChatMessages } from '@/features/messages/data/mapChatMessage';
import { useChat } from '@/features/messages/providers/ChatProvider';
import {
  getChatErrorKind,
  getChatErrorMessage,
  listenLatestMessages,
  loadOlderMessages,
  logChatError,
} from '@/lib/firebase/chat/chatRepository';
import type {
  ChatErrorKind,
  ChatMessage,
  ChatMessageCursor,
  ChatMessagePage,
  ChatSession,
} from '@/lib/firebase/chat/chatTypes';
import { localChatFileUri } from '@/lib/firebase/chat/chatUpload';

type HistoryState = {
  session: ChatSession | null;
  messages: ChatMessage[];
  cursor: ChatMessageCursor | null;
  hasMore: boolean;
  loading: boolean;
  loadingOlder: boolean;
  error: string | null;
  errorKind: ChatErrorKind | null;
  olderError: string | null;
  /** False until the server confirms the history; an empty offline cache proves nothing. */
  confirmed: boolean;
};

/**
 * Apply a live page. Messages inside the live window that the server no longer returns
 * (for example, changed to internal) are dropped; older loaded history is kept.
 */
function applyLivePage(previous: readonly ChatMessage[], page: ChatMessagePage): ChatMessage[] {
  if (page.fromCache) return mergeChatMessages(previous, page.messages);
  if (!page.hasMore) return mergeChatMessages([], page.messages);

  const oldestMs = page.messages[page.messages.length - 1]?.createdAtMs;
  if (oldestMs == null) return mergeChatMessages(previous, page.messages);
  const older = previous.filter(
    (message) => message.createdAtMs !== null && message.createdAtMs <= oldestMs,
  );
  return mergeChatMessages(older, page.messages);
}

function initialState(session: ChatSession | null): HistoryState {
  return {
    session,
    messages: [],
    cursor: null,
    hasMore: false,
    loading: Boolean(session),
    loadingOlder: false,
    error: null,
    errorKind: null,
    olderError: null,
    confirmed: false,
  };
}

function restoreState(session: ChatSession | null, memory: ChatMemory): HistoryState {
  const saved = memory.getHistory(session);
  return saved
    ? { ...initialState(session), ...saved, loading: false, confirmed: true }
    : initialState(session);
}

/** Live newest messages plus cursor-based history for the active Messages screen. */
export function useChatMessages(session: ChatSession | null, active: boolean) {
  const { outbox, recent, offline, offlineSession, memory } = useChat();
  const [state, setState] = useState<HistoryState>(() => restoreState(session, memory));
  const [revision, setRevision] = useState(0);
  const stateRef = useRef<HistoryState>(state);
  const generationRef = useRef(0);
  const listeningRef = useRef(false);

  const commit = useCallback(
    (next: HistoryState) => {
      stateRef.current = next;
      setState(next);
      if (next.session && next.confirmed) {
        memory.saveHistory({
          session: next.session,
          messages: next.messages,
          cursor: next.cursor,
          hasMore: next.hasMore,
        });
      }
    },
    [memory],
  );

  useEffect(() => {
    const generation = ++generationRef.current;
    listeningRef.current = false;

    if (!session || !active || offlineSession) return;

    // Retained history is merged only if the first live window overlaps it.
    let received = false;
    let unsubscribe: (() => void) | undefined;
    const isCurrent = () => generationRef.current === generation;

    try {
      unsubscribe = listenLatestMessages(
        session,
        (page) => {
          if (!isCurrent()) return;
          listeningRef.current = true;
          const prev = stateRef.current;

          // Chat uses an in-memory cache, so an offline listener starts empty. Keep what is
          // already on screen and wait for the server instead of showing an empty conversation.
          if (page.fromCache && page.messages.length === 0) {
            commit({
              ...(prev.session === session ? prev : initialState(session)),
              loading: false,
            });
            return;
          }

          const previousIds = new Set(prev.messages.map((message) => message.messageId));
          const overlaps = page.messages.some((message) => previousIds.has(message.messageId));

          const canMerge = prev.session === session && (received || (overlaps && prev.confirmed));

          if (!canMerge || (!overlaps && page.hasMore)) {
            received = true;
            commit({
              session,
              messages: mergeChatMessages([], page.messages),
              cursor: page.nextCursor,
              hasMore: page.hasMore,
              loading: false,
              loadingOlder: false,
              error: null,
              errorKind: null,
              olderError: null,
              confirmed: !page.fromCache,
            });
            return;
          }

          received = true;
          const complete = !page.fromCache && !page.hasMore;
          commit({
            ...prev,
            messages: applyLivePage(prev.messages, page),
            cursor: complete ? page.nextCursor : (prev.cursor ?? page.nextCursor),
            hasMore: complete ? false : prev.cursor ? prev.hasMore : page.hasMore,
            loading: false,
            error: null,
            errorKind: null,
            confirmed: prev.confirmed || !page.fromCache,
          });
        },
        (error) => {
          if (!isCurrent()) return;
          listeningRef.current = false;
          logChatError('messages', error);
          const kind = getChatErrorKind(error);
          if (kind === 'permission' || kind === 'auth') {
            memory.clearHistory();
            commit({
              ...initialState(session),
              loading: false,
              error: getChatErrorMessage(error),
              errorKind: kind,
            });
            return;
          }
          const prev = stateRef.current;
          commit({
            ...(prev.session === session ? prev : initialState(session)),
            loading: false,
            loadingOlder: false,
            error: getChatErrorMessage(error),
            errorKind: kind,
          });
        },
      );
    } catch (error) {
      queueMicrotask(() => {
        if (!isCurrent()) return;
        commit({
          ...initialState(session),
          loading: false,
          error: getChatErrorMessage(error),
          errorKind: getChatErrorKind(error),
        });
      });
    }

    return () => {
      unsubscribe?.();
      listeningRef.current = false;
      generationRef.current += 1;
      if (stateRef.current.loadingOlder) {
        stateRef.current = { ...stateRef.current, loadingOlder: false };
      }
    };
  }, [session, active, offlineSession, revision, commit, memory]);

  const loadMore = useCallback(async () => {
    const current = stateRef.current;
    if (
      !session ||
      !listeningRef.current ||
      current.session !== session ||
      !current.cursor ||
      !current.hasMore ||
      current.loadingOlder
    ) {
      return;
    }

    const generation = generationRef.current;
    const cursor = current.cursor;
    commit({ ...current, loadingOlder: true, olderError: null });

    try {
      const page = await loadOlderMessages(session, cursor);
      if (generationRef.current !== generation) return;
      const latest = stateRef.current;
      // The live window may have reset while this page was loading.
      if (latest.session !== session || latest.cursor !== cursor) {
        commit({ ...latest, loadingOlder: false });
        return;
      }
      commit({
        ...latest,
        messages: mergeChatMessages(page.messages, latest.messages),
        cursor: page.nextCursor ?? latest.cursor,
        hasMore: page.hasMore,
        loadingOlder: false,
      });
    } catch (error) {
      if (generationRef.current !== generation) return;
      logChatError('older-messages', error);
      commit({
        ...stateRef.current,
        loadingOlder: false,
        olderError: getChatErrorMessage(error),
      });
    }
  }, [commit, session]);

  const retry = useCallback(() => setRevision((value) => value + 1), []);

  const current = state.session === session ? state : null;
  const messages = useMemo(() => current?.messages ?? [], [current]);

  const timeline = useMemo(() => {
    if (!session) return [];
    const savedIds = new Set(messages.map((message) => message.messageId));
    const queuedIds = new Set(outbox.map((message) => message.messageId));
    const sentPending = recent.filter(
      (message) => !savedIds.has(message.messageId) && !queuedIds.has(message.messageId),
    );

    // Only retain recently sent items that are newer than the current live history.
    const newestSaved = messages[messages.length - 1]?.createdAtMs ?? 0;
    const relevantSent = sentPending.filter(
      (message) => messages.length === 0 || message.localCreatedAtMs >= newestSaved - 60_000,
    );

    const items = buildChatTimeline(messages, [...relevantSent, ...outbox], (item, file) =>
      queuedIds.has(item.messageId) ? localChatFileUri(item.messageId, file) : '',
    );
    const sentIds = new Set(relevantSent.map((message) => message.messageId));
    // The queue sends in order, so items behind a failed message are waiting, not sending.
    const waitingIds = new Set(
      outbox
        .filter(
          (message, index) =>
            message.state === 'sending' && (offline || offlineSession || index > 0),
        )
        .map((message) => message.messageId),
    );
    return items.map((item) => {
      if (sentIds.has(item.id)) return { ...item, deliveryStatus: 'sent' as const };
      if (waitingIds.has(item.id) && item.deliveryStatus === 'sending' && !savedIds.has(item.id)) {
        return { ...item, deliveryStatus: 'waiting' as const };
      }
      return item;
    });
  }, [messages, offline, offlineSession, outbox, recent, session]);

  return {
    messages,
    timeline,
    loading: offlineSession ? false : current ? current.loading : Boolean(session),
    loadingOlder: current?.loadingOlder ?? false,
    hasMore: current?.hasMore ?? false,
    error: current?.error ?? null,
    errorKind: current?.errorKind ?? null,
    confirmed: current?.confirmed ?? false,
    olderError: current?.olderError ?? null,
    loadMore,
    retry,
  };
}
