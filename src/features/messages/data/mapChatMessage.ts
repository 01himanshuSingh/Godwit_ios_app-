import { format, isSameYear, isToday, isYesterday } from 'date-fns';

import type { QueuedChatMessage } from '@/features/messages/outbox';
import type {
  MessageCardRow,
  MessageStructuredCardData,
  MessageThreadItemData,
} from '@/features/messages/schemas/messageTypes';
import type { ChatMessage, ChatSession } from '@/lib/firebase/chat/chatTypes';

function formatAmount(amount: number | null, currency: string): string {
  if (amount === null) return '';
  try {
    if (currency) {
      return new Intl.NumberFormat('en', { style: 'currency', currency }).format(amount);
    }
  } catch {
    // Fall back to a plain amount for non-standard currency codes.
  }
  return currency ? `${currency} ${amount.toLocaleString('en')}` : amount.toLocaleString('en');
}

function rows(values: (MessageCardRow | null)[]): MessageCardRow[] {
  const seen = new Set<string>();
  return values.flatMap((row) => {
    if (!row || !row.value) return [];
    let label = row.label || 'Details';
    let suffix = 2;
    while (seen.has(label)) {
      label = `${row.label || 'Details'} (${suffix})`;
      suffix += 1;
    }
    seen.add(label);
    return [{ label, value: row.value }];
  });
}

function mapCard(message: ChatMessage): MessageStructuredCardData | undefined {
  if (message.type === 'invoice_detail' && message.invoiceDetailCard) {
    const card = message.invoiceDetailCard;
    return {
      kind: 'invoice',
      eyebrow: card.eyebrow || 'Invoice Details',
      title: card.title || card.invoiceNo || 'Invoice',
      ...(card.invoiceNo ? { subtitle: card.invoiceNo } : {}),
      rows: rows([
        { label: 'Billed To', value: card.billedToLabel },
        { label: 'Total', value: formatAmount(card.totalAmount, card.currency) },
      ]),
      actionLabel: card.documentUrl ? 'View Document' : '',
      ...(card.documentUrl ? { actionUrl: card.documentUrl } : {}),
    };
  }

  if (message.type === 'trip_detail' && message.tripDetailCard) {
    const card = message.tripDetailCard;
    return {
      kind: 'trip',
      eyebrow: card.eyebrow || 'Trip Details',
      title: card.title || card.serviceType || 'Trip',
      ...(card.datesLabel ? { subtitle: card.datesLabel } : {}),
      rows: rows([
        { label: 'Service', value: card.serviceType },
        { label: 'Status', value: card.status },
        ...card.highlights,
      ]),
      actionLabel: card.voucherUrl ? 'View Voucher' : '',
      ...(card.voucherUrl ? { actionUrl: card.voucherUrl } : {}),
    };
  }

  if (message.type === 'price_rate' && message.priceRateCard) {
    const card = message.priceRateCard;
    return {
      kind: 'quote',
      eyebrow: card.eyebrow || 'Price Quote',
      title: card.title || card.serviceType || 'Quote',
      ...(card.datesLabel ? { subtitle: card.datesLabel } : {}),
      rows: rows([
        ...card.rateOptions.map((option) => ({
          label: option.name || 'Option',
          value: option.rateLabel || formatAmount(option.totalAmount, card.currency),
        })),
        card.validUntil ? { label: 'Valid Until', value: card.validUntil } : null,
      ]),
      actionLabel: '',
    };
  }

  return undefined;
}

export function formatChatDateLabel(timestampMs: number): string {
  const date = new Date(timestampMs);
  if (isToday(date)) return 'Today';
  if (isYesterday(date)) return 'Yesterday';
  return format(date, isSameYear(date, new Date()) ? 'd MMMM' : 'd MMMM yyyy');
}

