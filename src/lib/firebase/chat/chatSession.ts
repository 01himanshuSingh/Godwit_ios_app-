import AsyncStorage from '@react-native-async-storage/async-storage';
import { doc, getDocFromServer, onSnapshot } from 'firebase/firestore';

import {
  assertChatSession,
  assertLocalChatSession,
  isChatSessionActive,
  isValidChatPathSegment,
  registerOfflineChatSession,
  registerVerifiedChatSession,
  revokeChatSession,
} from '@/lib/firebase/chat/chatPaths';
import { ChatError, type ChatSession } from '@/lib/firebase/chat/chatTypes';
import { getFirebaseAuth } from '@/lib/firebase/firebaseAuth';
import { db } from '@/lib/firebase/firestore';
import {
  getActiveClientProfileSync,
  hydrateActiveClientProfile,
} from '@/lib/session/activeClientProfile';

const CACHE_PREFIX = 'chat-session:';

function cacheKey(uid: string): string {
  return `${CACHE_PREFIX}${encodeURIComponent(uid)}`;
}

function readId(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function sessionChanged(): ChatError {
  return new ChatError('session-changed', 'Your session has changed. Please sign in again.');
}

function parseAppUser(uid: string, data: Record<string, unknown> | undefined): ChatSession {
  if (!data || data.role !== 'client' || data.status !== 'active') {
    throw new ChatError('access-denied', 'Messages are not available for this account.');
  }

  const adminId = readId(data.adminId);
  const clientId = readId(data.clientId);
  if (!adminId || !clientId) {
    throw new ChatError('access-denied', 'No Godwit client account was found for Messages.');
  }

  const profile = getActiveClientProfileSync();
  if (!profile || profile.adminId !== adminId || profile.clientId !== clientId) {
    throw sessionChanged();
  }

  return { uid, adminId, clientId };
}

/** Remove every cached chat session from this device. */
export async function clearCachedChatSessions(): Promise<void> {
  try {
    const keys = (await AsyncStorage.getAllKeys()).filter((key) => key.startsWith(CACHE_PREFIX));
    if (keys.length) await AsyncStorage.multiRemove(keys);
  } catch {
    // A leftover entry is unusable without the same signed-in Firebase user.
  }
}

async function cacheChatSession(s: ChatSession): Promise<void> {
  await clearCachedChatSessions();
  try {
    await AsyncStorage.setItem(
      cacheKey(s.uid),
      JSON.stringify({ uid: s.uid, adminId: s.adminId, clientId: s.clientId }),
    );
  } catch {
    // The cache only helps an offline start; chat works without it.
  }
}

/**
 * Resolve chat identity exclusively from app_users/{uid}.
 * Development email fallback and testing-only sessions cannot start chat.
 */
export async function resolveChatSession(): Promise<ChatSession> {
  const user = getFirebaseAuth().currentUser;
  if (!user) {
    throw new ChatError('signed-out', 'Please sign in to use Messages.');
  }

  const uid = user.uid;
  await hydrateActiveClientProfile();
  // Only a server answer may verify the session or refresh the offline cache.
  const snap = await getDocFromServer(doc(db, 'app_users', uid));

  if (getFirebaseAuth().currentUser?.uid !== uid) throw sessionChanged();

  let parsed: ChatSession;
  try {
    parsed = parseAppUser(uid, snap.exists() ? snap.data() : undefined);
  } catch (error) {
    await clearCachedChatSessions();
    throw error;
  }

  await cacheChatSession(parsed);
  if (getFirebaseAuth().currentUser?.uid !== uid) {
    await clearCachedChatSessions();
    throw sessionChanged();
  }

  const session = registerVerifiedChatSession(parsed);
  assertChatSession(session);
  return session;
}

/**
 * Restore the last verified session for offline use. Call only after a network failure.
 * The result can read and extend the local outbox but cannot touch Firestore.
 */
export async function restoreCachedChatSession(): Promise<ChatSession | null> {
  const uid = getFirebaseAuth().currentUser?.uid;
  if (!uid) return null;

  try {
    const raw = await AsyncStorage.getItem(cacheKey(uid));
    if (!raw) return null;
    const cached = JSON.parse(raw) as Partial<ChatSession> | null;
    const adminId = readId(cached?.adminId);
    const clientId = readId(cached?.clientId);
    if (
      cached?.uid !== uid ||
      !isValidChatPathSegment(adminId) ||
      !isValidChatPathSegment(clientId)
    ) {
      return null;
    }
    const session = registerOfflineChatSession({ uid, adminId, clientId });
    assertLocalChatSession(session);
    return session;
  } catch {
    return null;
  }
}

/**
 * Watch the entitlement document. If access is removed or the identity changes,
 * revoke this session and notify the caller to stop all chat activity.
 */
export function listenChatSession(s: ChatSession, onInvalid: (error: Error) => void): () => void {
  assertChatSession(s);
  let stopped = false;

  const invalidate = (error: Error) => {
    if (stopped) return;
    stopped = true;
    revokeChatSession(s);
    unsubscribe();
    void clearCachedChatSessions();
    onInvalid(error);
  };

  const unsubscribe = onSnapshot(
    doc(db, 'app_users', s.uid),
    (snap) => {
      if (stopped) return;
      try {
        if (!isChatSessionActive(s)) throw sessionChanged();
        parseAppUser(s.uid, snap.exists() ? snap.data() : undefined);
      } catch (error) {
        invalidate(error instanceof Error ? error : new Error('Messages are unavailable.'));
      }
    },
    (error) => {
      if (error.code === 'permission-denied') {
        invalidate(error);
      } else if (!stopped) {
        onInvalid(error);
      }
    },
  );

  return () => {
    stopped = true;
    unsubscribe();
  };
}

export function getChatInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'G';
  const first = Array.from(parts[0])[0] ?? '';
  const last = parts.length > 1 ? (Array.from(parts[parts.length - 1])[0] ?? '') : '';
  const initials = `${first}${last}`.toUpperCase();
  // Some characters expand when uppercased; keep the stored value within two characters.
  return initials.length <= 2 ? initials : `${first}${last}`.slice(0, 2);
}
