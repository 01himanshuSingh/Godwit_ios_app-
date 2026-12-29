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
  assertLocalChatSession,
  chatSessionKey,
  clientRef,
  conversationRef,
  isChatSessionActive,
  messageRef,
  messagesRef,
} from '@/lib/firebase/chat/chatPaths';
import { getChatInitials } from '@/lib/firebase/chat/chatSession';
import {
  CHAT_LATEST_PAGE_SIZE,
  CHAT_MAX_ATTACHMENTS,
  CHAT_MAX_TEXT_LENGTH,
  CHAT_OLDER_PAGE_SIZE,
  CHAT_UPLOAD_TYPES,
  ChatError,
  chatUploadFolder,
  isAskableChatDomain,
  isChatUploadMimeType,
  type ChatAttachment,
  type ChatConversation,
  type ChatErrorKind,
  type ChatInvoiceDetailCard,
  type ChatLinkedContext,
  type ChatMessage,
  type ChatMessageCursor,
  type ChatMessagePage,
  type ChatMessageType,
  type ChatPriceRateCard,
  type ChatSession,
  type ChatTeamMember,
  type ChatTripDetailCard,
  type OutgoingChatMessage,
  type OutgoingChatText,
} from '@/lib/firebase/chat/chatTypes';
import { db } from '@/lib/firebase/firestore';
import { reportErrorCode } from '@/lib/monitoring';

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

/** Cards are chosen by content, so an empty object must not count as one. */
function cardRecord(value: unknown): Data | null {
  const data = record(value);
  return data && Object.keys(data).length > 0 ? data : null;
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

/** Copy only the optional text fields that have a value. */
function optionalText<K extends string>(
  data: Data,
  keys: readonly K[],
): Partial<Record<K, string>> {
  const result: Partial<Record<K, string>> = {};
  for (const key of keys) {
    const value = str(data[key]).trim();
    if (value) result[key] = value;
  }
  return result;
}

function mapInvoice(value: unknown): ChatInvoiceDetailCard | null {
  const data = cardRecord(value);
  if (!data) return null;
  const billingKind = data.billingKind;
  return {
    invoiceNo: str(data.invoiceNo),
    title: str(data.title),
    billedToLabel: str(data.billedToLabel),
    currency: str(data.currency),
    totalAmount: num(data.totalAmount),
    documentUrl: httpsUrl(data.documentUrl),
    ...(billingKind === 'invoice' || billingKind === 'receipt' || billingKind === 'balance_due'
      ? { billingKind }
      : {}),
    ...optionalText(data, [
      'eyebrow',
      'statusBadge',
      'serviceDateLabel',
      'issuedDateLabel',
      'billingNotes',
      'documentName',
    ]),
  };
}

function mapTrip(value: unknown): ChatTripDetailCard | null {
  const data = cardRecord(value);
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
    ...optionalText(data, ['eyebrow', 'confirmationNo']),
  };
}