function timeFields(timestampMs: number | null) {
  if (timestampMs === null || !Number.isFinite(timestampMs)) {
    return { timestampLabel: '', createdAtMs: null };
  }
  return {
    timestampLabel: format(new Date(timestampMs), 'HH:mm'),
    createdAtMs: timestampMs,
    dateLabel: formatChatDateLabel(timestampMs),
  };
}

export function mapChatMessage(message: ChatMessage): MessageThreadItemData | null {
  if (message.visibility !== 'client') return null;

  const card = mapCard(message);
  let text = message.text;

  if (!text && !card && message.attachments.length === 0) {
    switch (message.type) {
      case 'media':
        text = 'An attachment is unavailable.';
        break;
      case 'invoice_detail':
        text = 'Godwit shared an invoice.';
        break;
      case 'trip_detail':
        text = 'Godwit shared trip details.';
        break;
      case 'price_rate':
        text = 'Godwit shared a quote.';
        break;
      case 'text':
        // An empty text document has nothing to show unless it links to a request or invoice.
        if (!message.linkedContext) return null;
        break;
      default:
        text = 'This message type is not supported yet.';
    }
  }

  return {
    id: message.messageId,
    sender: message.sender.kind === 'client' ? 'client' : 'concierge',
    senderName: message.sender.name,
    senderInitials: message.sender.initials,
    ...(message.sender.title ? { senderTitle: message.sender.title } : {}),
    ...timeFields(message.createdAtMs),
    messageType: message.type,
    ...(text ? { text } : {}),
    ...(card ? { card } : {}),
    ...(message.attachments.length ? { attachments: message.attachments } : {}),
    ...(message.linkedContext ? { linkedContext: message.linkedContext } : {}),
    ...(message.sender.kind === 'client'
      ? { deliveryStatus: message.hasPendingWrites ? ('sending' as const) : ('sent' as const) }
      : {}),
  };
}

export function mapQueuedChatMessage(
  item: QueuedChatMessage,
  session: ChatSession,
  initials: string,
): MessageThreadItemData {
  return {
    id: item.messageId,
    sender: 'client',
    senderName: session.clientName,
    senderInitials: initials,
    ...timeFields(item.localCreatedAtMs),
    messageType: 'text',
    text: item.text,
    deliveryStatus: item.state,
    ...(item.errorMessage ? { deliveryError: item.errorMessage } : {}),
  };
}

function compareMessages(a: ChatMessage, b: ChatMessage): number {
  const aTime = a.createdAtMs ?? Number.MAX_SAFE_INTEGER;
  const bTime = b.createdAtMs ?? Number.MAX_SAFE_INTEGER;
  if (aTime !== bTime) return aTime - bTime;
  if (a.messageId === b.messageId) return 0;
  return a.messageId < b.messageId ? -1 : 1;
}

/** Merge live and historical pages, keeping the later source's version of each message. */
export function mergeChatMessages(
  previous: readonly ChatMessage[],
  incoming: readonly ChatMessage[],
): ChatMessage[] {
  const byId = new Map<string, ChatMessage>();
  for (const message of previous) {
    if (message.visibility === 'client') byId.set(message.messageId, message);
  }
  for (const message of incoming) {
    if (message.visibility === 'client') byId.set(message.messageId, message);
  }
  return Array.from(byId.values()).sort(compareMessages);
}

/** Return a chronological timeline, oldest first, without duplicate outgoing bubbles. */
export function buildChatTimeline(
  messages: readonly ChatMessage[],
  outbox: readonly QueuedChatMessage[],
  session: ChatSession,
  initials: string,
): MessageThreadItemData[] {
  const saved = mergeChatMessages([], messages);
  const savedIds = new Set(saved.map((message) => message.messageId));
  const timeline = saved.flatMap((message) => {
    const item = mapChatMessage(message);
    return item ? [item] : [];
  });

  for (const queued of outbox) {
    if (savedIds.has(queued.messageId)) continue;
    savedIds.add(queued.messageId);
    timeline.push(mapQueuedChatMessage(queued, session, initials));
  }
  return timeline;
}
