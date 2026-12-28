import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { buildChatTimeline, mergeChatMessages } from '@/features/messages/data/mapChatMessage';
import { useChat } from '@/features/messages/providers/ChatProvider';
import {
  getChatErrorMessage,
  listenLatestMessages,
  loadOlderMessages,
} from '@/lib/firebase/chat/chatRepository';
import { getChatInitials } from '@/lib/firebase/chat/chatSession';
import type { ChatMessage, ChatMessageCursor, ChatSession } from '@/lib/firebase/chat/chatTypes';

type HistoryState = {
  session: ChatSession | null;
  messages: ChatMessage[];
  cursor: ChatMessageCursor | null;
  hasMore: boolean;
  loading: boolean;
  loadingOlder: boolean;
  error: string | null;
  olderError: string | null;
};

function initialState(session: ChatSession | null): HistoryState {
  return {
    session,
    messages: [],
    cursor: null,
    hasMore: false,
    loading: Boolean(session),
    loadingOlder: false,
    error: null,
    olderError: null,
  };
}

/** Live newest messages plus cursor-based history for the active Messages screen. */
export function useChatMessages(session: ChatSession | null, active: boolean) {
  const { outbox, recent } = useChat();
  const [state, setState] = useState<HistoryState>(() => initialState(session));
  const [revision, setRevision] = useState(0);
  const stateRef = useRef<HistoryState>(initialState(session));
  const generationRef = useRef(0);
  const listeningRef = useRef(false);

  const commit = useCallback((next: HistoryState) => {
    stateRef.current = next;
    setState(next);
  }, []);

  useEffect(() => {
    const generation = ++generationRef.current;
    listeningRef.current = false;

    if (!session || !active) return;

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
          const previousIds = new Set(prev.messages.map((message) => message.messageId));
          const overlaps = page.messages.some((message) => previousIds.has(message.messageId));

          if (!received || prev.session !== session || (!overlaps && page.hasMore)) {
            received = true;
            commit({
              session,
              messages: mergeChatMessages([], page.messages),
              cursor: page.nextCursor,
              hasMore: page.hasMore,
              loading: false,
              loadingOlder: false,
              error: null,
              olderError: null,
            });
            return;
          }

          commit({
            ...prev,
            messages: mergeChatMessages(prev.messages, page.messages),
            cursor: prev.cursor ?? page.nextCursor,
            hasMore: prev.cursor ? prev.hasMore : page.hasMore,
            loading: false,
            error: null,
          });
        },
        (error) => {
          if (!isCurrent()) return;
          listeningRef.current = false;
          const prev = stateRef.current;
          commit({
            ...(prev.session === session ? prev : initialState(session)),
            loading: false,
            loadingOlder: false,
            error: getChatErrorMessage(error),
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
  }, [session, active, revision, commit]);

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

    const items = buildChatTimeline(
      messages,
      [...relevantSent, ...outbox],
      session,
      getChatInitials(session.clientName),
    );
    const sentIds = new Set(relevantSent.map((message) => message.messageId));
    return items.map((item) =>
      sentIds.has(item.id) ? { ...item, deliveryStatus: 'sent' as const } : item,
    );
  }, [messages, outbox, recent, session]);

  return {
    messages,
    timeline,
    loading: current ? current.loading : Boolean(session),
    loadingOlder: current?.loadingOlder ?? false,
    hasMore: current?.hasMore ?? false,
    error: current?.error ?? null,
    olderError: current?.olderError ?? null,
    loadMore,
    retry,
  };
}
