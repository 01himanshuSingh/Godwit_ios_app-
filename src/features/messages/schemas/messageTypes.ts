/**
 * Static & future live message thread types for Godwit concierge messaging.
 */

export type MessageCardKind = 'quote' | 'invoice';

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
};
