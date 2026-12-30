import type { MessageThreadItemData } from '@/features/messages/schemas/messageTypes';

/** Consecutive messages from the same sender share one avatar and one timestamp. */
export function sameChatCluster(
  previous: MessageThreadItemData | undefined,
  current: MessageThreadItemData,
): boolean {
  if (!previous) return false;
  if (previous.isDeleted || current.isDeleted) return false;
  if (previous.sender !== current.sender) return false;
  if (current.sender === 'client') return true;
  return (
    previous.senderName === current.senderName && previous.senderInitials === current.senderInitials
  );
}
