import { collection, doc } from 'firebase/firestore';

import { ChatError, type ChatSession } from '@/lib/firebase/chat/chatTypes';
import { getFirebaseAuth } from '@/lib/firebase/firebaseAuth';
import { db } from '@/lib/firebase/firestore';
import { getActiveClientProfileSync } from '@/lib/session/activeClientProfile';

const verifiedSessions = new WeakSet<object>();
/** Restored from the device cache while offline. Allowed to use the local outbox only. */
const offlineSessions = new WeakSet<object>();

export function isValidChatPathSegment(value: string): boolean {
  return (
    value.length > 0 &&
    value !== '.' &&
    value !== '..' &&
    !value.includes('/') &&
    !/^__.*__$/.test(value)
  );
}

function assertPathSegment(value: string): void {
  if (!isValidChatPathSegment(value)) {
    throw new ChatError('invalid-session', 'The chat account details are invalid.');
  }
}

export function chatSessionKey(s: Pick<ChatSession, 'uid' | 'adminId' | 'clientId'>): string {
  return [s.uid, s.adminId, s.clientId].map(encodeURIComponent).join(':');
}

export function isSameChatSession(a: ChatSession | null, b: ChatSession | null): boolean {
  if (!a || !b) return a === b;
  return a.uid === b.uid && a.adminId === b.adminId && a.clientId === b.clientId;
}

function freezeSession(input: ChatSession): ChatSession {
  assertPathSegment(input.uid);
  assertPathSegment(input.adminId);
  assertPathSegment(input.clientId);
  return Object.freeze({ uid: input.uid, adminId: input.adminId, clientId: input.clientId });
}

/** Called only after the session has been resolved from app_users/{uid}. */
export function registerVerifiedChatSession(input: ChatSession): ChatSession {
  const session = freezeSession(input);
  verifiedSessions.add(session);
  return session;
}

export function registerOfflineChatSession(input: ChatSession): ChatSession {
  const session = freezeSession(input);
  offlineSessions.add(session);
  return session;
}

export function isOfflineChatSession(s: ChatSession | null): boolean {
  return Boolean(s && offlineSessions.has(s));
}

export function revokeChatSession(s: ChatSession): void {
  verifiedSessions.delete(s);
  offlineSessions.delete(s);
}

function assertMatches(s: ChatSession, registered: boolean): void {
  const user = getFirebaseAuth().currentUser;
  if (!user) {
    throw new ChatError('signed-out', 'Please sign in to use Messages.');
  }

  const profile = getActiveClientProfileSync();
  if (
    !registered ||
    user.uid !== s.uid ||
    !profile ||
    profile.adminId !== s.adminId ||
    profile.clientId !== s.clientId
  ) {
    throw new ChatError('session-changed', 'Your session has changed. Please sign in again.');
  }
}

/** Required for every Firestore operation. */
export function assertChatSession(s: ChatSession): void {
  assertMatches(s, verifiedSessions.has(s));
}

/** Required for local outbox access. */
export function assertLocalChatSession(s: ChatSession): void {
  assertMatches(s, verifiedSessions.has(s) || offlineSessions.has(s));
}

export function isChatSessionActive(s: ChatSession): boolean {
  try {
    assertChatSession(s);
    return true;
  } catch {
    return false;
  }
}

export function isLocalChatSessionActive(s: ChatSession): boolean {
  try {
    assertLocalChatSession(s);
    return true;
  } catch {
    return false;
  }
}

export function conversationRef(s: ChatSession) {
  assertChatSession(s);
  return doc(db, 'admins', s.adminId, 'conversations', s.clientId);
}

export function messagesRef(s: ChatSession) {
  return collection(conversationRef(s), 'messages');
}

export function messageRef(s: ChatSession, messageId: string) {
  if (!isValidChatPathSegment(messageId)) {
    throw new ChatError('invalid-message', 'The message identifier is invalid.');
  }
  return doc(messagesRef(s), messageId);
}

export function clientRef(s: ChatSession) {
  assertChatSession(s);
  return doc(db, 'admins', s.adminId, 'clients', s.clientId);
}
