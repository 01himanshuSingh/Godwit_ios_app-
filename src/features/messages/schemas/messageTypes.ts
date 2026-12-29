/**
 * Display types for the live Godwit message thread.
 */
import type { ChatAttachment, ChatLinkedContext } from '@/lib/firebase/chat/chatTypes';

export type MessageCardKind = 'quote' | 'invoice' | 'trip';
export type MessageDeliveryStatus = 'waiting' | 'sending' | 'sent' | 'failed';

export type MessageCardRow = {
  label: string;
  value: string;
};

export type MessageCardOption = {
  id: string;
  name: string;
  price: string;
  details?: string;
};

export type MessageStructuredCardData = {
  kind: MessageCardKind;
  eyebrow: string;
  badge?: string;
  title: string;
  subtitle?: string;
  /** Self-describing dates, for example "Due 4 May · Issued 1 May". */
  dates?: string;
  rows: readonly MessageCardRow[];
  options?: readonly MessageCardOption[];
  total?: MessageCardRow;
  notes?: string;
  footnote?: string;
  actionLabel: string;
  actionUrl?: string;
  actionDetail?: string;
};

export type MessageAttachment = ChatAttachment & {
  /** Image to show in the thread. Absent for documents. */
  previewUri?: string;
  sizeLabel?: string;
  /** Still on this device only, so it cannot be opened yet. */
  pending?: boolean;
};

export type MessageThreadItemData = {
  id: string;
  sender: 'concierge' | 'client';
  senderName: string;
  senderInitials: string;
  timestampLabel: string;
  text?: string;
  card?: MessageStructuredCardData;
  caption?: string;
  senderTitle?: string;
  createdAtMs?: number | null;
  dateLabel?: string;
  messageType?: string;
  isDeleted?: boolean;
  deliveryStatus?: MessageDeliveryStatus;
  deliveryError?: string;
  attachments?: readonly MessageAttachment[];
  linkedContext?: ChatLinkedContext;
};
