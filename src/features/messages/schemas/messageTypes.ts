/**
 * Static & future live message thread types for Godwit concierge messaging.
 */
import type { ChatAttachment, ChatLinkedContext } from '@/lib/firebase/chat/chatTypes';

export type MessageCardKind = 'quote' | 'invoice' | 'trip';
export type MessageDeliveryStatus = 'sending' | 'sent' | 'failed';

export type MessageCardRow = {
  label: string;
  value: string;
};

export type MessageStructuredCardData = {
  kind: MessageCardKind;
  eyebrow: string;
  title: string;
  subtitle?: string;
  rows: readonly MessageCardRow[];
  actionLabel: string;
  actionUrl?: string;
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
  deliveryStatus?: MessageDeliveryStatus;
  deliveryError?: string;
  attachments?: readonly ChatAttachment[];
  linkedContext?: ChatLinkedContext;
};
