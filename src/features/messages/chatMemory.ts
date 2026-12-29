import type {
  ChatMessage,
  ChatMessageCursor,
  ChatPickedFile,
  ChatSession,
} from '@/lib/firebase/chat/chatTypes';

export const CHAT_MEMORY_LIMIT = 300;

export type ChatHistorySnapshot = {
  session: ChatSession;
  messages: ChatMessage[];
  cursor: ChatMessageCursor | null;
  hasMore: boolean;
};

/** Non-reactive, in-memory state that outlives the Messages screen for one signed-in account. */
export type ChatMemory = {
  getDraft: () => string;
  setDraft: (text: string) => void;
  getDraftFiles: () => readonly ChatPickedFile[];
  setDraftFiles: (files: readonly ChatPickedFile[]) => void;
  getHistory: (session: ChatSession | null) => ChatHistorySnapshot | null;
  saveHistory: (snapshot: ChatHistorySnapshot) => void;
  clearHistory: () => void;
  clear: () => void;
};

/** One shared store that empties itself whenever a different account uses it. */
export function createChatMemoryScope(): {
  forOwner: (owner: string | null) => ChatMemory;
  clear: () => void;
} {
  const store = createChatMemory();
  let current: string | null = null;

  return {
    clear: () => store.clear(),
    forOwner: (owner) => {
      const claim = () => {
        if (current !== owner) {
          store.clear();
          current = owner;
        }
        return store;
      };
      return {
        getDraft: () => claim().getDraft(),
        setDraft: (text) => {
          if (current === owner) store.setDraft(text);
        },
        getDraftFiles: () => claim().getDraftFiles(),
        setDraftFiles: (files) => {
          if (current === owner) store.setDraftFiles(files);
        },
        getHistory: (session) => claim().getHistory(session),
        saveHistory: (snapshot) => {
          if (current === owner) store.saveHistory(snapshot);
        },
        clearHistory: () => {
          if (current === owner) store.clearHistory();
        },
        clear: () => {
          if (current === owner) store.clear();
        },
      };
    },
  };
}

export function createChatMemory(): ChatMemory {
  let draft = '';
  let draftFiles: readonly ChatPickedFile[] = [];
  let history: ChatHistorySnapshot | null = null;

  return {
    getDraftFiles: () => draftFiles,
    setDraftFiles: (files) => {
      draftFiles = files;
    },
    getDraft: () => draft,
    setDraft: (text) => {
      draft = text;
    },
    getHistory: (session) => (session && history?.session === session ? history : null),
    saveHistory: (snapshot) => {
      if (snapshot.messages.length <= CHAT_MEMORY_LIMIT) {
        history = snapshot;
        return;
      }
      const messages = snapshot.messages.slice(-CHAT_MEMORY_LIMIT);
      history = { ...snapshot, messages, cursor: messages[0].cursor, hasMore: true };
    },
    clearHistory: () => {
      history = null;
    },
    clear: () => {
      draft = '';
      draftFiles = [];
      history = null;
    },
  };
}