function mapPrice(value: unknown): ChatPriceRateCard | null {
  const data = cardRecord(value);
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

  const sender = record(data.sender) ?? {};
  const kind = sender.kind === 'client' ? 'client' : 'godwit';
  // The CRM keeps the original content after a soft delete, so drop it here.
  const isDeleted = Boolean(data.deletedAt);

  return {
    messageId: snapshot.id,
    clientGeneratedId: str(data.clientGeneratedId) || snapshot.id,
    conversationId: s.clientId,
    adminId: s.adminId,
    clientId: s.clientId,
    sender: {
      kind,
      ...(str(sender.staffId) ? { staffId: str(sender.staffId) } : {}),
      ...(str(sender.clientUserId) ? { clientUserId: str(sender.clientUserId) } : {}),
      name: str(sender.name) || (kind === 'client' ? '' : 'Godwit'),
      ...(str(sender.title) ? { title: str(sender.title) } : {}),
      initials: str(sender.initials),
    },
    visibility: 'client',
    channel: str(data.channel),
    type: str(data.type),
    isDeleted,
    text: isDeleted ? '' : str(data.text),
    attachments: isDeleted ? [] : mapAttachments(data.attachments),
    linkedContext: isDeleted ? null : mapContext(data.linkedContext),
    invoiceDetailCard: isDeleted ? null : mapInvoice(data.invoiceDetailCard),
    tripDetailCard: isDeleted ? null : mapTrip(data.tripDetailCard),
    priceRateCard: isDeleted ? null : mapPrice(data.priceRateCard),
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

/** A caption is optional when files are attached. */
function validateCaption(input: string): string {
  return input.trim() ? validateChatText(input) : '';
}

function createMessageId(s: ChatSession): string {
  const random = Array.from(getRandomBytes(6), (byte) => byte.toString(16).padStart(2, '0')).join(
    '',
  );
  return `app_${s.uid}_${Date.now()}_${random}`;
}

const CONTEXT_LIMIT = 200;

function contextText(value: unknown): string {
  return str(value).trim().slice(0, CONTEXT_LIMIT);
}

/** Validate a record the client wants to ask about. */
export function validateChatContext(input: ChatLinkedContext): ChatLinkedContext {
  const entityId = str(input?.entityId).trim();
  const title = contextText(input?.title);
  if (!isAskableChatDomain(input?.domain) || !entityId || entityId.length > 200 || !title) {
    throw new ChatError('invalid-message', 'This record can’t be linked to a message.');
  }
  const subtitle = contextText(input.subtitle);
  return {
    domain: input.domain,
    entityId,
    referenceCode: contextText(input.referenceCode),
    title,
    ...(subtitle ? { subtitle } : {}),
  };
}

/** Generate once and reuse the same identifier for every retry. */
export function createOutgoingChatText(
  s: ChatSession,
  input: string,
  options: { linkedContext?: ChatLinkedContext | null; hasFiles?: boolean } = {},
): OutgoingChatText {
  assertLocalChatSession(s);
  const text = options.hasFiles ? validateCaption(input) : validateChatText(input);
  const linkedContext = options.linkedContext ? validateChatContext(options.linkedContext) : null;
  return {
    messageId: createMessageId(s),
    text,
    ...(linkedContext ? { linkedContext } : {}),
  };
}

function outgoingAttachments(s: ChatSession, messageId: string, files: ChatAttachment[]) {
  if (files.length > CHAT_MAX_ATTACHMENTS) {
    throw new ChatError('invalid-file', `You can attach up to ${CHAT_MAX_ATTACHMENTS} files.`);
  }
  const prefix = `${chatUploadFolder(s)}/${messageId}_`;
  return files.map((file) => {
    const url = httpsUrl(file.url);
    if (
      !url ||
      !file.storagePath.startsWith(prefix) ||
      !isChatUploadMimeType(file.mimeType) ||
      file.sizeBytes <= 0 ||
      file.sizeBytes > CHAT_UPLOAD_TYPES[file.mimeType].maxBytes
    ) {
      throw new ChatError('invalid-file', 'This attachment could not be sent.');
    }
    return {
      id: file.id,
      domain: 'general',
      linkedEntityId: null,
      docKind: 'other',
      name: file.name,
      mimeType: file.mimeType,
      sizeBytes: file.sizeBytes,
      storagePath: file.storagePath,
      url,
      thumbnailUrl: null,
    };
  });
}

/** Same preview wording the CRM uses for its own media messages. */
function previewText(text: string, files: readonly { name: string }[]): string {
  if (!files.length) return text.slice(0, 160);
  const label = files.length > 1 ? `${files.length} files` : files[0].name;
  return `${label}${text ? `: ${text}` : ''}`.slice(0, 160);
}

/** Atomically create a message and update the existing conversation preview. */
export async function sendChatMessage(
  s: ChatSession,
  outgoing: OutgoingChatMessage,
): Promise<string> {
  assertChatSession(s);
  const attachments = outgoingAttachments(s, outgoing.messageId, outgoing.attachments ?? []);
  const text = attachments.length
    ? validateCaption(outgoing.text)
    : validateChatText(outgoing.text);
  const context = outgoing.linkedContext ? validateChatContext(outgoing.linkedContext) : null;
  // Files keep the media type; the CRM shows the linked record on any client message.
  const type: ChatMessageType = attachments.length
    ? 'media'
    : context && isAskableChatDomain(context.domain)
      ? `${context.domain}_query`
      : 'text';
  const conv = conversationRef(s);
  const msg = messageRef(s, outgoing.messageId);
  const client = clientRef(s);

  await runTransaction(db, async (tx) => {
    assertChatSession(s);

    const sent = await tx.get(msg);
    const current = await tx.get(conv);
    const clientSnap = await tx.get(client);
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

    const clientData = (clientSnap.exists() ? record(clientSnap.data()) : null) ?? {};
    // Stored exactly as is, because security rules compare it with the client record.
    const name = str(clientData.name) || 'Client';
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
        name,
        initials: getChatInitials(name),
      },
      visibility: 'client',
      channel: 'app',
      type,
      text,
      attachments,
      linkedContext: context
        ? {
            domain: context.domain,
            entityId: context.entityId,
            referenceCode: context.referenceCode || null,
            serviceType: null,
            title: context.title,
            subtitle: context.subtitle || null,
            statusBadge: null,
            amountLabel: null,
          }
        : null,
      invoiceDetailCard: null,
      tripDetailCard: null,
      priceRateCard: null,
      createdAt: now,
    });

    const preview = {
      lastMessageId: outgoing.messageId,
      lastMessageText: previewText(text, attachments),
      lastMessageAt: now,
      lastMessageSenderKind: 'client',
      lastMessageSenderName: name,
      lastMessageKind: type,
      lastMessageContextType: context?.domain ?? null,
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
        clientName: name,
        status: 'pending',
        // Copy the team the CRM already assigned; the client never chooses staff.
        primaryRmStaffId: clientData.primaryRmStaffId ?? null,
        assignedStaffIds: clientData.assignedStaffIds ?? [],
        team: clientData.assignedTeam ?? [],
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

export const sendChatText = sendChatMessage;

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
  if (code === 'storage/retry-limit-exceeded' || code === 'storage/canceled') return true;
  if (code === 'storage/unknown') {
    // Status 0 means no response; 5xx and 429 are temporary server failures.
    const status = num(data?.status) ?? 0;
    return status <= 0 || status === 408 || status === 429 || status >= 500;
  }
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
  if (code === 'unauthenticated' || code === 'storage/unauthenticated') {
    return 'Your session has expired. Please sign out and sign in again.';
  }
  if (code === 'storage/unauthorized') {
    return 'You don’t have permission to send files. Please contact Godwit.';
  }
  if (code.startsWith('storage/') && !isRetryableChatError(error)) {
    return 'Your files couldn’t be uploaded. Please try again.';
  }
  if (code === 'resource-exhausted' || code === 'internal' || code === 'failed-precondition') {
    return 'Messages are temporarily unavailable. Please try again shortly.';
  }
  if (isRetryableChatError(error)) {
    return 'Couldn’t connect. Please check your internet connection and try again.';
  }
  return 'Something went wrong with Messages. Please try again.';
}

/**
 * Log the real Firebase cause during development and report only the code in production.
 * Users only see the friendly message.
 */
export function logChatError(scope: string, error: unknown): void {
  const code = str(record(error)?.code) || 'unknown';
  if (__DEV__) {
    const message = error instanceof Error ? error.message : String(error);
    console.warn(`[chat:${scope}] ${code}: ${message}`);
    return;
  }
  // Losing connectivity and switching accounts are expected.
  if (getChatErrorKind(error) === 'offline' || code === 'session-changed') return;
  reportErrorCode(`chat:${scope}`, code);
}
