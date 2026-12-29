import { format, isSameYear, isToday, isValid, isYesterday, parseISO } from 'date-fns';

import type { QueuedChatMessage } from '@/features/messages/outbox';
import type {
  MessageAttachment,
  MessageCardRow,
  MessageStructuredCardData,
  MessageThreadItemData,
} from '@/features/messages/schemas/messageTypes';
import type {
  ChatAttachment,
  ChatBillingKind,
  ChatLinkedContext,
  ChatMessage,
  ChatUploadFile,
} from '@/lib/firebase/chat/chatTypes';

export const CHAT_FALLBACK_TEXT = 'Godwit shared an update.';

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

/** The CRM usually stores readable text; tidy up raw ISO dates. */
function readableDate(value: string): string {
  if (!/^\d{4}-\d{2}-\d{2}(T.*)?$/.test(value)) return value;
  const date = parseISO(value);
  return isValid(date) ? format(date, 'd MMM yyyy') : value;
}

function joinParts(parts: (string | undefined)[]): string {
  return Array.from(new Set(parts.map((part) => part?.trim()).filter(Boolean))).join(' · ');
}

function optional<K extends string>(key: K, value: string | undefined): Partial<Record<K, string>> {
  return value ? ({ [key]: value } as Record<K, string>) : {};
}

const BILLING: Record<
  ChatBillingKind,
  { eyebrow: string; title: string; party: string; total: string; action: string }
> = {
  invoice: {
    eyebrow: 'Invoice Details',
    title: 'Invoice',
    party: 'Billed To',
    total: 'Total',
    action: 'View Invoice',
  },
  receipt: {
    eyebrow: 'Payment Receipt',
    title: 'Receipt',
    party: 'Received From',
    total: 'Amount Paid',
    action: 'View Receipt',
  },
  balance_due: {
    eyebrow: 'Balance Due',
    title: 'Balance Due',
    party: 'Billed To',
    total: 'Amount Due',
    action: 'View Document',
  },
};

/** Cards are selected by the content present, in this order. */
function mapCard(message: ChatMessage): MessageStructuredCardData | undefined {
  if (message.invoiceDetailCard) {
    const card = message.invoiceDetailCard;
    const labels = BILLING[card.billingKind ?? 'invoice'];
    const title = card.title || card.invoiceNo || labels.title;
    const total = formatAmount(card.totalAmount, card.currency);
    return {
      kind: 'invoice',
      eyebrow: card.eyebrow || labels.eyebrow,
      ...optional('badge', card.statusBadge),
      title,
      ...optional('subtitle', card.invoiceNo !== title ? card.invoiceNo : ''),
      ...optional(
        'dates',
        joinParts([card.serviceDateLabel, card.issuedDateLabel].map((d) => d && readableDate(d))),
      ),
      rows: rows([{ label: labels.party, value: card.billedToLabel }]),
      ...(total ? { total: { label: labels.total, value: total } } : {}),
      ...optional('notes', card.billingNotes),
      actionLabel: card.documentUrl ? (card.billingKind ? labels.action : 'View Document') : '',
      ...(card.documentUrl
        ? { actionUrl: card.documentUrl, ...optional('actionDetail', card.documentName) }
        : {}),
    };
  }

  if (message.priceRateCard) {
    const card = message.priceRateCard;
    const title = card.title || card.serviceType || 'Quote';
    const eyebrow = card.eyebrow || 'Price Quote';
    const serviceShown = `${title} ${eyebrow}`
      .toLowerCase()
      .includes(card.serviceType.toLowerCase());
    return {
      kind: 'quote',
      eyebrow,
      title,
      ...optional('subtitle', joinParts([serviceShown ? '' : card.serviceType, card.datesLabel])),
      rows: [],
      options: card.rateOptions.map((option, index) => ({
        id: `${option.optionId}-${index}`,
        name: option.name || `Option ${index + 1}`,
        price: option.rateLabel || formatAmount(option.totalAmount, card.currency),
        ...optional('details', option.inclusions?.trim()),
      })),
      ...optional('footnote', card.validUntil && `Valid until ${readableDate(card.validUntil)}`),
      actionLabel: '',
    };
  }

  if (message.tripDetailCard) {
    const card = message.tripDetailCard;
    // The CRM often repeats these values inside highlights.
    const shown = new Set(card.highlights.map((row) => row.value.trim().toLowerCase()));
    const extra = (label: string, value: string | undefined): MessageCardRow | null =>
      value && !shown.has(value.trim().toLowerCase()) ? { label, value } : null;
    return {
      kind: 'trip',
      eyebrow: card.eyebrow || 'Trip Details',
      ...optional('badge', card.status),
      title: card.title || card.serviceType || 'Trip',
      ...optional('subtitle', card.datesLabel),
      rows: rows([
        extra('Service', card.serviceType),
        extra('Confirmation', card.confirmationNo),
        ...card.highlights,
      ]),
      actionLabel: card.voucherUrl ? 'View Voucher' : '',
      ...(card.voucherUrl ? { actionUrl: card.voucherUrl } : {}),
    };
  }

  return undefined;
}

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '';
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function isImage(file: ChatAttachment): boolean {
  const mime = file.mimeType.toLowerCase();
  if (mime.startsWith('image/')) return mime !== 'image/svg+xml';
  return (
    mime === 'application/octet-stream' &&
    /\.(jpe?g|png|webp|gif|heic)$/i.test(file.url.split('?')[0] || file.name)
  );
}

