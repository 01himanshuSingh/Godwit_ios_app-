import { getRandomBytes } from 'expo-crypto';
import {
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  startAfter,
  where,
  type DocumentData,
  type QueryDocumentSnapshot,
} from 'firebase/firestore';

import {
  assertChatSession,
  chatSessionKey,
  conversationRef,
  isChatSessionActive,
  messageRef,
  messagesRef,
} from '@/lib/firebase/chat/chatPaths';
import { getChatInitials } from '@/lib/firebase/chat/chatSession';
import {
  CHAT_LATEST_PAGE_SIZE,
  CHAT_MAX_TEXT_LENGTH,
  CHAT_OLDER_PAGE_SIZE,
  ChatError,
  type ChatAttachment,
  type ChatConversation,
  type ChatErrorKind,
  type ChatInvoiceDetailCard,
  type ChatLinkedContext,
  type ChatMessage,
  type ChatMessageCursor,
  type ChatMessagePage,
  type ChatPriceRateCard,
  type ChatSession,
  type ChatTeamMember,
  type ChatTripDetailCard,
  type OutgoingChatText,
} from '@/lib/firebase/chat/chatTypes';
import { db } from '@/lib/firebase/firestore';

type Data = Record<string, unknown>;

const cursorStore = new WeakMap<
  object,
  { snapshot: QueryDocumentSnapshot<DocumentData>; scope: string }
>();

function record(value: unknown): Data | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Data)
    : null;
}

