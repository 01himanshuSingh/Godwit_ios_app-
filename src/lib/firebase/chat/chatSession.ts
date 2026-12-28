import { doc, getDoc, onSnapshot } from 'firebase/firestore';

import {
  assertChatSession,
  isChatSessionActive,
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

function readId(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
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
    throw new ChatError('session-changed', 'Your session has changed. Please sign in again.');
  }

  return {
    uid,
    adminId,
    clientId,
    // Preserve the stored value exactly for security-rule validation.
    clientName: typeof data.name === 'string' ? data.name : '',
  };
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
  const snap = await getDoc(doc(db, 'app_users', uid));

  if (getFirebaseAuth().currentUser?.uid !== uid) {
    throw new ChatError('session-changed', 'Your session has changed. Please sign in again.');
  }

  const session = registerVerifiedChatSession(
    parseAppUser(uid, snap.exists() ? snap.data() : undefined),
  );
  assertChatSession(session);
  return session;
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
    onInvalid(error);
  };

  const unsubscribe = onSnapshot(
    doc(db, 'app_users', s.uid),
    (snap) => {
      if (stopped) return;
      try {
        if (!isChatSessionActive(s)) {
          throw new ChatError('session-changed', 'Your session has changed. Please sign in again.');
        }
        const next = parseAppUser(s.uid, snap.exists() ? snap.data() : undefined);
        if (next.clientName !== s.clientName) {
          throw new ChatError(
            'session-changed',
            'Your account details have changed. Please reopen Messages.',
          );
        }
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
