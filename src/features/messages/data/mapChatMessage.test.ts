import { describe, expect, it } from '@jest/globals';

import {
  buildChatTimeline,
  CHAT_FALLBACK_TEXT,
  mapChatMessage,
  mergeChatMessages,
} from '@/features/messages/data/mapChatMessage';
import type { QueuedChatMessage } from '@/features/messages/outbox';
import type { ChatMessage } from '@/lib/firebase/chat/chatTypes';

function message(overrides: Partial<ChatMessage> = {}): ChatMessage {
  const messageId = overrides.messageId ?? 'm1';
  return {
    messageId,
    clientGeneratedId: messageId,
    conversationId: 'c1',
    adminId: 'a1',
    clientId: 'c1',
    sender: { kind: 'godwit', name: 'Asha', initials: 'A' },
    visibility: 'client',
    channel: 'crm',
    type: 'text',
    isDeleted: false,
    text: 'Hello',
    attachments: [],
    linkedContext: null,
    invoiceDetailCard: null,
    tripDetailCard: null,
    priceRateCard: null,
    createdAtMs: 1_000,
    hasPendingWrites: false,
    cursor: { messageId },
    ...overrides,
  };
}

const invoice = {
  invoiceNo: 'INV-1',
  title: 'Invoice',
  billedToLabel: 'Client',
  currency: 'USD',
  totalAmount: 100,
  documentUrl: 'https://example.com/invoice.pdf',
};
const price = {
  title: 'Quote',
  serviceType: 'Hotel',
  datesLabel: '',
  currency: 'USD',
  rateOptions: [{ optionId: 'o1', name: 'Suite', rateLabel: '$500', totalAmount: 500 }],
};
const trip = {
  title: 'Paris',
  serviceType: 'Hotel',
  datesLabel: '1-3 May',
  status: 'Confirmed',
  highlights: [],
  voucherUrl: null,
};
const context = { domain: 'sale' as const, entityId: 's1', referenceCode: 'S-1', title: 'Paris' };

function queued(messageId: string): QueuedChatMessage {
  return { messageId, text: 'Hi', localCreatedAtMs: 5_000, state: 'sending', attempts: 0 };
}

describe('mapChatMessage', () => {
  it('hides messages that are not client-visible', () => {
    const internal = { ...message(), visibility: 'internal' } as unknown as ChatMessage;
    expect(mapChatMessage(internal)).toBeNull();
  });

  it('keeps only sender and time for a deleted message', () => {
    const item = mapChatMessage(
      message({ isDeleted: true, invoiceDetailCard: invoice, linkedContext: context }),
    );
    expect(item).toMatchObject({ isDeleted: true, senderName: 'Asha', createdAtMs: 1_000 });
    expect(item?.text).toBeUndefined();
    expect(item?.card).toBeUndefined();
    expect(item?.linkedContext).toBeUndefined();
  });

  it('chooses cards by content in priority order', () => {
    const all = { invoiceDetailCard: invoice, priceRateCard: price, tripDetailCard: trip };
    expect(mapChatMessage(message(all))?.card?.kind).toBe('invoice');
    expect(mapChatMessage(message({ ...all, invoiceDetailCard: null }))?.card?.kind).toBe('quote');
    expect(mapChatMessage(message({ tripDetailCard: trip }))?.card?.kind).toBe('trip');
    expect(mapChatMessage(message(all))?.text).toBe('Hello');
  });

  it('maps the richer card fields', () => {
    const card = mapChatMessage(
      message({
        invoiceDetailCard: {
          ...invoice,
          billingKind: 'receipt',
          statusBadge: 'Paid',
          serviceDateLabel: 'Due 4 May',
          issuedDateLabel: 'Issued 1 May',
          billingNotes: 'Thanks',
          documentName: 'r.pdf',
        },
      }),
    )?.card;
    expect(card).toMatchObject({
      badge: 'Paid',
      dates: 'Due 4 May · Issued 1 May',
      notes: 'Thanks',
      actionLabel: 'View Receipt',
      actionDetail: 'r.pdf',
      total: { label: 'Amount Paid' },
    });

    const quote = mapChatMessage(
      message({
        priceRateCard: {
          ...price,
          validUntil: '2027-01-10',
          rateOptions: [{ ...price.rateOptions[0], inclusions: 'Breakfast' }],
        },
      }),
    )?.card;
    expect(quote?.options?.[0]).toMatchObject({ price: '$500', details: 'Breakfast' });
    expect(quote?.footnote).toBe('Valid until 10 Jan 2027');

    const stay = mapChatMessage(
      message({
        tripDetailCard: {
          ...trip,
          confirmationNo: 'C-1',
          highlights: [{ label: 'Confirmation', value: 'C-1' }],
        },
      }),
    )?.card;
    expect(stay?.badge).toBe('Confirmed');
    expect(stay?.rows.filter((row) => row.value === 'C-1')).toHaveLength(1);
  });

  it('previews images and hides a duplicate card document', () => {
    const doc = {
      id: 'd',
      name: 'i.pdf',
      mimeType: 'application/pdf',
      sizeBytes: 2048,
      url: invoice.documentUrl,
      storagePath: '',
    };
    const img = { ...doc, id: 'i', name: 'p.jpg', mimeType: 'image/jpeg', url: 'https://x/p.jpg' };
    const item = mapChatMessage(message({ invoiceDetailCard: invoice, attachments: [doc, img] }));
    expect(item?.attachments).toHaveLength(1);
    expect(item?.attachments?.[0]).toMatchObject({ previewUri: img.url, sizeLabel: '2 KB' });

    const [, local] = buildChatTimeline(
      [message()],
      [
        {
          ...queued('m2'),
          text: '',
          kind: 'media',
          files: [
            {
              id: 'f',
              name: 'p.jpg',
              mimeType: 'image/jpeg',
              sizeBytes: 1,
              localName: '0',
              storagePath: '',
            },
          ],
        },
      ],
      () => 'file:///p.jpg',
    );
    expect(local.text).toBeUndefined();
    expect(local.attachments?.[0]).toMatchObject({ previewUri: 'file:///p.jpg', pending: true });
  });

  it('falls back when there is nothing to show', () => {
    expect(mapChatMessage(message({ type: 'unknown', text: '' }))?.text).toBe(CHAT_FALLBACK_TEXT);
    expect(mapChatMessage(message({ text: '  ' }))?.text).toBe(CHAT_FALLBACK_TEXT);
  });

  it('shows a linked record on its own', () => {
    const item = mapChatMessage(message({ text: '', linkedContext: context }));
    expect(item?.linkedContext).toEqual(context);
    expect(item?.text).toBeUndefined();
  });
});

describe('timeline', () => {
  it('merges by id, keeps the newer version, and sorts oldest first', () => {
    const merged = mergeChatMessages(
      [message({ messageId: 'b', createdAtMs: 2 })],
      [
        message({ messageId: 'a', createdAtMs: 1 }),
        message({ messageId: 'b', createdAtMs: 2, isDeleted: true }),
      ],
    );
    expect(merged.map((m) => m.messageId)).toEqual(['a', 'b']);
    expect(merged[1].isDeleted).toBe(true);
  });

  it('does not duplicate a queued message that was saved', () => {
    const timeline = buildChatTimeline([message()], [queued('m1'), queued('m2')]);
    expect(timeline.map((item) => item.id)).toEqual(['m1', 'm2']);
    expect(timeline[1].deliveryStatus).toBe('sending');
  });
});
