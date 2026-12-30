import { describe, expect, it } from '@jest/globals';

import { sameChatCluster } from '@/features/messages/data/chatCluster';
import type { MessageThreadItemData } from '@/features/messages/schemas/messageTypes';

function item(overrides: Partial<MessageThreadItemData> = {}): MessageThreadItemData {
  return {
    id: 'm1',
    sender: 'concierge',
    senderName: 'Asha',
    senderInitials: 'A',
    timestampLabel: '09:00',
    ...overrides,
  };
}

describe('sameChatCluster', () => {
  it('groups consecutive Godwit messages from the same person', () => {
    expect(sameChatCluster(item(), item({ id: 'm2' }))).toBe(true);
  });

  it('starts a new group when the sender changes', () => {
    expect(sameChatCluster(item(), item({ id: 'm2', sender: 'client', senderName: '' }))).toBe(
      false,
    );
    expect(
      sameChatCluster(item(), item({ id: 'm2', senderName: 'Ravi', senderInitials: 'R' })),
    ).toBe(false);
  });

  it('does not group deleted messages', () => {
    expect(sameChatCluster(item({ isDeleted: true }), item({ id: 'm2' }))).toBe(false);
  });
});