function str(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function num(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function arr(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function millis(value: unknown): number | null {
  if (value instanceof Date) return Number.isFinite(value.getTime()) ? value.getTime() : null;
  const data = record(value);
  if (!data) return null;
  if (typeof data.toMillis === 'function') {
    const result: unknown = data.toMillis();
    return num(result);
  }
  const seconds = num(data.seconds);
  if (seconds !== null) return seconds * 1000 + (num(data.nanoseconds) ?? 0) / 1_000_000;
  return null;
}

function httpsUrl(value: unknown): string | null {
  const text = str(value).trim();
  return /^https:\/\/[^\s]+$/i.test(text) ? text : null;
}

function matchesScope(s: ChatSession, data: Data): boolean {
  return (
    (data.adminId == null || data.adminId === s.adminId) &&
    (data.clientId == null || data.clientId === s.clientId) &&
    (data.conversationId == null || data.conversationId === s.clientId)
  );
}

function mapConversation(s: ChatSession, data: Data): ChatConversation {
  if (!matchesScope(s, data)) {
    throw new ChatError('access-denied', 'This conversation is not available for your account.');
  }

  const team: ChatTeamMember[] = arr(data.team).flatMap((item) => {
    const member = record(item);
    if (!member || !str(member.staffId)) return [];
    return [
      {
        staffId: str(member.staffId),
        role: member.role === 'rm' ? ('rm' as const) : ('member' as const),
        name: str(member.name),
        initials: str(member.initials),
      },
    ];
  });

  // Defensive handling for legacy CRM previews that may contain internal notes.
  const rawPreview = str(data.lastMessageText);
  const internalPreview = rawPreview.trimStart().toLowerCase().startsWith('[internal]');

  return {
    conversationId: s.clientId,
    adminId: s.adminId,
    clientId: s.clientId,
    clientName: str(data.clientName),
    primaryRmStaffId: str(data.primaryRmStaffId) || null,
    assignedStaffIds: arr(data.assignedStaffIds).filter(
      (id): id is string => typeof id === 'string' && id.length > 0,
    ),
    team,
    lastMessageId: internalPreview ? null : str(data.lastMessageId) || null,
    lastMessageText: internalPreview ? '' : rawPreview,
    lastMessageAtMs: internalPreview ? null : millis(data.lastMessageAt),
    lastMessageSenderKind: internalPreview
      ? null
      : data.lastMessageSenderKind === 'client' || data.lastMessageSenderKind === 'godwit'
        ? data.lastMessageSenderKind
        : null,
    lastMessageSenderName: internalPreview ? '' : str(data.lastMessageSenderName),
    lastMessageKind: internalPreview ? null : str(data.lastMessageKind) || null,
    awaitingStaffReply: data.awaitingStaffReply === true,
    status:
      data.status === 'archived' ? 'archived' : data.status === 'active' ? 'active' : 'pending',
    unreadByClientCount: Math.max(0, Math.floor(num(data.unreadByClientCount) ?? 0)),
    clientLastReadAtMs: millis(data.clientLastReadAt),
    createdAtMs: millis(data.createdAt),
    updatedAtMs: millis(data.updatedAt),
  };
}

function mapAttachments(value: unknown): ChatAttachment[] {
  return arr(value).flatMap((item, index) => {
    const attachment = record(item);
    if (!attachment) return [];
    const url = httpsUrl(attachment.url);
    if (!url) return [];
    const thumbnailUrl = httpsUrl(attachment.thumbnailUrl);
    return [
      {
        id: str(attachment.id) || `attachment-${index}`,
        name: str(attachment.name) || 'Attachment',
        mimeType: str(attachment.mimeType) || 'application/octet-stream',
        sizeBytes: Math.max(0, num(attachment.sizeBytes) ?? 0),
        url,
        storagePath: str(attachment.storagePath),
        ...(thumbnailUrl ? { thumbnailUrl } : {}),
      },
    ];
  });
}

function mapContext(value: unknown): ChatLinkedContext | null {
  const data = record(value);
  if (!data) return null;
  const domain = data.domain;
  if (domain !== 'enquiry' && domain !== 'sale' && domain !== 'invoice' && domain !== 'ledger') {
    return null;
  }
  if (!str(data.entityId)) return null;
  return {
    domain,
    entityId: str(data.entityId),
    referenceCode: str(data.referenceCode),
    title: str(data.title),
    ...(str(data.subtitle) ? { subtitle: str(data.subtitle) } : {}),
  };
}

function mapInvoice(value: unknown): ChatInvoiceDetailCard | null {
  const data = record(value);
  if (!data) return null;
  return {
    invoiceNo: str(data.invoiceNo),
    title: str(data.title),
    billedToLabel: str(data.billedToLabel),
    currency: str(data.currency),
    totalAmount: num(data.totalAmount),
    documentUrl: httpsUrl(data.documentUrl),
    ...(str(data.eyebrow) ? { eyebrow: str(data.eyebrow) } : {}),
  };
}

function mapTrip(value: unknown): ChatTripDetailCard | null {
  const data = record(value);
  if (!data) return null;
  return {
    title: str(data.title),
    serviceType: str(data.serviceType),
    datesLabel: str(data.datesLabel),
    status: str(data.status),
    highlights: arr(data.highlights).flatMap((item) => {
      const row = record(item);
      return row ? [{ label: str(row.label), value: str(row.value) }] : [];
    }),
    voucherUrl: httpsUrl(data.voucherUrl),
    ...(str(data.eyebrow) ? { eyebrow: str(data.eyebrow) } : {}),
  };
}

function mapPrice(value: unknown): ChatPriceRateCard | null {
  const data = record(value);
  if (!data) return null;
  return {
    title: str(data.title),
    serviceType: str(data.serviceType),
    datesLabel: str(data.datesLabel),
    currency: str(data.currency),
    ...(str(data.validUntil) ? { validUntil: str(data.validUntil) } : {}),
    ...(str(data.eyebrow) ? { eyebrow: str(data.eyebrow) } : {}),
    rateOptions: arr(data.rateOptions).flatMap((item, index) => {
      const option = record(item);
      if (!option) return [];
      return [
        {
          optionId: str(option.optionId) || `option-${index}`,
          name: str(option.name),
          rateLabel: str(option.rateLabel),
          totalAmount: num(option.totalAmount),
          ...(str(option.inclusions) ? { inclusions: str(option.inclusions) } : {}),
        },
      ];
    }),
  };
}

function createCursor(
  s: ChatSession,
  snapshot: QueryDocumentSnapshot<DocumentData>,
): ChatMessageCursor {
  const cursor = Object.freeze({ messageId: snapshot.id });
  cursorStore.set(cursor, { snapshot, scope: chatSessionKey(s) });
  return cursor;
}

function mapDocument(
  s: ChatSession,
  snapshot: QueryDocumentSnapshot<DocumentData>,
): ChatMessage | null {
  const data = snapshot.data({ serverTimestamps: 'estimate' }) as Data;
  if (data.visibility !== 'client' || !matchesScope(s, data)) return null;

  const sender = record(data.sender);
  if (!sender || (sender.kind !== 'client' && sender.kind !== 'godwit')) return null;

  return {
    messageId: snapshot.id,
    clientGeneratedId: str(data.clientGeneratedId) || snapshot.id,
    conversationId: s.clientId,
    adminId: s.adminId,
    clientId: s.clientId,
    sender: {
      kind: sender.kind,
      ...(str(sender.staffId) ? { staffId: str(sender.staffId) } : {}),
      ...(str(sender.clientUserId) ? { clientUserId: str(sender.clientUserId) } : {}),
      name: str(sender.name) || (sender.kind === 'client' ? s.clientName : 'Godwit'),
      ...(str(sender.title) ? { title: str(sender.title) } : {}),
      initials: str(sender.initials),
    },
    visibility: 'client',
    channel: str(data.channel),
    type: str(data.type),
    text: str(data.text),
    attachments: mapAttachments(data.attachments),
    linkedContext: mapContext(data.linkedContext),
    invoiceDetailCard: mapInvoice(data.invoiceDetailCard),
    tripDetailCard: mapTrip(data.tripDetailCard),
    priceRateCard: mapPrice(data.priceRateCard),
    createdAtMs: millis(data.createdAt),
    hasPendingWrites: snapshot.metadata.hasPendingWrites,
    cursor: createCursor(s, snapshot),
  };
}

function toPage(
  s: ChatSession,
  docs: QueryDocumentSnapshot<DocumentData>[],
  pageSize: number,
  fromCache: boolean,
): ChatMessagePage {
  const pageDocs = docs.slice(0, pageSize);
  const messages = pageDocs.flatMap((snapshot) => {
    const message = mapDocument(s, snapshot);
    return message ? [message] : [];
  });
  const oldest = pageDocs[pageDocs.length - 1];
  return {
    messages,
    nextCursor: oldest ? createCursor(s, oldest) : null,
    hasMore: docs.length > pageSize,
    fromCache,
  };
}

export function listenConversation(
  s: ChatSession,
  onData: (conversation: ChatConversation | null) => void,
  onError: (error: Error) => void,
): () => void {
  let active = true;
  const unsubscribe = onSnapshot(
    conversationRef(s),
    (snapshot) => {
      if (!active || !isChatSessionActive(s)) return;
      try {
        onData(snapshot.exists() ? mapConversation(s, snapshot.data()) : null);
      } catch (error) {
        onError(error instanceof Error ? error : new Error('Could not load the conversation.'));
      }
    },
    (error) => {
      if (active && isChatSessionActive(s)) onError(error);
    },
  );
  return () => {
    active = false;
    unsubscribe();
  };
}

export function listenLatestMessages(
  s: ChatSession,
  onData: (page: ChatMessagePage) => void,
  onError: (error: Error) => void,
): () => void {
  let active = true;
  const q = query(
    messagesRef(s),
    where('visibility', '==', 'client'),
    orderBy('createdAt', 'desc'),
    limit(CHAT_LATEST_PAGE_SIZE + 1),
  );

  const unsubscribe = onSnapshot(
    q,
    { includeMetadataChanges: true },
    (snapshot) => {
      if (!active || !isChatSessionActive(s)) return;
      try {
        onData(toPage(s, snapshot.docs, CHAT_LATEST_PAGE_SIZE, snapshot.metadata.fromCache));
      } catch (error) {
        onError(error instanceof Error ? error : new Error('Could not load messages.'));
      }
    },
    (error) => {
      if (active && isChatSessionActive(s)) onError(error);
    },
  );

  return () => {
    active = false;
    unsubscribe();
  };
}

export async function loadOlderMessages(
  s: ChatSession,
  cursor: ChatMessageCursor,
): Promise<ChatMessagePage> {
  assertChatSession(s);
  const stored = cursorStore.get(cursor);
  if (!stored || stored.scope !== chatSessionKey(s)) {
    throw new ChatError('invalid-cursor', 'Could not load older messages. Please try again.');
  }

  const snapshot = await getDocs(
    query(
      messagesRef(s),
      where('visibility', '==', 'client'),
      orderBy('createdAt', 'desc'),
      startAfter(stored.snapshot),
      limit(CHAT_OLDER_PAGE_SIZE + 1),
    ),
  );
  assertChatSession(s);
  return toPage(s, snapshot.docs, CHAT_OLDER_PAGE_SIZE, snapshot.metadata.fromCache);
}

export function validateChatText(input: string): string {
  const text = input.trim();
  if (!text) {
    throw new ChatError('invalid-text', 'Enter a message before sending.');
  }
  if (text.length > CHAT_MAX_TEXT_LENGTH) {
    throw new ChatError(
      'invalid-text',
      `Messages can contain up to ${CHAT_MAX_TEXT_LENGTH} characters.`,
    );
  }
  return text;
}

/** Generate once and reuse the same identifier for every retry. */
export function createOutgoingChatText(s: ChatSession, input: string): OutgoingChatText {
  assertChatSession(s);
  const text = validateChatText(input);
  const random = Array.from(getRandomBytes(6), (byte) => byte.toString(16).padStart(2, '0')).join(
    '',
  );
  return {
    messageId: `app_${s.uid}_${Date.now()}_${random}`,
    text,
  };
}

/** Atomically create a message and update the existing conversation preview. */
export async function sendChatText(s: ChatSession, outgoing: OutgoingChatText): Promise<string> {
  assertChatSession(s);
  const text = validateChatText(outgoing.text);
  const conv = conversationRef(s);
  const msg = messageRef(s, outgoing.messageId);

  await runTransaction(db, async (tx) => {
    assertChatSession(s);

    const sent = await tx.get(msg);
    const current = await tx.get(conv);
    assertChatSession(s);

    if (sent.exists()) {
      const existing = sent.data();
      const sender = record(existing.sender);
      if (
        existing.visibility !== 'client' ||
        sender?.kind !== 'client' ||
        sender.clientUserId !== s.uid ||
        existing.clientGeneratedId !== outgoing.messageId
      ) {
        throw new ChatError('invalid-message', 'This message could not be sent.');
      }
      return;
    }

    if (current.exists()) {
      const data = current.data();
      if (!matchesScope(s, data)) {
        throw new ChatError(
          'access-denied',
          'This conversation is not available for your account.',
        );
      }
      if (data.status === 'archived') {
        throw new ChatError('archived', 'This conversation is closed.');
      }
    }

    const now = serverTimestamp();

    tx.set(msg, {
      messageId: outgoing.messageId,
      clientGeneratedId: outgoing.messageId,
      conversationId: s.clientId,
      adminId: s.adminId,
      clientId: s.clientId,
      sender: {
        kind: 'client',
        clientUserId: s.uid,
        name: s.clientName,
        initials: getChatInitials(s.clientName),
      },
      visibility: 'client',
      channel: 'app',
      type: 'text',
      text,
      attachments: [],
      linkedContext: null,
      invoiceDetailCard: null,
      tripDetailCard: null,
      priceRateCard: null,
      createdAt: now,
    });

    const preview = {
      lastMessageId: outgoing.messageId,
      lastMessageText: text.slice(0, 160),
      lastMessageAt: now,
      lastMessageSenderKind: 'client',
      lastMessageSenderName: s.clientName,
      lastMessageKind: 'text',
      lastMessageContextType: null,
      awaitingStaffReply: true,
      updatedAt: now,
    };

    if (current.exists()) {
      tx.update(conv, preview);
    } else {
      tx.set(conv, {
        ...preview,
        conversationId: s.clientId,
        adminId: s.adminId,
        clientId: s.clientId,
        clientName: s.clientName,
        status: 'pending',
        primaryRmStaffId: null,
        assignedStaffIds: [],
        team: [],
        unreadByClientCount: 0,
        unreadByStaffCount: 0,
        unreadByStaff: {},
        unreadInternalByStaff: {},
        staffLastReadBy: {},
        clientLastReadAt: null,
        createdAt: now,
      });
    }
  });

  return outgoing.messageId;
}

/** Call only when the client is viewing the latest messages. */
export async function markChatConversationRead(s: ChatSession): Promise<void> {
  assertChatSession(s);
  const ref = conversationRef(s);

  await runTransaction(db, async (tx) => {
    assertChatSession(s);
    const snapshot = await tx.get(ref);
    assertChatSession(s);
    if (!snapshot.exists()) return;

    const data = snapshot.data();
    if (!matchesScope(s, data)) {
      throw new ChatError('access-denied', 'This conversation is not available for your account.');
    }
    if ((num(data.unreadByClientCount) ?? 0) <= 0) return;

    tx.update(ref, {
      unreadByClientCount: 0,
      clientLastReadAt: serverTimestamp(),
    });
  });
}

export function isRetryableChatError(error: unknown): boolean {
  if (error instanceof ChatError) return false;
  const data = record(error);
  const code = str(data?.code).replace(/^firestore\//, '');
  if (
    [
      'unavailable',
      'deadline-exceeded',
      'aborted',
      'resource-exhausted',
      'internal',
      'cancelled',
    ].includes(code)
  ) {
    return true;
  }
  const message = error instanceof Error ? error.message : '';
  return /network request failed|failed to fetch|network error|client is offline|failed to get document because the client is offline/i.test(
    message,
  );
}

/** Classify an error so the UI can show the right exception card. */
export function getChatErrorKind(error: unknown): ChatErrorKind {
  if (error instanceof ChatError) {
    if (error.code === 'access-denied') return 'permission';
    if (
      error.code === 'signed-out' ||
      error.code === 'session-changed' ||
      error.code === 'invalid-session'
    ) {
      return 'auth';
    }
    return 'unavailable';
  }
  const code = str(record(error)?.code).replace(/^firestore\//, '');
  if (code === 'permission-denied') return 'permission';
  if (code === 'unauthenticated') return 'auth';
  if (code === 'resource-exhausted' || code === 'internal') return 'unavailable';
  return isRetryableChatError(error) ? 'offline' : 'unavailable';
}

export function getChatErrorMessage(error: unknown): string {
  if (error instanceof ChatError) return error.message;
  const code = str(record(error)?.code).replace(/^firestore\//, '');
  if (code === 'permission-denied') {
    return 'You don’t have access to this conversation. Please sign in again or contact Godwit.';
  }
  if (code === 'unauthenticated') {
    return 'Your session has expired. Please sign out and sign in again.';
  }
  if (code === 'resource-exhausted' || code === 'internal' || code === 'failed-precondition') {
    return 'Messages are temporarily unavailable. Please try again shortly.';
  }
  if (isRetryableChatError(error)) {
    return 'Couldn’t connect. Please check your internet connection and try again.';
  }
  return 'Something went wrong with Messages. Please try again.';
}

/** Log the real Firebase cause during development; users only see the friendly message. */
export function logChatError(scope: string, error: unknown): void {
  if (!__DEV__) return;
  const code = str(record(error)?.code) || 'unknown';
  const message = error instanceof Error ? error.message : String(error);
  console.warn(`[chat:${scope}] ${code}: ${message}`);
}
