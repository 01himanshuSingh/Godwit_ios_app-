/** Existing CRM chat schema. The mobile app does not add collections or fields. */

export type ChatSenderKind = 'client' | 'godwit';
export type ChatVisibility = 'client' | 'internal';
export type ChatChannel = 'crm' | 'app' | 'whatsapp_log' | 'email_log' | 'phone_note';
export type ChatConversationStatus = 'pending' | 'active' | 'archived';

export type ChatMessageType =
  | 'text'
  | 'invoice_detail'
  | 'media'
  | 'enquiry_query'
  | 'invoice_query'
  | 'sale_query'
  | 'trip_detail'
  | 'price_rate';

export type ChatSession = Readonly<{
  uid: string;
  adminId: string;
  clientId: string;
  /** Exact app_users/{uid}.name, as required by the proposed security rules. */
  clientName: string;
}>;

export type ChatTeamMember = {
  staffId: string;
  role: 'rm' | 'member';
  name: string;
  initials: string;
};

export type ChatSender = {
  kind: ChatSenderKind;
  staffId?: string;
  clientUserId?: string;
  name: string;
  title?: string;
  initials: string;
};

export type ChatAttachment = {
  id: string;
  name: string;
  mimeType: string;
  sizeBytes: number;
  url: string;
  storagePath: string;
  thumbnailUrl?: string;
};

export type ChatLinkedContext = {
  domain: 'enquiry' | 'sale' | 'invoice' | 'ledger';
  entityId: string;
  referenceCode: string;
  title: string;
  subtitle?: string;
};

export type ChatInvoiceDetailCard = {
  invoiceNo: string;
  title: string;
  billedToLabel: string;
  currency: string;
  totalAmount: number | null;
  documentUrl: string | null;
  eyebrow?: string;
};

export type ChatTripDetailCard = {
  title: string;
  serviceType: string;
  datesLabel: string;
  status: string;
  highlights: { label: string; value: string }[];
  voucherUrl: string | null;
  eyebrow?: string;
};

export type ChatPriceRateCard = {
  title: string;
  serviceType: string;
  datesLabel: string;
  currency: string;
  validUntil?: string;
  eyebrow?: string;
  rateOptions: {
    optionId: string;
    name: string;
    rateLabel: string;
    totalAmount: number | null;
    inclusions?: string;
  }[];
};

/** Client-safe view of admins/{adminId}/conversations/{clientId}. */
export type ChatConversation = {
  conversationId: string;
  adminId: string;
  clientId: string;
  clientName: string;
  primaryRmStaffId: string | null;
  assignedStaffIds: string[];
  team: ChatTeamMember[];
  lastMessageId: string | null;
  lastMessageText: string;
  lastMessageAtMs: number | null;
  lastMessageSenderKind: ChatSenderKind | null;
  lastMessageSenderName: string;
  lastMessageKind: string | null;
  awaitingStaffReply: boolean;
  status: ChatConversationStatus;
  unreadByClientCount: number;
  clientLastReadAtMs: number | null;
  createdAtMs: number | null;
  updatedAtMs: number | null;
};

/** Opaque pagination cursor; Firebase snapshots stay inside the data layer. */
export type ChatMessageCursor = Readonly<{
  messageId: string;
}>;

/** Client-visible message normalized from Firestore. */
export type ChatMessage = {
  messageId: string;
  clientGeneratedId: string;
  conversationId: string;
  adminId: string;
  clientId: string;
  sender: ChatSender;
  visibility: 'client';
  channel: string;
  /** Preserve unknown types so the UI can render a text fallback. */
  type: ChatMessageType | (string & {});
  text: string;
  attachments: ChatAttachment[];
  linkedContext: ChatLinkedContext | null;
  invoiceDetailCard: ChatInvoiceDetailCard | null;
  tripDetailCard: ChatTripDetailCard | null;
  priceRateCard: ChatPriceRateCard | null;
  createdAtMs: number | null;
  hasPendingWrites: boolean;
  cursor: ChatMessageCursor;
};

export type ChatMessagePage = {
  /** Newest message first. */
  messages: ChatMessage[];
  /** Cursor of the oldest document returned by Firestore. */
  nextCursor: ChatMessageCursor | null;
  hasMore: boolean;
  fromCache: boolean;
};

export type OutgoingChatText = {
  messageId: string;
  text: string;
};

export type ChatErrorCode =
  | 'signed-out'
  | 'session-changed'
  | 'access-denied'
  | 'invalid-session'
  | 'invalid-text'
  | 'invalid-message'
  | 'invalid-cursor'
  | 'archived'
  | 'outbox-storage';

/** User-facing error category, matched to the shared exception card styles. */
export type ChatErrorKind = 'offline' | 'auth' | 'permission' | 'unavailable';

export class ChatError extends Error {
  readonly code: ChatErrorCode;

  constructor(code: ChatErrorCode, message: string) {
    super(message);
    this.name = 'ChatError';
    this.code = code;
  }
}

export const CHAT_MAX_TEXT_LENGTH = 8000;
export const CHAT_LATEST_PAGE_SIZE = 50;
export const CHAT_OLDER_PAGE_SIZE = 30;