function mapAttachment(file: ChatAttachment, pending = false): MessageAttachment {
  const previewUri = file.thumbnailUrl || (isImage(file) ? file.url : '');
  return {
    ...file,
    ...optional('previewUri', previewUri),
    ...optional('sizeLabel', formatFileSize(file.sizeBytes)),
    ...(pending ? { pending: true } : {}),
  };
}

export const CHAT_CONTEXT_LABELS: Record<ChatLinkedContext['domain'], string> = {
  enquiry: 'Enquiry',
  sale: 'Trip',
  invoice: 'Invoice',
  ledger: 'Payment',
};

export function formatChatContext(context: ChatLinkedContext): string {
  return joinParts([context.referenceCode, context.title]);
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

  const base: MessageThreadItemData = {
    id: message.messageId,
    sender: message.sender.kind === 'client' ? 'client' : 'concierge',
    senderName: message.sender.name,
    senderInitials: message.sender.initials,
    ...(message.sender.title ? { senderTitle: message.sender.title } : {}),
    ...timeFields(message.createdAtMs),
  };

  if (message.isDeleted) return { ...base, isDeleted: true };

  const card = mapCard(message);
  let text = message.text.trim() ? message.text : '';
  const context = message.linkedContext;
  const hasContext = Boolean(context && (context.referenceCode || context.title));
  // The CRM also lists a card's document as an attachment; show it once.
  const attachments = message.attachments
    .filter((file) => file.url !== card?.actionUrl)
    .map((file) => mapAttachment(file));

  if (!text && !card && attachments.length === 0 && !hasContext) {
    text = CHAT_FALLBACK_TEXT;
  }

  return {
    ...base,
    messageType: message.type,
    ...(text ? { text } : {}),
    ...(card ? { card } : {}),
    ...(attachments.length ? { attachments } : {}),
    ...(hasContext && context ? { linkedContext: context } : {}),
    ...(message.sender.kind === 'client'
      ? { deliveryStatus: message.hasPendingWrites ? ('sending' as const) : ('sent' as const) }
      : {}),
  };
}

export type LocalFileResolver = (item: QueuedChatMessage, file: ChatUploadFile) => string;

/** Client bubbles show neither name nor avatar; the real name is resolved when sending. */
export function mapQueuedChatMessage(
  item: QueuedChatMessage,
  localUri?: LocalFileResolver,
): MessageThreadItemData {
  const attachments = (item.files ?? []).map((file) => {
    // Prefer the local copy while it exists, so finishing an upload does not reload the image.
    const local = localUri?.(item, file) ?? '';
    return mapAttachment(
      {
        id: file.id,
        name: file.name,
        mimeType: file.mimeType,
        sizeBytes: file.sizeBytes,
        storagePath: file.storagePath,
        url: local || file.url || '',
      },
      true,
    );
  });
  return {
    id: item.messageId,
    sender: 'client',
    senderName: '',
    senderInitials: '',
    ...timeFields(item.localCreatedAtMs),
    messageType: item.kind ?? 'text',
    ...(item.text ? { text: item.text } : {}),
    ...(attachments.length ? { attachments } : {}),
    ...(item.linkedContext ? { linkedContext: item.linkedContext } : {}),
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
  localUri?: LocalFileResolver,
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
    timeline.push(mapQueuedChatMessage(queued, localUri));
  }
  return timeline;
}
