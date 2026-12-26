import type { MessageThreadItemData } from '@/features/messages/schemas/messageTypes';

/**
 * Static concierge conversation thread for the Messages UI preview.
 * Drop-in replaceable once live Firestore messaging is wired.
 */
export const STATIC_CONCIERGE_MESSAGES: readonly MessageThreadItemData[] = [
  {
    id: 'msg-quote-courchevel',
    sender: 'concierge',
    senderName: 'Aditi Raval',
    senderInitials: 'AR',
    timestampLabel: '09:05 · 16 Sep',
    card: {
      kind: 'quote',
      eyebrow: 'QUOTE',
      title: 'Courchevel Ski Week',
      subtitle: 'Three options for your approval',
      rows: [
        { label: 'Dates', value: '14 – 20 February 2027' },
        { label: 'Held until', value: '25 September 2026' },
      ],
      actionLabel: 'View quote',
    },
    caption: 'Courchevel quote',
  },
  {
    id: 'msg-invoice-paris',
    sender: 'concierge',
    senderName: 'Aditi Raval',
    senderInitials: 'AR',
    timestampLabel: '09:30 · 16 Sep',
    text: 'The Paris invoice is now with you, due on the 20th.',
    card: {
      kind: 'invoice',
      eyebrow: 'INVOICE',
      title: 'Invoice GW-2026-1042',
      subtitle: 'Paris, October 2026',
      rows: [
        { label: 'Due', value: '20 September 2026' },
        { label: 'Amount', value: 'USD 24,500' },
      ],
      actionLabel: 'View invoice',
    },
    caption: 'Invoice GW-2026-1042',
  },
] as const;
